"""Comprehensive Automated Security & Privacy Verification Suite for HealPath / SanjeevanCare.

Validates Authentication, RBAC, OTP lifecycle & production fail-closed behavior,
horizontal/vertical IDOR protections, mass assignment guards, prescription PDF privacy,
demo reset safeguards, analytics/hardware/notifications auth, webhook HMAC & replay checks,
CORS restrictions, security headers, and rate limiting.
"""

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
import re
import time
import unittest
from unittest.mock import MagicMock, patch

import jwt
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

import backend.config as app_config
from backend.db import Base, SessionLocal, build_engine, migrate_db, normalize_database_url
from backend.main import app
from backend.models import Appointment, Department, Doctor, Patient, PatientOTP, Prescription, RevokedToken, Token, User
from backend.rate_limit import HybridRateLimiter, rate_limiter
from backend.routers.webhook import clear_webhook_replay_cache
from backend.seed import seed_database
from backend.services.notification import notification_service
from backend.services.otp_service import clear_dev_otps, get_dev_otp_for_testing

client = TestClient(app)


class TestSecuritySuite(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._otp_env_patcher = patch.dict(
            os.environ,
            {
                "TWILIO_ACCOUNT_SID": "",
                "TWILIO_AUTH_TOKEN": "",
                "TWILIO_FROM_NUMBER": "",
                "FAST2SMS_API_KEY": "",
                "BREVO_API_KEY": "",
                "RESEND_API_KEY": "",
                "OTP_FROM_EMAIL": "",
            },
            clear=False,
        )
        cls._otp_env_patcher.start()
        rate_limiter.clear()
        clear_dev_otps()
        clear_webhook_replay_cache()
        cls.db = SessionLocal()

        # Bootstrap clean non-prod baseline using admin JWT
        r_admin = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
        assert r_admin.status_code == 200, r_admin.text
        cls.admin_token = r_admin.json()["access_token"]
        cls.admin_headers = {"Authorization": f"Bearer {cls.admin_token}"}
        r_reset = client.post("/api/demo/reset", headers=cls.admin_headers)
        assert r_reset.status_code == 200, r_reset.text

        # Staff tokens
        r_rec = client.post("/api/auth/login", json={"username": "reception", "password": "reception123"})
        assert r_rec.status_code == 200, r_rec.text
        cls.reception_headers = {"Authorization": f"Bearer {r_rec.json()['access_token']}"}

        r_doc1 = client.post("/api/auth/login", json={"username": "doctor1", "password": "doctor123"})
        assert r_doc1.status_code == 200, r_doc1.text
        cls.doc1_headers = {"Authorization": f"Bearer {r_doc1.json()['access_token']}"}

        r_doc7 = client.post("/api/auth/login", json={"username": "doctor7", "password": "doctor123"})
        assert r_doc7.status_code == 200, r_doc7.text
        cls.doc7_headers = {"Authorization": f"Bearer {r_doc7.json()['access_token']}"}

        # Authenticate two distinct synthetic patients via OTP
        cls.phone_a = "9876543210"
        cls.phone_b = "9899112233"
        cls.db.query(PatientOTP).filter(PatientOTP.phone.in_([cls.phone_a, cls.phone_b])).delete(synchronize_session=False)
        cls.db.commit()
        cls.patient_a_data = cls._otp_login(cls.phone_a)
        cls.patient_b_data = cls._otp_login(cls.phone_b, name="Synthetic Patient B")
        cls.headers_a = {"Authorization": f"Bearer {cls.patient_a_data['access_token']}"}
        cls.headers_b = {"Authorization": f"Bearer {cls.patient_b_data['access_token']}"}

        # Ensure Patient B owns a dedicated token, appointment, and prescription for cross-tenant IDOR checks
        dept = cls.db.query(Department).first()
        doc1 = cls.db.query(Doctor).filter(Doctor.id == 1).first()
        patient_b = cls.db.query(Patient).filter(Patient.phone == cls.phone_b).first()
        cls.patient_b = patient_b

        r_tok_b = client.post(
            "/api/tokens",
            json={
                "name": "Synthetic Patient B",
                "phone": cls.phone_b,
                "age": 30,
                "gender": "female",
                "department_id": dept.id,
                "symptoms": "Confidential test clinical complaint",
            },
        )
        assert r_tok_b.status_code == 201, r_tok_b.text
        cls.token_b = r_tok_b.json()

        tomorrow = (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%d")
        slots = client.get(f"/api/appointments/slots?doctor_id={doc1.id}&date_str={tomorrow}").json()
        avail = [s for s in slots if s["is_available"]]
        assert len(avail) >= 2
        r_appt_b = client.post(
            "/api/appointments/book",
            json={
                "name": "Synthetic Patient B",
                "phone": cls.phone_b,
                "age": 30,
                "gender": "female",
                "department_id": doc1.department_id,
                "doctor_id": doc1.id,
                "slot_time": avail[0]["slot_datetime"],
                "notes": "Private appointment note B",
            },
        )
        assert r_appt_b.status_code == 201, r_appt_b.text
        cls.appt_b = r_appt_b.json()

        r_rx_b = client.post(
            "/api/prescriptions",
            json={
                "token_id": cls.token_b["id"],
                "doctor_id": doc1.id,
                "patient_id": patient_b.id,
                "diagnosis": "Confidential Sinusitis Test",
                "medicines": [{"name": "TestMed", "dosage": "500mg", "frequency": "1-0-1", "duration": "3 days"}],
                "clinical_notes": "Private clinical advice B",
            },
            headers=cls.doc1_headers,
        )
        assert r_rx_b.status_code == 201, r_rx_b.text
        cls.rx_b = r_rx_b.json()

    @classmethod
    def tearDownClass(cls):
        cls.db.close()
        cls._otp_env_patcher.stop()

    def setUp(self):
        rate_limiter.clear()
        clear_webhook_replay_cache()

    @classmethod
    def _otp_login(cls, phone: str, name: str | None = None) -> dict:
        rate_limiter.clear()
        req = client.post("/api/patient/auth/otp/request", json={"phone": phone})
        assert req.status_code == 200, f"OTP request failed for {phone}: {req.text}"
        otp_code = get_dev_otp_for_testing(phone)
        assert otp_code and len(otp_code) == 6
        payload = {"phone": phone, "otp": otp_code}
        if name:
            payload["name"] = name
        ver = client.post("/api/patient/auth/otp/verify", json=payload)
        assert ver.status_code == 200, f"OTP verify failed for {phone}: {ver.text}"
        return ver.json()

    # -------------------------------------------------------------------------
    # 1. MANDATORY PATIENT & STAFF JWT VALIDATION TESTS
    # -------------------------------------------------------------------------

    def test_01_unauthenticated_patient_and_prescription_endpoints_rejected(self):
        endpoints = [
            ("GET", "/api/patient/profile"),
            ("PUT", "/api/patient/profile", {"blood_group": "O+"}),
            ("GET", "/api/patient/wallet"),
            ("GET", "/api/patient/tokens"),
            ("GET", "/api/patient/appointments"),
            ("GET", "/api/prescriptions/patient/my"),
            ("GET", f"/api/prescriptions/{self.rx_b['id']}"),
            ("GET", f"/api/prescriptions/{self.rx_b['id']}/pdf"),
            ("GET", f"/api/prescriptions/token/{self.token_b['id']}"),
            ("GET", f"/api/appointments/{self.appt_b['id']}"),
            ("GET", "/api/appointments/my"),
            ("GET", "/api/appointments/search?q=9899"),
            ("POST", f"/api/appointments/{self.appt_b['id']}/cancel", {"reason": "test"}),
            ("POST", f"/api/appointments/{self.appt_b['id']}/reschedule", {"new_slot_time": datetime.now().isoformat()}),
            ("POST", f"/api/tokens/{self.token_b['id']}/reschedule", {"delay_minutes": 15}),
            ("GET", f"/api/tokens/{self.token_b['id']}/messages"),
        ]
        for item in endpoints:
            method, path = item[0], item[1]
            body = item[2] if len(item) > 2 else None
            if method == "GET":
                r = client.get(path)
            elif method == "PUT":
                r = client.put(path, json=body)
            else:
                r = client.post(path, json=body)
            self.assertEqual(r.status_code, 401, f"Expected 401 on {method} {path}, got {r.status_code}: {r.text}")

    def test_02_jwt_signature_expiration_issuer_audience_and_type_confusion(self):
        now = datetime.now(timezone.utc)
        base_claims = {
            "sub": f"patient:{self.patient_a_data['patient_id']}",
            "role": "patient",
            "token_type": "patient",
            "patient_id": self.patient_a_data["patient_id"],
            "iss": app_config.JWT_ISSUER,
            "aud": app_config.JWT_AUDIENCE,
            "iat": now,
            "exp": now + timedelta(minutes=10),
        }

        # Malformed token
        r_bad = client.get("/api/patient/wallet", headers={"Authorization": "Bearer not.a.jwt"})
        self.assertEqual(r_bad.status_code, 401)

        # Wrong secret signature (>=32B key avoids PyJWT InsecureKeyLengthWarning in negative test)
        forged = jwt.encode(
            base_claims,
            "wrong-secret-key-for-tamper-verification-test-32bytes",
            algorithm=app_config.JWT_ALGORITHM,
        )
        self.assertEqual(client.get("/api/patient/wallet", headers={"Authorization": f"Bearer {forged}"}).status_code, 401)

        # Expired token
        expired_claims = {**base_claims, "exp": now - timedelta(minutes=5)}
        expired_tok = jwt.encode(expired_claims, app_config.JWT_SECRET, algorithm=app_config.JWT_ALGORITHM)
        self.assertEqual(client.get("/api/patient/wallet", headers={"Authorization": f"Bearer {expired_tok}"}).status_code, 401)

        # Wrong issuer
        bad_iss = jwt.encode({**base_claims, "iss": "evil-issuer"}, app_config.JWT_SECRET, algorithm=app_config.JWT_ALGORITHM)
        self.assertEqual(client.get("/api/patient/wallet", headers={"Authorization": f"Bearer {bad_iss}"}).status_code, 401)

        # Wrong audience
        bad_aud = jwt.encode({**base_claims, "aud": "wrong-aud"}, app_config.JWT_SECRET, algorithm=app_config.JWT_ALGORITHM)
        self.assertEqual(client.get("/api/patient/wallet", headers={"Authorization": f"Bearer {bad_aud}"}).status_code, 401)

        # Staff token cannot access patient-only wallet/profile endpoints -> 403
        self.assertEqual(client.get("/api/patient/wallet", headers=self.admin_headers).status_code, 403)
        self.assertEqual(client.get("/api/patient/profile", headers=self.doc1_headers).status_code, 403)

        # Patient token cannot access staff/admin endpoints -> 403
        self.assertEqual(client.get("/api/analytics/summary", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.get("/api/hardware/devices", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.get("/api/notifications/status", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.get("/api/appointments/search?q=APT", headers=self.headers_a).status_code, 403)

    # -------------------------------------------------------------------------
    # 2. OTP SECURITY, ANTI-REUSE, COOLDOWN, ATTEMPT LIMIT & PROD FAIL-CLOSED
    # -------------------------------------------------------------------------

    def test_03_patient_otp_lifecycle_and_hardening(self):
        # Static PIN bypass rejected
        r_bypass = client.post("/api/patient/auth/login", json={"phone": "9876500001", "pin": "1234"})
        self.assertEqual(r_bypass.status_code, 401)

        test_phone = "9876500111"
        # Clear any prior OTP rows for test phone
        self.db.query(PatientOTP).filter(PatientOTP.phone == test_phone).delete()
        self.db.commit()

        r_req = client.post("/api/patient/auth/otp/request", json={"phone": test_phone})
        self.assertEqual(r_req.status_code, 200)
        req_body = r_req.json()
        # OTP must NEVER appear in API response
        self.assertNotIn("otp", req_body)
        self.assertNotIn("code", req_body)

        real_otp = get_dev_otp_for_testing(test_phone)
        self.assertEqual(len(real_otp), 6)

        # Plaintext OTP must not be stored in DB
        otp_row = (
            self.db.query(PatientOTP)
            .filter(PatientOTP.phone == test_phone)
            .order_by(PatientOTP.id.desc())
            .first()
        )
        self.assertIsNotNone(otp_row)
        self.assertNotEqual(otp_row.otp_hash, real_otp)

        # Resend cooldown enforced immediately
        r_fast = client.post("/api/patient/auth/otp/request", json={"phone": test_phone})
        self.assertEqual(r_fast.status_code, 429)

        # Wrong OTP increments attempt counter & returns 401, then locks at 5 attempts
        wrong_otp = "000000" if real_otp != "000000" else "999999"
        for i in range(4):
            r_wrong = client.post("/api/patient/auth/otp/verify", json={"phone": test_phone, "otp": wrong_otp})
            self.assertEqual(r_wrong.status_code, 401, f"Attempt {i+1}: {r_wrong.text}")
        r_locked = client.post("/api/patient/auth/otp/verify", json={"phone": test_phone, "otp": wrong_otp})
        self.assertEqual(r_locked.status_code, 429)

        # Even real OTP must now fail after max attempts lockout
        r_after_lock = client.post("/api/patient/auth/otp/verify", json={"phone": test_phone, "otp": real_otp})
        self.assertEqual(r_after_lock.status_code, 401)

        # Fresh OTP (bypass cooldown timestamp cleanly in DB for speed)
        self.db.query(PatientOTP).filter(PatientOTP.phone == test_phone).delete()
        self.db.commit()
        r_req2 = client.post("/api/patient/auth/otp/request", json={"phone": test_phone})
        self.assertEqual(r_req2.status_code, 200)
        otp2 = get_dev_otp_for_testing(test_phone)

        # Verify succeeds once
        r_ok = client.post("/api/patient/auth/otp/verify", json={"phone": test_phone, "otp": otp2})
        self.assertEqual(r_ok.status_code, 200)

        # Replay of used OTP rejected
        r_replay = client.post("/api/patient/auth/otp/verify", json={"phone": test_phone, "otp": otp2})
        self.assertEqual(r_replay.status_code, 401)

        # Expired OTP rejected
        self.db.query(PatientOTP).filter(PatientOTP.phone == test_phone).delete()
        self.db.commit()
        r_req3 = client.post("/api/patient/auth/otp/request", json={"phone": test_phone})
        self.assertEqual(r_req3.status_code, 200)
        otp3 = get_dev_otp_for_testing(test_phone)
        row3 = self.db.query(PatientOTP).filter(PatientOTP.phone == test_phone, PatientOTP.is_used.is_(False)).first()
        row3.expires_at = datetime.now() - timedelta(minutes=1)
        self.db.commit()
        r_exp = client.post("/api/patient/auth/otp/verify", json={"phone": test_phone, "otp": otp3})
        self.assertEqual(r_exp.status_code, 401)

    def test_04_otp_fails_closed_in_production_without_sms_gateway(self):
        with patch.object(app_config, "IS_PRODUCTION", True):
            with patch.dict(
                os.environ,
                {
                    "TWILIO_ACCOUNT_SID": "",
                    "TWILIO_AUTH_TOKEN": "",
                    "TWILIO_FROM_NUMBER": "",
                    "FAST2SMS_API_KEY": "",
                    "BREVO_API_KEY": "",
                    "RESEND_API_KEY": "",
                    "OTP_FROM_EMAIL": "",
                },
                clear=False,
            ):
                r = client.post("/api/patient/auth/otp/request", json={"phone": "9876543210"})
                self.assertEqual(r.status_code, 503)

    # -------------------------------------------------------------------------
    # 3. IDOR, MASS ASSIGNMENT & PRESCRIPTION / APPOINTMENT RBAC TESTS
    # -------------------------------------------------------------------------

    def test_05_cross_patient_idor_and_mass_assignment_blocked(self):
        # Patient A cannot query Patient B's wallet, profile, prescriptions, appointments, tokens, or opt-out
        self.assertEqual(client.get(f"/api/patient/wallet?phone={self.phone_b}", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.get(f"/api/patient/profile?phone={self.phone_b}", headers=self.headers_a).status_code, 403)
        self.assertEqual(
            client.put(f"/api/patient/profile?phone={self.phone_b}", json={"blood_group": "A+"}, headers=self.headers_a).status_code,
            403,
        )
        self.assertEqual(
            client.get(f"/api/prescriptions/patient/my?phone={self.phone_b}", headers=self.headers_a).status_code,
            403,
        )
        self.assertEqual(client.get(f"/api/prescriptions/{self.rx_b['id']}", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.get(f"/api/prescriptions/{self.rx_b['id']}/pdf", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.get(f"/api/prescriptions/token/{self.token_b['id']}", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.get(f"/api/appointments/{self.appt_b['id']}", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.get(f"/api/appointments/my?phone={self.phone_b}", headers=self.headers_a).status_code, 403)
        self.assertEqual(
            client.post(f"/api/appointments/{self.appt_b['id']}/cancel", json={"reason": "attack"}, headers=self.headers_a).status_code,
            403,
        )
        self.assertEqual(
            client.post(
                f"/api/appointments/{self.appt_b['id']}/reschedule",
                json={"new_slot_time": (datetime.now() + timedelta(days=3)).isoformat()},
                headers=self.headers_a,
            ).status_code,
            403,
        )
        self.assertEqual(
            client.post(f"/api/tokens/{self.token_b['id']}/reschedule", json={"delay_minutes": 60}, headers=self.headers_a).status_code,
            403,
        )
        self.assertEqual(client.get(f"/api/tokens/{self.token_b['id']}/messages", headers=self.headers_a).status_code, 403)
        self.assertEqual(
            client.post("/api/notifications/opt-out", json={"phone": self.phone_b}, headers=self.headers_a).status_code,
            403,
        )

        # Patient B CAN view their own prescription PDF
        r_own_pdf = client.get(f"/api/prescriptions/{self.rx_b['id']}/pdf", headers=self.headers_b)
        self.assertEqual(r_own_pdf.status_code, 200)
        self.assertTrue(r_own_pdf.content.startswith(b"%PDF-"))

        # Mass assignment & medical_history mutation rejected with 422
        for bad_payload in [
            {"id": 999, "blood_group": "O+"},
            {"role": "admin"},
            {"medical_history": "Injected note"},
            {"blood_group": "Z99"},
        ]:
            r_ma = client.put("/api/patient/profile", json=bad_payload, headers=self.headers_a)
            self.assertEqual(r_ma.status_code, 422, f"Expected 422 for {bad_payload}, got {r_ma.status_code}")

    def test_06_staff_role_isolation_on_prescriptions_and_duplicate_cancel(self):
        # Receptionist cannot issue or read clinical prescriptions
        self.assertEqual(client.get(f"/api/prescriptions/{self.rx_b['id']}", headers=self.reception_headers).status_code, 403)
        self.assertEqual(client.get(f"/api/prescriptions/{self.rx_b['id']}/pdf", headers=self.reception_headers).status_code, 403)
        self.assertEqual(
            client.get(f"/api/prescriptions/patient/my?phone={self.phone_b}", headers=self.reception_headers).status_code,
            403,
        )

        # Unrelated doctor7 (Cardiology) cannot access doctor1's patient prescription or issue under doctor1 ID
        self.assertEqual(client.get(f"/api/prescriptions/{self.rx_b['id']}", headers=self.doc7_headers).status_code, 403)
        self.assertEqual(
            client.post(
                "/api/prescriptions",
                json={
                    "doctor_id": 1,
                    "patient_id": self.patient_b.id,
                    "diagnosis": "Spoof attempt",
                    "medicines": [{"name": "Test", "dosage": "500mg", "frequency": "1-0-0", "duration": "1d"}],
                },
                headers=self.doc7_headers,
            ).status_code,
            403,
        )

        # Duplicate cancellation blocked cleanly
        r_c1 = client.post(
            f"/api/appointments/{self.appt_b['id']}/cancel",
            json={"reason": "Rescheduled plans"},
            headers=self.headers_b,
        )
        self.assertEqual(r_c1.status_code, 200)
        r_c2 = client.post(
            f"/api/appointments/{self.appt_b['id']}/cancel",
            json={"reason": "Second attempt"},
            headers=self.headers_b,
        )
        self.assertEqual(r_c2.status_code, 409)

    def test_07_qr_checkin_anti_enumeration_and_pii_minimization(self):
        # Sequential numeric ID without phone/auth/sig rejected with 403
        r_seq_appt = client.post("/api/checkin/verify", json={"code": f"appointment_id={self.appt_b['id']}"})
        self.assertEqual(r_seq_appt.status_code, 403)
        r_seq_tok = client.post("/api/checkin/verify", json={"code": f"#/patient/track/{self.token_b['id']}"})
        self.assertEqual(r_seq_tok.status_code, 403)

        # Tampered HMAC sig rejected
        r_sig = client.post("/api/checkin/verify", json={"code": self.token_b["token_number"], "sig": "tampered123"})
        self.assertEqual(r_sig.status_code, 400)

        # Public QR scan redacts phone and omits clinical notes/symptoms
        r_pub = client.post("/api/checkin/verify", json={"secure_hash": self.token_b["secure_hash"]})
        self.assertEqual(r_pub.status_code, 200)
        body = r_pub.json()
        self.assertIsNone(body["token"]["symptoms"])
        self.assertTrue(body["token"]["patient"]["phone"].startswith("*"))

    # -------------------------------------------------------------------------
    # 4. DEMO RESET & DATABASE DESTRUCTION PROTECTION
    # -------------------------------------------------------------------------

    def test_08_demo_reset_and_simulate_production_safeguards(self):
        # Unauthenticated rejected -> 401
        self.assertEqual(client.post("/api/demo/reset").status_code, 401)
        self.assertEqual(client.post("/api/demo/simulate", json={"count": 3}).status_code, 401)

        # Non-admin (patient & receptionist) rejected -> 403
        self.assertEqual(client.post("/api/demo/reset", headers=self.headers_a).status_code, 403)
        self.assertEqual(client.post("/api/demo/reset", headers=self.reception_headers).status_code, 403)
        self.assertEqual(client.post("/api/demo/simulate", json={"count": 3}, headers=self.reception_headers).status_code, 403)

        # Even Admin MUST be blocked in ENV=production
        with patch.object(app_config, "IS_PRODUCTION", True):
            self.assertEqual(client.post("/api/demo/reset", headers=self.admin_headers).status_code, 403)
            self.assertEqual(client.post("/api/demo/simulate", json={"count": 2}, headers=self.admin_headers).status_code, 403)
            with self.assertRaises(RuntimeError):
                seed_database(self.db, force_reset=True)

    # -------------------------------------------------------------------------
    # 5. ANALYTICS, HARDWARE, NOTIFICATIONS & WEBHOOK SECURITY TESTS
    # -------------------------------------------------------------------------

    def test_09_analytics_hardware_notifications_auth(self):
        protected = [
            ("GET", "/api/analytics/summary"),
            ("GET", "/api/analytics/department-heatmap"),
            ("GET", "/api/analytics/consultation-velocity"),
            ("GET", "/api/hardware/devices"),
            ("GET", "/api/hardware/events/history"),
            ("GET", "/api/hardware/display/events"),
            ("POST", "/api/hardware/display/ack", {"event_id": "e1", "device_id": "d1"}),
            ("POST", "/api/hardware/display/heartbeat", {"device_id": "d1"}),
            ("POST", "/api/hardware/devices/register", {"device_id": "d1", "cabin_id": "101"}),
            ("POST", "/api/hardware/simulate-call", {"token_number": "C-01", "cabin_id": "101"}),
            ("GET", "/api/notifications/status"),
            ("POST", "/api/notifications/opt-out", {"phone": self.phone_a}),
            ("POST", "/api/notifications/opt-in", {"phone": self.phone_a}),
            ("POST", "/api/notifications/1/retry"),
        ]
        for item in protected:
            method, path = item[0], item[1]
            body = item[2] if len(item) > 2 else None
            r = client.get(path) if method == "GET" else client.post(path, json=body)
            self.assertEqual(r.status_code, 401, f"Expected 401 on unauth {method} {path}, got {r.status_code}")

        # Receptionist blocked from admin-only hardware registration & simulate-call
        self.assertEqual(
            client.post("/api/hardware/devices/register", json={"device_id": "d1", "cabin_id": "101"}, headers=self.reception_headers).status_code,
            403,
        )
        self.assertEqual(
            client.post("/api/hardware/simulate-call", json={"token_number": "C-01", "cabin_id": "101"}, headers=self.reception_headers).status_code,
            403,
        )

    def test_10_whatsapp_webhook_signature_timestamp_replay_and_size(self):
        payload = {"object": "whatsapp_business_account", "entry": []}
        body_bytes = json.dumps(payload).encode("utf-8")

        # Secret unset -> fail closed 503
        with patch.dict(os.environ, {"WHATSAPP_APP_SECRET": ""}, clear=False):
            r_unconf = client.post("/api/webhook/whatsapp", content=body_bytes)
            self.assertEqual(r_unconf.status_code, 503)

        secret = "test_webhook_hmac_secret_123"
        sig = "sha256=" + hmac.new(secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()

        with patch.dict(os.environ, {"WHATSAPP_APP_SECRET": secret}, clear=False):
            # Missing signature -> 401
            self.assertEqual(
                client.post("/api/webhook/whatsapp", content=body_bytes, headers={"Content-Type": "application/json"}).status_code,
                401,
            )
            # Invalid signature -> 401
            self.assertEqual(
                client.post(
                    "/api/webhook/whatsapp",
                    content=body_bytes,
                    headers={"Content-Type": "application/json", "X-Hub-Signature-256": "sha256=deadbeef"},
                ).status_code,
                401,
            )
            # Stale timestamp -> 401
            stale_ts = str(int(time.time()) - 900)
            self.assertEqual(
                client.post(
                    "/api/webhook/whatsapp",
                    content=body_bytes,
                    headers={
                        "Content-Type": "application/json",
                        "X-Hub-Signature-256": sig,
                        "X-Webhook-Timestamp": stale_ts,
                    },
                ).status_code,
                401,
            )
            # Valid signed event accepted
            fresh_ts = str(int(time.time()))
            r_ok = client.post(
                "/api/webhook/whatsapp",
                content=body_bytes,
                headers={
                    "Content-Type": "application/json",
                    "X-Hub-Signature-256": sig,
                    "X-Webhook-Timestamp": fresh_ts,
                },
            )
            self.assertEqual(r_ok.status_code, 200)

            # Exact replay rejected -> 409
            r_rep = client.post(
                "/api/webhook/whatsapp",
                content=body_bytes,
                headers={
                    "Content-Type": "application/json",
                    "X-Hub-Signature-256": sig,
                    "X-Webhook-Timestamp": fresh_ts,
                },
            )
            self.assertEqual(r_rep.status_code, 409)

            # Oversized payload (> 256 KB) rejected -> 413
            oversized = b"{" + b" " * (300 * 1024) + b"}"
            over_sig = "sha256=" + hmac.new(secret.encode("utf-8"), oversized, hashlib.sha256).hexdigest()
            r_big = client.post(
                "/api/webhook/whatsapp",
                content=oversized,
                headers={"Content-Type": "application/json", "X-Hub-Signature-256": over_sig},
            )
            self.assertEqual(r_big.status_code, 413)

    # -------------------------------------------------------------------------
    # 6. CORS, SECURITY HEADERS & RATE LIMITING TESTS
    # -------------------------------------------------------------------------

    def test_11_cors_restrictions_and_security_headers(self):
        # Unapproved origin must NOT get Allow-Origin
        r_evil = client.get("/api/health", headers={"Origin": "https://evil-phishing.example"})
        self.assertEqual(r_evil.status_code, 200)
        self.assertIsNone(r_evil.headers.get("access-control-allow-origin"))

        # Approved origin gets strict Allow-Origin without Allow-Credentials: true
        r_ok = client.get("/api/health", headers={"Origin": "https://sanketlinganwar-glitch.github.io"})
        self.assertEqual(r_ok.status_code, 200)
        self.assertEqual(r_ok.headers.get("access-control-allow-origin"), "https://sanketlinganwar-glitch.github.io")
        self.assertNotEqual(r_ok.headers.get("access-control-allow-credentials"), "true")

        # Hardened response headers on sensitive route
        r_sec = client.get("/api/patient/profile", headers=self.headers_a)
        self.assertEqual(r_sec.status_code, 200)
        self.assertEqual(r_sec.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(r_sec.headers.get("x-frame-options"), "DENY")
        self.assertIn("no-store", r_sec.headers.get("cache-control", ""))
        self.assertIn("frame-ancestors 'none'", r_sec.headers.get("content-security-policy", ""))

    def test_12_ip_rate_limiting_enforced(self):
        statuses = []
        for i in range(18):
            r = client.post("/api/patient/auth/otp/request", json={"phone": f"987659{i:04d}"})
            statuses.append(r.status_code)
        self.assertIn(429, statuses, "Expected IP rate limiter to return HTTP 429 on OTP request burst")

    # -------------------------------------------------------------------------
    # 7. PRIVACY LOGGING, DISPLAY BOARD MASKING, POSTGRES GUARD & 6-STATE MATRIX
    # -------------------------------------------------------------------------

    def test_13_public_display_board_masks_patient_names(self):
        """Ensure public TV display endpoint masks patient identifiers server-side without PII."""
        r = client.get("/api/display")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        full_names = {p.name for p in self.db.query(Patient).all() if p.name and len(p.name.strip()) > 3}
        for dept in data.get("departments", []):
            for item in dept.get("now_serving", []):
                pname = item.get("patient_name")
                self.assertNotIn("phone", item)
                self.assertNotIn("diagnosis", item)
                if pname:
                    self.assertIn("*", pname)
                    self.assertNotIn(pname, full_names)

    def test_14_sensitive_logs_omit_otps_jwts_and_phones(self):
        """Ensure OTP and notification loggers never emit raw OTP codes, JWTs, or full 10-digit phones."""
        log_phone = "9876500888"
        self.db.query(PatientOTP).filter(PatientOTP.phone == log_phone).delete()
        self.db.commit()

        with self.assertLogs("healpath.otp", level="INFO") as otp_logs:
            r = client.post("/api/patient/auth/otp/request", json={"phone": log_phone})
            self.assertEqual(r.status_code, 200)
            issued_otp = get_dev_otp_for_testing(log_phone)

        joined_otp_logs = "\n".join(otp_logs.output)
        self.assertNotIn(log_phone, joined_otp_logs)
        self.assertNotIn(issued_otp, joined_otp_logs)
        self.assertNotIn("eyJ", joined_otp_logs)

        with self.assertLogs("backend.services.notification", level="INFO") as notif_logs:
            notification_service.dispatch(
                self.db,
                recipient_phone=log_phone,
                recipient_name="Confidential Name",
                channel="sms",
                event_type="turn_approaching",
                message_body="Private appointment alert body",
            )
        joined_notif_logs = "\n".join(notif_logs.output)
        self.assertNotIn(log_phone, joined_notif_logs)
        self.assertNotIn("Confidential Name", joined_notif_logs)
        self.assertNotIn("Private appointment alert body", joined_notif_logs)

    def test_15_postgres_migrate_guard_and_endpoint_matrix(self):
        """Verify migrate_db emits PostgreSQL DDL (including unique indexes) without SQLite PRAGMA and enforce 6-state matrix."""
        mock_pg_engine = MagicMock()
        mock_pg_engine.dialect.name = "postgresql"
        mock_conn = mock_pg_engine.connect.return_value.__enter__.return_value

        pg_columns_by_table = {
            "patients": [{"name": "id"}, {"name": "uhid"}, {"name": "email"}],
            "patient_otps": [{"name": "id"}, {"name": "email"}],
            "tokens": [
                {"name": "id"},
                {"name": "department_id"},
                {"name": "token_date"},
                {"name": "status"},
                {"name": "secure_hash"},
                {"name": "idempotency_key"},
            ],
            "appointments": [
                {"name": "id"},
                {"name": "appointment_code"},
                {"name": "doctor_id"},
                {"name": "slot_time"},
                {"name": "status"},
                {"name": "idempotency_key"},
            ],
            "prescriptions": [{"name": "id"}, {"name": "prescription_number"}, {"name": "verification_token"}],
            "notification_logs": [{"name": "id"}, {"name": "meta_message_id"}],
        }
        mock_inspector = MagicMock()
        mock_inspector.has_table.return_value = True
        mock_inspector.get_columns.side_effect = lambda tbl: pg_columns_by_table.get(tbl, [{"name": "id"}])
        mock_inspector.get_indexes.return_value = []
        with patch("backend.db.inspect", return_value=mock_inspector):
            migrate_db(mock_pg_engine)

        executed_sql = [str(call.args[0]) for call in mock_conn.execute.call_args_list]
        self.assertTrue(any("ADD COLUMN IF NOT EXISTS session_version" in s for s in executed_sql))
        self.assertTrue(any("ADD COLUMN IF NOT EXISTS is_active" in s for s in executed_sql))
        for expected_idx in (
            "ix_patients_uhid",
            "ix_tokens_secure_hash",
            "ix_prescriptions_prescription_number",
            "ix_prescriptions_verification_token",
            "ix_appointments_appointment_code",
            "uq_active_doctor_slot",
        ):
            self.assertTrue(
                any(f"CREATE UNIQUE INDEX IF NOT EXISTS {expected_idx}" in s for s in executed_sql),
                f"Missing PostgreSQL unique index DDL for {expected_idx}",
            )
        self.assertFalse(any("PRAGMA" in s.upper() for s in executed_sql))
        self.assertGreaterEqual(mock_conn.commit.call_count, 7)

        expired_patient = jwt.encode(
            {
                "sub": f"patient:{self.patient_b_data['patient_id']}",
                "role": "patient",
                "token_type": "patient",
                "patient_id": self.patient_b_data["patient_id"],
                "iss": app_config.JWT_ISSUER,
                "aud": app_config.JWT_AUDIENCE,
                "exp": datetime.now(timezone.utc) - timedelta(minutes=1),
            },
            app_config.JWT_SECRET,
            algorithm=app_config.JWT_ALGORITHM,
        )
        expired_headers = {"Authorization": f"Bearer {expired_patient}"}
        invalid_headers = {"Authorization": "Bearer invalid.jwt.token"}

        # 6-state check across representative patient/clinical/staff routes
        matrix = [
            ("GET", "/api/patient/wallet", self.headers_b, self.admin_headers, self.headers_a, f"/api/patient/wallet?phone={self.phone_b}"),
            ("GET", "/api/patient/profile", self.headers_b, self.admin_headers, self.headers_a, f"/api/patient/profile?phone={self.phone_b}"),
            ("GET", "/api/patient/tokens", self.headers_b, self.doc1_headers, None, None),
            ("GET", "/api/patient/appointments", self.headers_b, self.doc1_headers, None, None),
            ("GET", f"/api/prescriptions/{self.rx_b['id']}", self.headers_b, self.reception_headers, self.headers_a, f"/api/prescriptions/{self.rx_b['id']}"),
            ("GET", f"/api/prescriptions/{self.rx_b['id']}/pdf", self.headers_b, self.reception_headers, self.headers_a, f"/api/prescriptions/{self.rx_b['id']}/pdf"),
            ("GET", f"/api/appointments/{self.appt_b['id']}", self.headers_b, None, self.headers_a, f"/api/appointments/{self.appt_b['id']}"),
        ]
        for method, path, valid_h, wrong_role_h, wrong_patient_h, wrong_patient_path in matrix:
            self.assertEqual(client.get(path).status_code, 401, f"Missing auth failed on {path}")
            self.assertEqual(client.get(path, headers=invalid_headers).status_code, 401, f"Invalid auth failed on {path}")
            self.assertEqual(client.get(path, headers=expired_headers).status_code, 401, f"Expired auth failed on {path}")
            if wrong_role_h:
                self.assertEqual(client.get(path, headers=wrong_role_h).status_code, 403, f"Wrong role failed on {path}")
            if wrong_patient_h and wrong_patient_path:
                self.assertEqual(client.get(wrong_patient_path, headers=wrong_patient_h).status_code, 403, f"IDOR failed on {wrong_patient_path}")
            self.assertEqual(client.get(path, headers=valid_h).status_code, 200, f"Authorized access failed on {path}")

    # -------------------------------------------------------------------------
    # 8. POSTGRESQL READINESS, REDIS RATE LIMITING & JWT REVOCATION TESTS
    # -------------------------------------------------------------------------

    def test_16_postgresql_ddl_pooling_url_normalization_and_migrations(self):
        """Verify PostgreSQL URL parsing, QueuePool config, and DDL compilation across all 17 tables."""
        norm = normalize_database_url("postgres://healpath:secret@pg.example.com:5432/healpath_db")
        self.assertEqual(norm, "postgresql+psycopg2://healpath:secret@pg.example.com:5432/healpath_db")
        self.assertEqual(
            normalize_database_url("postgresql://healpath:secret@pg.example.com:5432/healpath_db"),
            "postgresql+psycopg2://healpath:secret@pg.example.com:5432/healpath_db",
        )
        self.assertEqual(
            normalize_database_url("postgresql+psycopg2://healpath:secret@pg.example.com:5432/healpath_db"),
            "postgresql+psycopg2://healpath:secret@pg.example.com:5432/healpath_db",
        )

        pg_eng = build_engine(norm)
        self.assertEqual(pg_eng.dialect.name, "postgresql")
        self.assertEqual(pg_eng.dialect.driver, "psycopg2")
        self.assertTrue(pg_eng.pool._pre_ping)
        self.assertEqual(pg_eng.pool._recycle, 300)
        pg_eng.dispose()

        pg_dialect = postgresql.dialect()
        compiled_ddls = []
        for table in Base.metadata.sorted_tables:
            ddl_sql = str(CreateTable(table).compile(dialect=pg_dialect))
            self.assertIn("CREATE TABLE", ddl_sql)
            compiled_ddls.append(table.name)
        self.assertIn("patient_otps", compiled_ddls)
        self.assertIn("security_audit_logs", compiled_ddls)
        self.assertIn("revoked_tokens", compiled_ddls)

        # Ensure safe non-destructive column check runs cleanly on local SQLite too
        migrate_db(self.db.get_bind())

    def test_17_redis_shared_rate_limiter_lua_429_retry_after_and_fallback(self):
        """Verify Redis Lua atomic counter, 429 Retry-After, status accuracy, and failback/fail-closed."""
        limiter = HybridRateLimiter()
        self.assertFalse(limiter.status()["distributed"])
        self.assertEqual(limiter.status()["backend"], "memory_process_local")

        counters = {}

        class _FakeRedis:
            def ping(self):
                return True

            def register_script(self, _lua):
                def _run(keys, args):
                    k = keys[0]
                    window_ms = int(args[0])
                    counters[k] = counters.get(k, 0) + 1
                    return [counters[k], window_ms]
                return _run

        limiter.configure_redis_client_for_test(_FakeRedis())
        st = limiter.status()
        self.assertTrue(st["distributed"])
        self.assertEqual(st["backend"], "redis")

        for _ in range(3):
            limiter.check("otp:test", max_requests=3, window_seconds=45)
        with self.assertRaises(HTTPException) as ctx:
            limiter.check("otp:test", max_requests=3, window_seconds=45)
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertEqual(ctx.exception.headers.get("Retry-After"), "45")

        # Redis runtime error fallback -> non-distributed memory
        class _BrokenRedis:
            def ping(self):
                return True

            def register_script(self, _lua):
                def _run(keys, args):
                    raise ConnectionError("Redis offline")
                return _run

        limiter.configure_redis_client_for_test(_BrokenRedis())
        with patch.dict(os.environ, {"REDIS_URL": "redis://localhost:6379/0", "RATE_LIMIT_FAIL_CLOSED": "false"}):
            limiter.check("otp:fallback", max_requests=2, window_seconds=10)
            self.assertFalse(limiter.status()["distributed"])

        limiter.configure_redis_client_for_test(_BrokenRedis())
        with patch.dict(os.environ, {"REDIS_URL": "redis://localhost:6379/0", "RATE_LIMIT_FAIL_CLOSED": "true"}):
            with self.assertRaises(HTTPException) as ctx503:
                limiter.check("otp:strict", max_requests=2, window_seconds=10)
            self.assertEqual(ctx503.exception.status_code, 503)

    def test_18_jwt_logout_and_patient_session_invalidation(self):
        """Verify JTI revocation on logout and global session_version invalidation on logout-all."""
        # Staff single-token logout
        r_s1 = client.post("/api/auth/login", json={"username": "reception", "password": "reception123"})
        r_s2 = client.post("/api/auth/login", json={"username": "reception", "password": "reception123"})
        h_s1 = {"Authorization": f"Bearer {r_s1.json()['access_token']}"}
        h_s2 = {"Authorization": f"Bearer {r_s2.json()['access_token']}"}

        r_out = client.post("/api/auth/logout", headers=h_s1)
        self.assertEqual(r_out.status_code, 200)
        # Revoked token s1 is rejected immediately while s2 still works
        self.assertEqual(client.get("/api/analytics/summary", headers=h_s1).status_code, 401)
        self.assertEqual(client.get("/api/analytics/summary", headers=h_s2).status_code, 200)

        # Patient logout-all across multiple tokens
        p_phone = "9876500777"
        self.db.query(PatientOTP).filter(PatientOTP.phone == p_phone).delete()
        self.db.commit()
        p1 = self._otp_login(p_phone)
        self.db.query(PatientOTP).filter(PatientOTP.phone == p_phone).delete()
        self.db.commit()
        p2 = self._otp_login(p_phone)

        hp1 = {"Authorization": f"Bearer {p1['access_token']}"}
        hp2 = {"Authorization": f"Bearer {p2['access_token']}"}
        self.assertEqual(client.get("/api/patient/profile", headers=hp1).status_code, 200)
        self.assertEqual(client.get("/api/patient/profile", headers=hp2).status_code, 200)

        r_all = client.post("/api/patient/auth/logout-all", headers=hp1)
        self.assertEqual(r_all.status_code, 200)
        self.assertEqual(client.get("/api/patient/profile", headers=hp1).status_code, 401)
        self.assertEqual(client.get("/api/patient/profile", headers=hp2).status_code, 401)

    def test_19_staff_password_change_invalidates_prior_sessions(self):
        """Verify changing password bumps session_version and invalidates every existing JWT."""
        r1 = client.post("/api/auth/login", json={"username": "reception", "password": "reception123"})
        r2 = client.post("/api/auth/login", json={"username": "reception", "password": "reception123"})
        h1 = {"Authorization": f"Bearer {r1.json()['access_token']}"}
        h2 = {"Authorization": f"Bearer {r2.json()['access_token']}"}

        # Wrong current password rejected
        r_bad = client.post(
            "/api/auth/change-password",
            json={"current_password": "wrong", "new_password": "NewStrongPassword!9"},
            headers=h1,
        )
        self.assertEqual(r_bad.status_code, 401)

        r_chg = client.post(
            "/api/auth/change-password",
            json={"current_password": "reception123", "new_password": "NewStrongPassword!9"},
            headers=h1,
        )
        self.assertEqual(r_chg.status_code, 200)

        # Both prior tokens fail immediately with 401
        self.assertEqual(client.get("/api/analytics/summary", headers=h1).status_code, 401)
        self.assertEqual(client.get("/api/analytics/summary", headers=h2).status_code, 401)

        # Restore original demo seed password via new login cleanly
        r_new = client.post("/api/auth/login", json={"username": "reception", "password": "NewStrongPassword!9"})
        self.assertEqual(r_new.status_code, 200)
        h_new = {"Authorization": f"Bearer {r_new.json()['access_token']}"}
        r_restore = client.post(
            "/api/auth/change-password",
            json={"current_password": "NewStrongPassword!9", "new_password": "reception123"},
            headers=h_new,
        )
        self.assertEqual(r_restore.status_code, 200)

    def test_20_staff_account_deactivation_and_reactivation(self):
        """Verify admin deactivation blocks login, kills active JWTs, and protects self-lockout."""
        doc2 = self.db.query(User).filter(User.username == "doctor2").first()
        self.assertIsNotNone(doc2)

        r_doc2 = client.post("/api/auth/login", json={"username": "doctor2", "password": "doctor123"})
        self.assertEqual(r_doc2.status_code, 200)
        h_doc2 = {"Authorization": f"Bearer {r_doc2.json()['access_token']}"}

        # Admin cannot self-deactivate
        admin_user = self.db.query(User).filter(User.username == "admin").first()
        self.assertEqual(
            client.post(f"/api/staff/users/{admin_user.id}/deactivate", headers=self.admin_headers).status_code,
            400,
        )

        # Deactivate doctor2
        r_deact = client.post(f"/api/staff/users/{doc2.id}/deactivate", headers=self.admin_headers)
        self.assertEqual(r_deact.status_code, 200)
        self.assertEqual(client.get("/api/analytics/summary", headers=h_doc2).status_code, 401)
        self.assertEqual(client.post("/api/auth/login", json={"username": "doctor2", "password": "doctor123"}).status_code, 403)

        # Reactivate doctor2 cleanly
        r_act = client.post(f"/api/staff/users/{doc2.id}/activate", headers=self.admin_headers)
        self.assertEqual(r_act.status_code, 200)
        self.assertEqual(client.post("/api/auth/login", json={"username": "doctor2", "password": "doctor123"}).status_code, 200)

    def test_21_all_doctors_slot_availability_and_reason_codes(self):
        """Verify off-duty doctors expose future appointment slots cleanly and distinguish booked vs past."""
        off_doc = self.db.query(Doctor).filter(Doctor.status == "off").first()
        self.assertIsNotNone(off_doc)

        future_date = (datetime.now() + timedelta(days=3)).strftime("%Y-%m-%d")
        res = client.get(f"/api/appointments/slots?doctor_id={off_doc.id}&date_str={future_date}")
        self.assertEqual(res.status_code, 200)
        slots = res.json()
        self.assertGreater(len(slots), 0)
        avail = [s for s in slots if s["is_available"]]
        self.assertEqual(len(avail), len(slots), "All shift slots on future date must be open for off-duty doctor")

        # Book one slot and verify only that slot flips to booked
        chosen = avail[0]
        book_resp = client.post(
            "/api/appointments/book",
            json={
                "department_id": off_doc.department_id,
                "doctor_id": off_doc.id,
                "slot_time": chosen["slot_datetime"],
                "name": "Slot Check Patient",
                "phone": "9988112233",
                "age": 30,
                "gender": "female",
            },
        )
        self.assertEqual(book_resp.status_code, 201)

        res_after = client.get(f"/api/appointments/slots?doctor_id={off_doc.id}&date_str={future_date}")
        slots_after = res_after.json()
        booked_slots = [s for s in slots_after if not s["is_available"]]
        self.assertEqual(len(booked_slots), 1)
        self.assertEqual(booked_slots[0]["time"], chosen["time"])
        self.assertEqual(booked_slots[0]["unavailable_reason"], "booked")

        # Past date returns empty cleanly; today past hours show unavailable_reason == 'past'
        past_date = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
        self.assertEqual(client.get(f"/api/appointments/slots?doctor_id={off_doc.id}&date_str={past_date}").json(), [])

    def test_22_email_otp_brevo_resend_and_idor_guards(self):
        """Verify HTTPS Email OTP (Brevo + Resend), email normalization, and account-binding IDOR protection."""
        new_phone = "9111222333"
        resend_phone = "9111222444"
        for p in (new_phone, resend_phone):
            self.db.query(PatientOTP).filter(PatientOTP.phone == p).delete()
            self.db.query(Patient).filter(Patient.phone == p).delete()
        self.db.commit()

        captured = []

        class _FakeResp:
            def __init__(self, status_code=201):
                self.status_code = status_code

        class _FakeClient:
            def __init__(self, status_code=201):
                self.status_code = status_code

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def post(self, url, json=None, headers=None):
                captured.append({"url": url, "json": json, "headers": headers})
                return _FakeResp(self.status_code)

        brevo_env = {
            "TWILIO_ACCOUNT_SID": "",
            "TWILIO_AUTH_TOKEN": "",
            "TWILIO_FROM_NUMBER": "",
            "FAST2SMS_API_KEY": "",
            "BREVO_API_KEY": "brevo-test-key",
            "RESEND_API_KEY": "",
            "OTP_FROM_EMAIL": "noreply@healpath.test",
        }
        with patch.object(app_config, "IS_PRODUCTION", True):
            with patch.dict(os.environ, brevo_env, clear=False):
                with patch("backend.services.otp_service.httpx.Client", return_value=_FakeClient(201)):
                    # Missing email rejected for brand-new patient when Email OTP active
                    r_no_email = client.post("/api/patient/auth/otp/request", json={"phone": new_phone})
                    self.assertEqual(r_no_email.status_code, 422)

                    # Invalid email format rejected
                    r_bad_email = client.post(
                        "/api/patient/auth/otp/request",
                        json={"phone": new_phone, "email": "not-an-email"},
                    )
                    self.assertEqual(r_bad_email.status_code, 422)

                    # Existing phone without bound email cannot be hijacked via arbitrary email
                    r_hijack_existing = client.post(
                        "/api/patient/auth/otp/request",
                        json={"phone": self.phone_a, "email": "attacker@example.com"},
                    )
                    self.assertEqual(r_hijack_existing.status_code, 403)

                    # Valid new phone + email dispatches via Brevo REST endpoint and masks recipient
                    r_ok = client.post(
                        "/api/patient/auth/otp/request",
                        json={"phone": new_phone, "email": "Patient.New@Example.com"},
                    )
                    self.assertEqual(r_ok.status_code, 200, r_ok.text)
                    body_ok = r_ok.json()
                    self.assertEqual(body_ok["delivery_channel"], "email")
                    self.assertEqual(body_ok["masked_target"], "p***@example.com")
                    self.assertEqual(len(captured), 1)
                    self.assertEqual(captured[0]["url"], "https://api.brevo.com/v3/smtp/email")
                    self.assertEqual(captured[0]["headers"].get("api-key"), "brevo-test-key")
                    m = re.search(r"\b(\d{6})\b", captured[0]["json"]["textContent"])
                    self.assertIsNotNone(m)
                    dispatched_otp = m.group(1)

                    # Verify OTP binds email onto created patient record cleanly
                    r_ver = client.post("/api/patient/auth/otp/verify", json={"phone": new_phone, "otp": dispatched_otp})
                    self.assertEqual(r_ver.status_code, 200, r_ver.text)
                    created_patient = self.db.query(Patient).filter(Patient.phone == new_phone).first()
                    self.assertIsNotNone(created_patient)
                    self.assertEqual(created_patient.email, "patient.new@example.com")

                    # Bound account blocks mismatched email & allows omitted email fallback
                    self.db.query(PatientOTP).filter(PatientOTP.phone == new_phone).delete()
                    self.db.commit()
                    r_mismatch = client.post(
                        "/api/patient/auth/otp/request",
                        json={"phone": new_phone, "email": "attacker@example.com"},
                    )
                    self.assertEqual(r_mismatch.status_code, 403)

                    r_reuse = client.post("/api/patient/auth/otp/request", json={"phone": new_phone})
                    self.assertEqual(r_reuse.status_code, 200, r_reuse.text)
                    self.assertEqual(captured[-1]["json"]["to"][0]["email"], "patient.new@example.com")

                    # Same email cannot be claimed by another new phone
                    r_dup_email = client.post(
                        "/api/patient/auth/otp/request",
                        json={"phone": resend_phone, "email": "patient.new@example.com"},
                    )
                    self.assertEqual(r_dup_email.status_code, 409)

                # Upstream gateway error returns 503 cleanly
                with patch("backend.services.otp_service.httpx.Client", return_value=_FakeClient(500)):
                    self.db.query(PatientOTP).filter(PatientOTP.phone == resend_phone).delete()
                    self.db.commit()
                    r_fail = client.post(
                        "/api/patient/auth/otp/request",
                        json={"phone": resend_phone, "email": "resend.user@example.com"},
                    )
                    self.assertEqual(r_fail.status_code, 503)

            # Resend HTTPS provider verification
            resend_env = {**brevo_env, "BREVO_API_KEY": "", "RESEND_API_KEY": "re_test_123"}
            with patch.dict(os.environ, resend_env, clear=False):
                with patch("backend.services.otp_service.httpx.Client", return_value=_FakeClient(200)):
                    self.db.query(PatientOTP).filter(PatientOTP.phone == resend_phone).delete()
                    self.db.commit()
                    r_resend = client.post(
                        "/api/patient/auth/otp/request",
                        json={"phone": resend_phone, "email": "resend.user@example.com"},
                    )
                    self.assertEqual(r_resend.status_code, 200, r_resend.text)
                    self.assertEqual(captured[-1]["url"], "https://api.resend.com/emails")
                    self.assertEqual(captured[-1]["headers"].get("Authorization"), "Bearer re_test_123")

    def test_23_google_sign_in_token_verification_and_idor_guards(self):
        """Verify Google ID token verification, 1st-time mobile linking, returning 1-click login, and IDOR blocks."""
        g_phone = "9111222555"
        self.db.query(Patient).filter(Patient.phone == g_phone).delete()
        self.db.commit()

        # Disabled by default when GOOGLE_CLIENT_ID is empty
        with patch.dict(os.environ, {"GOOGLE_CLIENT_ID": ""}, clear=False):
            cfg_off = client.get("/api/patient/auth/config")
            self.assertEqual(cfg_off.status_code, 200)
            self.assertFalse(cfg_off.json()["google_auth_enabled"])
            r_unconfigured = client.post(
                "/api/patient/auth/google",
                json={"credential": "x" * 30},
            )
            self.assertEqual(r_unconfigured.status_code, 503)

        test_client_id = "1234567890-test.apps.googleusercontent.com"
        with patch.dict(os.environ, {"GOOGLE_CLIENT_ID": test_client_id}, clear=False):
            cfg_on = client.get("/api/patient/auth/config")
            self.assertEqual(cfg_on.status_code, 200)
            self.assertTrue(cfg_on.json()["google_auth_enabled"])
            self.assertEqual(cfg_on.json()["google_client_id"], test_client_id)

            # Invalid signature / expired token rejected
            with patch("backend.services.google_auth.google_id_token.verify_oauth2_token", side_effect=ValueError("Bad token")):
                r_bad = client.post("/api/patient/auth/google", json={"credential": "invalid." + "a" * 25})
                self.assertEqual(r_bad.status_code, 401)

            # Unverified Google email rejected
            with patch(
                "backend.services.google_auth.google_id_token.verify_oauth2_token",
                return_value={
                    "aud": test_client_id,
                    "iss": "https://accounts.google.com",
                    "sub": "sub-unverified",
                    "email": "unverified@example.com",
                    "email_verified": False,
                },
            ):
                r_unver = client.post("/api/patient/auth/google", json={"credential": "valid." + "b" * 25})
                self.assertEqual(r_unver.status_code, 401)

            direct_claims = {
                "aud": test_client_id,
                "iss": "https://accounts.google.com",
                "sub": "google-sub-direct",
                "email": "Direct.Google@Example.com",
                "email_verified": True,
                "name": "Direct Google Patient",
            }
            self.db.query(Patient).filter(Patient.email == "direct.google@example.com").delete()
            self.db.commit()
            with patch("backend.services.google_auth.google_id_token.verify_oauth2_token", return_value=direct_claims):
                # True 1-click sign-in without phone immediately logs in & exposes Health Wallet
                r_direct = client.post("/api/patient/auth/google", json={"credential": "valid." + "e" * 25})
                self.assertEqual(r_direct.status_code, 200, r_direct.text)
                d_body = r_direct.json()
                self.assertEqual(d_body["status"], "authenticated")
                self.assertTrue(d_body["phone"].startswith("00"))
                self.assertEqual(len(d_body["phone"]), 12)
                w_direct = client.get("/api/patient/wallet", headers={"Authorization": f"Bearer {d_body['access_token']}"})
                self.assertEqual(w_direct.status_code, 200, w_direct.text)

            valid_claims = {
                "aud": test_client_id,
                "iss": "https://accounts.google.com",
                "sub": "google-sub-001",
                "email": "Google.User@Example.com",
                "email_verified": True,
                "name": "Aarav Google",
            }
            with patch("backend.services.google_auth.google_id_token.verify_oauth2_token", return_value=valid_claims):
                # Existing hospital phone without matching email cannot be hijacked
                r_hijack = client.post(
                    "/api/patient/auth/google",
                    json={"credential": "valid." + "c" * 25, "phone": self.phone_a},
                )
                self.assertEqual(r_hijack.status_code, 403)

                # Explicit new phone still links cleanly and issues valid patient JWT
                r_created = client.post(
                    "/api/patient/auth/google",
                    json={"credential": "valid." + "c" * 25, "phone": g_phone},
                )
                self.assertEqual(r_created.status_code, 200, r_created.text)
                body = r_created.json()
                self.assertEqual(body["status"], "authenticated")
                self.assertEqual(body["role"], "patient")
                self.assertEqual(body["phone"], g_phone)
                wallet_check = client.get("/api/patient/wallet", headers={"Authorization": f"Bearer {body['access_token']}"})
                self.assertEqual(wallet_check.status_code, 200)

                # Returning Google sign-in succeeds in 1 click without resending phone
                r_returning = client.post("/api/patient/auth/google", json={"credential": "valid." + "c" * 25})
                self.assertEqual(r_returning.status_code, 200, r_returning.text)
                self.assertEqual(r_returning.json()["status"], "authenticated")
                self.assertEqual(r_returning.json()["phone"], g_phone)

            # Second Google user cannot steal the same phone number
            other_claims = {
                "aud": test_client_id,
                "iss": "accounts.google.com",
                "sub": "google-sub-002",
                "email": "other.google@example.com",
                "email_verified": True,
                "name": "Other User",
            }
            with patch("backend.services.google_auth.google_id_token.verify_oauth2_token", return_value=other_claims):
                r_conflict = client.post(
                    "/api/patient/auth/google",
                    json={"credential": "valid." + "d" * 25, "phone": g_phone},
                )
                self.assertEqual(r_conflict.status_code, 409)

    def test_24_security_hardening_secrets_seed_rbac_feedback_and_redis_stores(self):
        """Verify >=32B production HMAC enforcement, prod seed lock, admin hardware reads, redacted feedback summary, and Redis stores."""
        from backend.models import Feedback, Token
        from backend.seed import _resolve_seed_user_auth
        from backend.services.ai_service import ConversationStore

        # 1. Production HMAC enforcement requires >=32 chars for JWT, OTP, QR secrets
        prod_weak = app_config.resolve_hmac_secret(
            "too_short_16_byt",
            label="TEST_SECRET",
            dev_fallback="dev_fallback_secret_value",
            production_mode=True,
        )
        self.assertNotEqual(prod_weak, "too_short_16_byt")
        self.assertGreaterEqual(len(prod_weak), 32)
        exact_32 = "a" * 32
        self.assertEqual(
            app_config.resolve_hmac_secret(
                exact_32,
                label="TEST_SECRET",
                dev_fallback="dev_fallback_secret_value",
                production_mode=True,
            ),
            exact_32,
        )

        # 2. Seeded demo credentials locked in ENV=production unless strong env password supplied
        with patch.object(app_config, "IS_PRODUCTION", True):
            with patch.dict(os.environ, {"SEED_ADMIN_PASSWORD": ""}, clear=False):
                _pwd_hash, active = _resolve_seed_user_auth("SEED_ADMIN_PASSWORD", "admin", "admin123")
                self.assertFalse(active)
            with patch.dict(os.environ, {"SEED_ADMIN_PASSWORD": "StrongProdPassword!99"}, clear=False):
                _pwd_hash, active = _resolve_seed_user_auth("SEED_ADMIN_PASSWORD", "admin", "admin123")
                self.assertTrue(active)

            # 3. RATE_LIMIT_FAIL_CLOSED defaults True in ENV=production when REDIS_URL is set
            limiter_prod = HybridRateLimiter()
            with patch.dict(os.environ, {"REDIS_URL": "redis://localhost:6379/0", "RATE_LIMIT_FAIL_CLOSED": ""}, clear=False):
                self.assertTrue(limiter_prod._is_fail_closed())

        # 4. Hardware device inventory & event history restricted to Admin only
        fresh_recep = {
            "Authorization": f"Bearer {client.post('/api/auth/login', json={'username': 'reception', 'password': 'reception123'}).json()['access_token']}"
        }
        fresh_doc1 = {
            "Authorization": f"Bearer {client.post('/api/auth/login', json={'username': 'doctor1', 'password': 'doctor123'}).json()['access_token']}"
        }
        fresh_admin = {
            "Authorization": f"Bearer {client.post('/api/auth/login', json={'username': 'admin', 'password': 'admin123'}).json()['access_token']}"
        }
        self.assertEqual(client.get("/api/hardware/devices", headers=fresh_recep).status_code, 403)
        self.assertEqual(client.get("/api/hardware/devices", headers=fresh_doc1).status_code, 403)
        self.assertEqual(client.get("/api/hardware/events/history", headers=fresh_recep).status_code, 403)
        self.assertEqual(client.get("/api/hardware/events/history", headers=fresh_doc1).status_code, 403)
        self.assertEqual(client.get("/api/hardware/devices", headers=fresh_admin).status_code, 200)
        self.assertEqual(client.get("/api/hardware/events/history", headers=fresh_admin).status_code, 200)

        # 5. Feedback summary hides patient-linked comments from public callers while serving staff/admin
        completed_tok = self.db.query(Token).filter(Token.status == "completed").first()
        if completed_tok and not self.db.query(Feedback).filter(Feedback.token_id == completed_tok.id).first():
            self.db.add(
                Feedback(
                    token_id=completed_tok.id,
                    patient_id=completed_tok.patient_id,
                    department_id=completed_tok.department_id,
                    doctor_id=completed_tok.doctor_id,
                    rating=5,
                    comments="Private patient review text",
                    is_anonymous=False,
                    is_moderated=True,
                )
            )
            self.db.commit()

        r_pub_fb = client.get("/api/feedback/summary")
        self.assertEqual(r_pub_fb.status_code, 200)
        self.assertEqual(r_pub_fb.json()["recent_feedback"], [])

        r_staff_fb = client.get("/api/feedback/summary", headers=self.admin_headers)
        self.assertEqual(r_staff_fb.status_code, 200)
        self.assertGreater(len(r_staff_fb.json()["recent_feedback"]), 0)

        # 6. Redis-backed AI session store & webhook replay protection
        kv = {}

        class _StoreRedis:
            def ping(self):
                return True

            def register_script(self, _lua):
                return lambda keys, args: [1, int(args[0])]

            def get(self, key):
                return kv.get(key)

            def setex(self, key, _ttl, val):
                kv[key] = val.encode("utf-8") if isinstance(val, str) else val
                return True

            def set(self, key, val, nx=False, ex=None):
                if nx and key in kv:
                    return False
                kv[key] = val.encode("utf-8") if isinstance(val, str) else val
                return True

            def delete(self, *keys):
                removed = 0
                for k in keys:
                    if k in kv:
                        del kv[k]
                        removed += 1
                return removed

            def scan_iter(self, match="*"):
                prefix = match.rstrip("*")
                return [k for k in list(kv.keys()) if k.startswith(prefix)]

        try:
            rate_limiter.configure_redis_client_for_test(_StoreRedis())

            # Simulate worker A saving a session and fresh worker B loading it from Redis
            store_a = ConversationStore(ttl_minutes=60)
            s1 = store_a.get_or_create()
            s1.add_message("user", "Hello cardiology")
            store_a.save(s1)

            store_b = ConversationStore(ttl_minutes=60)
            s2 = store_b.get_or_create(conv_id=s1.conversation_id)
            self.assertEqual(s2.conversation_id, s1.conversation_id)
            self.assertEqual(s2.messages[-1]["text"], "Hello cardiology")
            self.assertTrue(store_b.reset(s1.conversation_id))

            # Webhook replay via Redis SET NX
            from backend.routers.webhook import _check_and_record_replay, clear_webhook_replay_cache

            clear_webhook_replay_cache()
            self.assertFalse(_check_and_record_replay("digest-redis-1"))
            self.assertTrue(_check_and_record_replay("digest-redis-1"))
        finally:
            rate_limiter.configure_redis_client_for_test(None)


if __name__ == "__main__":
    unittest.main()
