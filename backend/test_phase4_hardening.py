"""Phase 4 Security Hardening & Bug-Fix Regression Suite."""

from datetime import datetime, timedelta
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.db import SessionLocal
from backend.main import app
from backend.models import CommandAlertState, PatientOTP
from backend.rate_limit import rate_limiter
from backend.schemas import (
    DoctorRosterUpdate,
    DoctorStatusUpdate,
    LoginRequest,
    PrescriptionCreate,
)
from backend.services.finance_service import sanitize_csv_cell
from backend.services.notification import notification_service
from backend.services.otp_service import clear_dev_otps, get_dev_otp_for_testing

client = TestClient(app)


class TestPhase4Hardening(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rate_limiter.clear()
        clear_dev_otps()
        r_admin = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
        assert r_admin.status_code == 200, r_admin.text
        cls.admin_headers = {"Authorization": f"Bearer {r_admin.json()['access_token']}"}
        r_reset = client.post("/api/demo/reset", headers=cls.admin_headers)
        assert r_reset.status_code == 200, r_reset.text

        # Seed / login a real patient via OTP flow
        cls.patient_phone = "9812345670"
        db = SessionLocal()
        try:
            db.query(PatientOTP).filter(PatientOTP.phone == cls.patient_phone).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()

        r_req = client.post("/api/patient/auth/otp/request", json={"phone": cls.patient_phone})
        assert r_req.status_code == 200, r_req.text
        otp_code = get_dev_otp_for_testing(cls.patient_phone)
        assert otp_code
        r_ver = client.post(
            "/api/patient/auth/otp/verify",
            json={"phone": cls.patient_phone, "otp": otp_code, "name": "Phase4 Test Patient"},
        )
        assert r_ver.status_code == 200, r_ver.text
        cls.patient_headers = {"Authorization": f"Bearer {r_ver.json()['access_token']}"}

    def test_01_schema_extra_forbid_and_length_caps(self):
        with self.assertRaises(Exception):
            LoginRequest(username="admin", password="secret", injected="bad")
        with self.assertRaises(Exception):
            LoginRequest(username="admin", password="x" * 129)
        with self.assertRaises(Exception):
            DoctorStatusUpdate(status="available", extra_field="bad")
        with self.assertRaises(Exception):
            DoctorRosterUpdate(duty_status="available", id=999)
        with self.assertRaises(Exception):
            PrescriptionCreate(
                token_id=1,
                doctor_id=1,
                patient_id=1,
                diagnosis="D" * 2001,
                medicines=[{"name": "Para", "dosage": "500mg", "frequency": "1-0-1", "duration": "3d"}],
            )

        # Live endpoint also returns 422 on unknown fields in login body
        r = client.post(
            "/api/auth/login",
            json={"username": "admin", "password": "admin123", "unexpected": True},
        )
        self.assertEqual(r.status_code, 422)

    def test_02_empty_phone_notification_opt_out_guard(self):
        # Empty/whitespace phone must NEVER match empty NotificationLog rows via .contains("")
        db = SessionLocal()
        try:
            self.assertFalse(notification_service.is_patient_opted_out(db, ""))
            self.assertFalse(notification_service.is_patient_opted_out(db, "   "))
            self.assertFalse(notification_service.opt_out_patient(db, ""))
            self.assertFalse(notification_service.opt_in_patient(db, ""))
        finally:
            db.close()

    def test_03_csv_formula_sanitization_with_leading_whitespace(self):
        self.assertEqual(sanitize_csv_cell("=CMD()"), "'=CMD()")
        self.assertEqual(sanitize_csv_cell("  =SUM(A1:A2)"), "'  =SUM(A1:A2)")
        self.assertEqual(sanitize_csv_cell("\n+1+1"), "'\n+1+1")
        self.assertEqual(sanitize_csv_cell("  @SUM(1,2)"), "'  @SUM(1,2)")
        self.assertEqual(sanitize_csv_cell("Normal Diagnosis"), "Normal Diagnosis")

    def test_04_patient_profile_and_wallet_expose_whatsapp_consent(self):
        r_prof = client.get("/api/patient/profile", headers=self.patient_headers)
        self.assertEqual(r_prof.status_code, 200, r_prof.text)
        self.assertIn("whatsapp_consent", r_prof.json())
        self.assertIsInstance(r_prof.json()["whatsapp_consent"], bool)

        r_wal = client.get("/api/patient/wallet", headers=self.patient_headers)
        self.assertEqual(r_wal.status_code, 200, r_wal.text)
        self.assertIn("whatsapp_consent", r_wal.json()["patient"])

        # Toggle opt-out via notification endpoint and confirm wallet reflects False
        r_opt_out = client.post(
            "/api/notifications/opt-out",
            json={"phone": self.patient_phone, "reason": "phase4_test"},
            headers=self.patient_headers,
        )
        self.assertEqual(r_opt_out.status_code, 200, r_opt_out.text)
        r_wal_after = client.get("/api/patient/wallet", headers=self.patient_headers)
        self.assertEqual(r_wal_after.status_code, 200)
        self.assertFalse(r_wal_after.json()["patient"]["whatsapp_consent"])

        # Restore opt-in
        r_opt_in = client.post(
            "/api/notifications/opt-in",
            json={"phone": self.patient_phone},
            headers=self.patient_headers,
        )
        self.assertEqual(r_opt_in.status_code, 200, r_opt_in.text)
        r_wal_restored = client.get("/api/patient/wallet", headers=self.patient_headers)
        self.assertTrue(r_wal_restored.json()["patient"]["whatsapp_consent"])

    def test_05_critical_alerts_get_does_not_mutate_resolved_state(self):
        db = SessionLocal()
        try:
            key = "phase4_resolved_alert_test"
            existing = db.query(CommandAlertState).filter(CommandAlertState.alert_key == key).first()
            if not existing:
                existing = CommandAlertState(
                    alert_key=key,
                    state="resolved",
                    acted_by_username="admin",
                    acted_by_role="admin",
                )
                db.add(existing)
            else:
                existing.state = "resolved"
            db.commit()
        finally:
            db.close()

        r = client.get("/api/alerts/critical", headers=self.admin_headers)
        self.assertEqual(r.status_code, 200, r.text)

        db = SessionLocal()
        try:
            row = db.query(CommandAlertState).filter(CommandAlertState.alert_key == key).first()
            self.assertIsNotNone(row)
            self.assertEqual(row.state, "resolved")
        finally:
            db.close()

    def test_06_sensitive_no_store_headers_and_report_text_limit(self):
        tomorrow = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")
        checks = [
            (f"/api/appointments/slots?doctor_id=1&date_str={tomorrow}", None),
            ("/api/queue?department_id=1", self.admin_headers),
        ]
        for ep, hdrs in checks:
            res = client.get(ep, headers=hdrs)
            self.assertEqual(res.status_code, 200, f"{ep}: {res.text}")
            self.assertIn("no-store", res.headers.get("cache-control", "").lower())

        # Oversized pasted report_text (>50,000 chars) rejected with 422 before analysis
        oversized = "Hemoglobin: 13.0 g/dL\n" * 3000
        r_rep = client.post(
            "/api/lab-reports/analyze",
            data={"report_text": oversized, "report_title": "Oversized", "language": "en"},
            headers=self.patient_headers,
        )
        self.assertEqual(r_rep.status_code, 422)


if __name__ == "__main__":
    unittest.main()
