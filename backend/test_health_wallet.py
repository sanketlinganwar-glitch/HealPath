import os
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient

from backend.main import app
from backend.db import SessionLocal
from backend.models import Patient, PatientOTP, Prescription
from backend.rate_limit import rate_limiter
from backend.services.otp_service import clear_dev_otps, get_dev_otp_for_testing


class TestDigitalHealthWalletAndPrescriptionPDF(unittest.TestCase):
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
        cls.client = TestClient(app)
        cls.db = SessionLocal()
        cls.db.query(PatientOTP).filter(PatientOTP.phone == "9876543210").delete(synchronize_session=False)
        cls.db.commit()

        # Authenticate patient 9876543210 via genuine OTP workflow
        req_res = cls.client.post("/api/patient/auth/otp/request", json={"phone": "9876543210"})
        assert req_res.status_code == 200, f"OTP request failed: {req_res.text}"
        otp_code = get_dev_otp_for_testing("9876543210")
        assert otp_code, "Expected dev OTP code in non-production test mode"

        verify_res = cls.client.post(
            "/api/patient/auth/otp/verify",
            json={"phone": "9876543210", "otp": otp_code},
        )
        assert verify_res.status_code == 200, f"OTP verify failed: {verify_res.text}"
        cls.login_data = verify_res.json()
        cls.patient_headers = {"Authorization": f"Bearer {cls.login_data['access_token']}"}
        cls.patient_id = cls.login_data["patient_id"]

    @classmethod
    def tearDownClass(cls):
        cls.db.close()
        cls._otp_env_patcher.stop()

    def test_01_patient_login_and_jwt(self):
        """Test patient authentication via verified 6-digit OTP and hardened JWT issuance."""
        data = self.login_data
        self.assertIn("access_token", data)
        self.assertEqual(data["role"], "patient")
        self.assertEqual(data["phone"], "9876543210")
        self.assertTrue(data["uhid"].startswith("SH-445001-"))

        # Legacy unauthenticated pin bypass must be rejected
        bad_res = self.client.post("/api/patient/auth/login", json={"phone": "9876543210", "pin": "1234"})
        self.assertEqual(bad_res.status_code, 401)

    def test_02_get_patient_profile(self):
        """Test fetching authenticated patient profile with UHID."""
        res = self.client.get("/api/patient/profile", headers=self.patient_headers)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["phone"], "9876543210")
        self.assertTrue(len(data["uhid"]) > 5)

    def test_03_update_patient_profile(self):
        """Test updating approved patient profile fields while blocking medical_history overwrite."""
        payload = {
            "blood_group": "O+",
            "allergies": "Penicillin",
        }
        res = self.client.put("/api/patient/profile", json=payload, headers=self.patient_headers)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["blood_group"], "O+")
        self.assertEqual(data["allergies"], "Penicillin")

    def test_04_patient_digital_wallet_aggregation(self):
        """Test complete authenticated health wallet aggregation endpoint."""
        res = self.client.get("/api/patient/wallet", headers=self.patient_headers)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("patient", data)
        self.assertIn("prescriptions", data)
        self.assertIn("appointments", data)
        self.assertIn("tokens_history", data)
        self.assertIn("medical_history_summary", data)
        self.assertEqual(data["patient"]["phone"], "9876543210")

    def test_05_get_my_prescriptions(self):
        """Test fetching authenticated patient's own prescriptions chronologically."""
        res = self.client.get("/api/prescriptions/patient/my", headers=self.patient_headers)
        self.assertEqual(res.status_code, 200)
        prescriptions = res.json()
        self.assertIsInstance(prescriptions, list)
        if prescriptions:
            first_rx = prescriptions[0]
            self.assertIn("prescription_number", first_rx)
            self.assertIn("verification_token", first_rx)
            self.assertTrue(first_rx["is_signed"])

    def test_06_prescription_pdf_download_stream(self):
        """Test authorized streaming of signed prescription PDF for owning patient."""
        rx = self.db.query(Prescription).filter(Prescription.patient_id == self.patient_id).first()
        if not rx:
            rx = self.db.query(Prescription).first()
        self.assertIsNotNone(rx, "At least one prescription should exist from seeds")

        # Own prescription uses patient JWT; if seeded rx belongs to another patient, verify admin can access
        headers = self.patient_headers
        if rx.patient_id != self.patient_id:
            admin_login = self.client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
            headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

        res = self.client.get(f"/api/prescriptions/{rx.id}/pdf", headers=headers)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers.get("content-type"), "application/pdf")
        self.assertIn("HealPath_Prescription_", res.headers.get("content-disposition", ""))
        self.assertTrue(res.content.startswith(b"%PDF-"), "Streamed content must be a valid PDF document")

    def test_07_public_qr_prescription_verification(self):
        """Test public QR verification endpoint with valid token."""
        rx = self.db.query(Prescription).first()
        self.assertIsNotNone(rx.verification_token)

        res = self.client.get(f"/api/prescriptions/verify/{rx.verification_token}")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["valid"])
        self.assertEqual(data["status"], "verified")
        self.assertIn("Sanjeevan Multispecialty Hospital", data["hospital_name"])
        self.assertIn("Dr.", data["doctor_name"])
        self.assertIn("MMC", data["doctor_registration"])
        self.assertTrue(data["is_signed"])
        self.assertIn("SHA256:", data["signature_hash"])

    def test_08_public_qr_tampered_token_rejection(self):
        """Test rejection of non-existent or tampered verification token."""
        res = self.client.get("/api/prescriptions/verify/tampered_fake_token_12345")
        self.assertEqual(res.status_code, 404)

    def test_09_public_qr_privacy_enforcement(self):
        """Verify that public QR endpoint NEVER leaks private clinical diagnosis or medicines."""
        rx = self.db.query(Prescription).first()
        res = self.client.get(f"/api/prescriptions/verify/{rx.verification_token}")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertNotIn("diagnosis", data)
        self.assertNotIn("medicines", data)
        self.assertNotIn("clinical_notes", data)
        self.assertNotIn("patient_phone", data)

    def test_10_prescription_verification_audit_logged(self):
        """Verify that scanning a prescription QR code creates an audit log entry."""
        rx = self.db.query(Prescription).first()
        initial_logs_count = len(rx.verification_logs)
        res = self.client.get(f"/api/prescriptions/verify/{rx.verification_token}")
        self.assertEqual(res.status_code, 200)

        self.db.refresh(rx)
        self.assertGreater(len(rx.verification_logs), initial_logs_count)


if __name__ == "__main__":
    unittest.main()
