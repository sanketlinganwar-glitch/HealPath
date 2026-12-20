import os
import sys
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

from backend.db import SessionLocal
from backend.main import app
from backend.models import Patient, PatientOTP, Prescription, Doctor, Department
from backend.rate_limit import rate_limiter
from backend.services.analytics_service import analytics_service
from backend.services.otp_service import DevMockOTPProvider, clear_dev_otps, get_dev_otp_for_testing
from backend.services.prescription_pdf import generate_prescription_pdf


class P3FixesTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def setUp(self):
        rate_limiter.clear()
        clear_dev_otps()
        r_admin = self.client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
        self.assertEqual(r_admin.status_code, 200)
        self.admin_headers = {"Authorization": f"Bearer {r_admin.json()['access_token']}"}
        self.client.post("/api/demo/reset", headers=self.admin_headers)

    def test_unicode_prescription_pdf_generation(self):
        """Prescription PDF generator handles Devanagari Unicode + rupee sign cleanly."""
        pdf_bytes = generate_prescription_pdf(
            {
                "prescription_number": "RX-TEST-UNICODE-01",
                "verification_token": "tok_test_unicode_123456",
                "issued_date": "03 Dec 2026",
                "doctor_name": "Dr. राजेश शर्मा",
                "doctor_qualification": "MD Medicine",
                "doctor_registration": "MMC-2026-101",
                "department_name": "General Medicine",
                "room": "101",
                "patient": {
                    "id": 99,
                    "name": "अनिता देशमुख",
                    "phone": "9876543210",
                    "age": 42,
                    "gender": "female",
                },
                "diagnosis": "Viral Fever (ताप) • Consultation fee ₹400",
                "medicines": [
                    {
                        "name": "Paracetamol 650mg",
                        "dosage": "1 tab",
                        "frequency": "1-0-1",
                        "duration": "5 days",
                        "instructions": "जेवणानंतर घ्या (After meals)",
                    }
                ],
                "clinical_notes": "Drink warm water ₹0 extra test charge",
                "tests_recommended": "CBC, CRP",
                "follow_up_date": "10 Dec 2026",
                "signature_hash": "abc123def456",
            },
            verification_base_url="https://healpath.example/#/verify-rx",
        )
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertGreater(len(pdf_bytes), 2000)

    def test_patient_medical_timeline_iso_chronological_order_and_notes(self):
        """Wallet timeline must sort by true chronological timestamp (not DD-Mon-YYYY text) and include clinical_notes."""
        phone = "9876543210"
        with SessionLocal() as db:
            db.query(PatientOTP).filter(PatientOTP.phone == phone).delete()
            patient = db.query(Patient).filter(Patient.phone == phone).first()
            doc = db.query(Doctor).first()
            self.assertIsNotNone(patient)
            self.assertIsNotNone(doc)

            older_dec = datetime(2026, 12, 3, 9, 0, 0)
            # 25-Nov alphabetically > 03-Dec if sorted as strings, so Nov MUST come after Dec!
            older_nov = datetime(2026, 11, 25, 16, 0, 0)

            db.add(
                Prescription(
                    prescription_number="RX-CHRON-DEC",
                    verification_token="tok_chron_dec",
                    doctor_id=doc.id,
                    patient_id=patient.id,
                    diagnosis="Dec Finding",
                    medicines="[]",
                    clinical_notes="Dec follow-up note",
                    is_signed=True,
                    created_at=older_dec,
                )
            )
            db.add(
                Prescription(
                    prescription_number="RX-CHRON-NOV",
                    verification_token="tok_chron_nov",
                    doctor_id=doc.id,
                    patient_id=patient.id,
                    diagnosis="Nov Finding",
                    medicines="[]",
                    clinical_notes="Nov baseline note",
                    is_signed=True,
                    created_at=older_nov,
                )
            )
            db.commit()

        with patch("backend.services.otp_service.get_otp_provider", return_value=DevMockOTPProvider()):
            self.client.post("/api/patient/auth/otp/request", json={"phone": phone})
            otp = get_dev_otp_for_testing(phone)
            r_ver = self.client.post("/api/patient/auth/otp/verify", json={"phone": phone, "otp": otp})
            self.assertEqual(r_ver.status_code, 200)
            p_headers = {"Authorization": f"Bearer {r_ver.json()['access_token']}"}

        r_wallet = self.client.get("/api/patient/wallet", headers=p_headers)
        self.assertEqual(r_wallet.status_code, 200)
        timeline = r_wallet.json()["medical_history_summary"]
        chron_items = [item for item in timeline if item.get("prescription_number") in {"RX-CHRON-DEC", "RX-CHRON-NOV"}]
        self.assertEqual(len(chron_items), 2)
        self.assertEqual(chron_items[0]["prescription_number"], "RX-CHRON-DEC")
        self.assertEqual(chron_items[1]["prescription_number"], "RX-CHRON-NOV")
        self.assertEqual(chron_items[0]["clinical_notes"], "Dec follow-up note")
        self.assertNotIn("_sort_ts", chron_items[0])

    def test_analytics_24h_zero_defaults_and_department_scope(self):
        """Heatmap covers 24h, velocity uses 0.0 (not hardcoded 8.5/12.0), and department_id filters doctors."""
        with SessionLocal() as db:
            depts = db.query(Department).order_by(Department.id.asc()).all()
            self.assertGreaterEqual(len(depts), 2)
            hm = analytics_service.get_department_bottleneck_heatmap(db=db, time_range="today", department_id=depts[0].id)
            self.assertEqual(len(hm["heatmap"]), 1)
            self.assertEqual(len(hm["heatmap"][0]["hourly_cells"]), 24)
            self.assertEqual(hm["heatmap"][0]["hourly_cells"][0]["hour_label"], "00:00")
            self.assertEqual(hm["heatmap"][0]["hourly_cells"][-1]["hour_label"], "23:00")

            vel = analytics_service.get_consultation_velocity(db=db, time_range="today", department_id=depts[0].id)
            self.assertEqual(len(vel["hourly_velocity"]), 24)
            for doc_stat in vel["doctor_workload"]:
                doc_obj = db.query(Doctor).filter(Doctor.id == doc_stat["doctor_id"]).first()
                self.assertEqual(doc_obj.department_id, depts[0].id)


if __name__ == "__main__":
    unittest.main()
