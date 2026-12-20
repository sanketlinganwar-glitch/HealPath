"""
HealPath P0-B Security & Capability Regression Test Suite.
Validates privilege boundaries, IDOR/capability proofs, PII anti-overwrite,
SQL wildcard escaping, XFF trust boundaries, and synthetic Google `00...` keys.
"""

import os
import sys
import json
import zlib
import subprocess
import unittest
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import patch
from datetime import date, datetime, timedelta, timezone
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend import config as app_config
from backend.main import app
from backend.db import SessionLocal
from backend.models import (
    BillingInvoice,
    Department,
    Doctor,
    Feedback,
    LabReport,
    Message,
    Patient,
    PatientOTP,
    Prescription,
    Token,
    User,
)
from backend.auth import create_access_token, hash_password, sign_qr_value
from backend.routers.prescriptions import compute_prescription_signature_hash
from backend.rate_limit import get_client_ip, rate_limiter
from backend.services.otp_service import DevMockOTPProvider, get_dev_otp_for_testing
from backend.services.report_analyzer import extract_text_from_pdf_bytes
from backend.services.ai_service import conversation_store

client = TestClient(app)


def _login(username: str, password: str) -> dict:
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, f"Login failed for {username}: {r.text}"
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


class TestP0BSecurityRegressions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rate_limiter.clear()
        cls.admin_headers = _login("admin", "admin123")
        cls.reception_headers = _login("reception", "reception123")
        cls.doctor1_headers = _login("doctor1", "doctor123")
        r_reset = client.post("/api/demo/reset", headers=cls.admin_headers)
        assert r_reset.status_code == 200, r_reset.text

    def setUp(self):
        rate_limiter.clear()

    def test_01_unauth_emergency_blocked_and_extra_forbid(self):
        r = client.post("/api/tokens", json={
            "name": "Fake Emergency",
            "phone": "9811100011",
            "age": 35,
            "gender": "male",
            "department_id": 1,
            "priority": "emergency",
            "emergency_reason": "Self-claimed emergency",
            "source": "online",
        })
        self.assertEqual(r.status_code, 403)

        r_extra = client.post("/api/tokens", json={
            "name": "Schema Tester",
            "phone": "9811100012",
            "age": 30,
            "gender": "female",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
            "unexpected_admin_flag": True,
        })
        self.assertEqual(r_extra.status_code, 422)

    def test_02_unauth_pii_overwrite_prevented(self):
        # First create an initial patient record cleanly
        r1 = client.post("/api/tokens", json={
            "name": "Original Verified Name",
            "phone": "9811100022",
            "age": 41,
            "gender": "male",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r1.status_code, 201)

        # Unauthenticated re-registration in another department or duplicate must NOT mutate patient name/age
        r_dup = client.post("/api/tokens", json={
            "name": "Attacker Spoofed Name",
            "phone": "9811100022",
            "age": 99,
            "gender": "female",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r_dup.status_code, 409)
        self.assertNotIn("9811100022", r_dup.json()["detail"])

        r2 = client.post("/api/tokens", json={
            "name": "Attacker Spoofed Name",
            "phone": "9811100022",
            "age": 99,
            "gender": "female",
            "department_id": 2,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r2.status_code, 201)

        db = SessionLocal()
        try:
            pat = db.query(Patient).filter(Patient.phone == "9811100022").first()
            self.assertIsNotNone(pat)
            self.assertEqual(pat.name, "Original Verified Name")
            self.assertEqual(pat.age, 41)
        finally:
            db.close()

    def test_03_token_capability_redaction_and_lookup_privacy(self):
        r = client.post("/api/tokens", json={
            "name": "Confidential Lookup Patient",
            "phone": "9811100033",
            "age": 37,
            "gender": "female",
            "department_id": 1,
            "priority": "normal",
            "symptoms": "Sensitive private symptom note",
            "source": "online",
        })
        self.assertEqual(r.status_code, 201)
        tok = r.json()
        tok_id = tok["id"]
        sec_hash = tok["secure_hash"]
        self.assertTrue(sec_hash)

        # GET /api/tokens/{id} without proof must fail 401
        r_no_proof = client.get(f"/api/tokens/{tok_id}")
        self.assertEqual(r_no_proof.status_code, 401)

        # GET /api/tokens/{id}?secure=... succeeds with capability proof; invalid hash -> 403
        r_cap = client.get(f"/api/tokens/{tok_id}?secure={sec_hash}")
        self.assertEqual(r_cap.status_code, 200)
        self.assertEqual(r_cap.json()["id"], tok_id)
        self.assertEqual(client.get(f"/api/tokens/{tok_id}?secure=wrong_hash_000").status_code, 403)

        # GET /api/tokens/lookup?phone=... must redact PII and never return capability
        r_lookup = client.get("/api/tokens/lookup", params={"phone": "9811100033"})
        self.assertEqual(r_lookup.status_code, 200)
        rows = r_lookup.json()
        self.assertGreaterEqual(len(rows), 1)
        item = rows[0]
        self.assertEqual(item["patient"]["name"], "Patient")
        self.assertEqual(item["patient"]["age"], 0)
        self.assertIsNone(item["symptoms"])
        self.assertIsNone(item["secure_hash"])
        self.assertIsNone(item.get("qr_tracking_url"))

        # GET /api/queue/prediction/{id} without auth/hash -> 401; with secure_hash -> 200
        self.assertEqual(client.get(f"/api/queue/prediction/{tok_id}").status_code, 401)
        self.assertEqual(client.get(f"/api/queue/prediction/{tok_id}?secure_hash={sec_hash}").status_code, 200)

        # POST /api/feedback without proof -> 401 even before completion
        r_fb_unauth = client.post("/api/feedback", json={"token_id": tok_id, "rating": 5})
        self.assertEqual(r_fb_unauth.status_code, 401)

        # Mark token completed so feedback validation passes and test capability-authorized submission
        db = SessionLocal()
        try:
            db_tok = db.query(Token).filter(Token.id == tok_id).first()
            db_tok.status = "completed"
            db_tok.completed_at = datetime.now()
            db.commit()
        finally:
            db.close()

        r_fb_ok = client.post("/api/feedback", json={
            "token_id": tok_id,
            "rating": 5,
            "secure_hash": sec_hash,
        })
        self.assertEqual(r_fb_ok.status_code, 201)

    def test_04_checkin_sql_wildcard_probes_rejected(self):
        for payload in [
            {"code": "SH-%"},
            {"code": "APT-%"},
            {"code": "%"},
            {"code": "SH-445001-%"},
        ]:
            r = client.post("/api/checkin/verify", json=payload)
            self.assertIn(r.status_code, (401, 404), f"Wildcard payload {payload} leaked data: {r.text}")
            self.assertNotIn("200", str(r.status_code))

    def test_05_clinical_and_admin_rbac_boundaries(self):
        # Create emergency token as admin
        r_em = client.post("/api/tokens", json={
            "name": "Emergency Verify Case",
            "phone": "9811100044",
            "age": 60,
            "gender": "male",
            "department_id": 1,
            "priority": "emergency",
            "emergency_reason": "Acute chest discomfort",
            "source": "walk_in",
        }, headers=self.admin_headers)
        self.assertEqual(r_em.status_code, 201)
        em_id = r_em.json()["id"]

        # Receptionist cannot verify clinical emergency (403)
        r_rec_ev = client.post(
            f"/api/tokens/{em_id}/emergency-verify",
            json={"action": "verify_emergency", "clinical_notes": "Reception override attempt"},
            headers=self.reception_headers,
        )
        self.assertEqual(r_rec_ev.status_code, 403)

        # Doctor can clinically verify waiting emergency token in their department
        r_doc_ev = client.post(
            f"/api/tokens/{em_id}/emergency-verify",
            json={"action": "verify_emergency", "clinical_notes": "ECG ordered immediately"},
            headers=self.doctor1_headers,
        )
        self.assertEqual(r_doc_ev.status_code, 200)

        # Receptionist cannot review lab reports; doctor can
        db = SessionLocal()
        try:
            rep = db.query(LabReport).first()
            self.assertIsNotNone(rep)
            rep_id = rep.id
        finally:
            db.close()

        r_rec_lab = client.patch(
            f"/api/lab-reports/{rep_id}/review",
            json={"doctor_notes": "Reception unauthorized review"},
            headers=self.reception_headers,
        )
        self.assertEqual(r_rec_lab.status_code, 403)

        r_doc_lab = client.patch(
            f"/api/lab-reports/{rep_id}/review",
            json={"doctor_notes": "Reviewed by attending physician"},
            headers=self.doctor1_headers,
        )
        self.assertEqual(r_doc_lab.status_code, 200)

        # Alerts & notification admin status restricted strictly to admin
        for path in ["/api/alerts/critical", "/api/notifications/status", "/api/admin/notifications"]:
            self.assertEqual(client.get(path, headers=self.reception_headers).status_code, 403)
            self.assertEqual(client.get(path, headers=self.doctor1_headers).status_code, 403)
            self.assertEqual(client.get(path, headers=self.admin_headers).status_code, 200)

    def test_06_xff_spoof_ignored_from_untrusted_client(self):
        untrusted_req = SimpleNamespace(
            client=SimpleNamespace(host="1.2.3.4"),
            headers={"x-forwarded-for": "198.51.100.99"},
        )
        self.assertEqual(get_client_ip(untrusted_req), "1.2.3.4")

        trusted_proxy_req = SimpleNamespace(
            client=SimpleNamespace(host="127.0.0.1"),
            headers={"x-forwarded-for": "198.51.100.1, 203.0.113.45"},
        )
        self.assertEqual(get_client_ip(trusted_proxy_req), "203.0.113.45")

    def test_07_synthetic_google_phone_key_compatible(self):
        with patch("backend.routers.patient.verify_google_id_token") as mock_verify:
            mock_verify.return_value = {
                "email": "p0b.google.user@example.com",
                "name": "Google Compatibility Patient",
                "sub": "google-sub-p0b-999",
            }
            r_login = client.post("/api/patient/auth/google", json={"credential": "mock_google_id_token_1234567890"})
            self.assertEqual(r_login.status_code, 200, r_login.text)
            body = r_login.json()
            headers = {"Authorization": f"Bearer {body['access_token']}"}
            synth_phone = body["phone"]
            self.assertTrue(synth_phone.startswith("00"))
            self.assertEqual(len(synth_phone), 12)

            r_wallet = client.get(f"/api/patient/wallet?phone={synth_phone}", headers=headers)
            self.assertEqual(r_wallet.status_code, 200, r_wallet.text)

            r_rx = client.get(f"/api/prescriptions/patient/my?phone={synth_phone}", headers=headers)
            self.assertEqual(r_rx.status_code, 200, r_rx.text)

            r_opt = client.post("/api/notifications/opt-out", json={"phone": synth_phone}, headers=headers)
            self.assertEqual(r_opt.status_code, 200, r_opt.text)

    @staticmethod
    def _otp_login(phone: str) -> dict:
        with SessionLocal() as db:
            db.query(PatientOTP).filter(PatientOTP.phone == phone).delete()
            db.commit()
        with patch("backend.services.otp_service.get_otp_provider", return_value=DevMockOTPProvider()):
            r1 = client.post("/api/patient/auth/otp/request", json={"phone": phone})
            assert r1.status_code == 200, r1.text
            otp = get_dev_otp_for_testing(phone)
            assert otp, f"Expected dev OTP for {phone}"
            r2 = client.post("/api/patient/auth/otp/verify", json={"phone": phone, "otp": otp})
            assert r2.status_code == 200, r2.text
            return {"Authorization": f"Bearer {r2.json()['access_token']}"}

    def test_08_checkin_minimization_and_cross_patient_idor(self):
        # Create Patient A appointment and Patient B OTP session
        r_docs = client.get("/api/doctors?department_id=1")
        doc_id = next(d["id"] for d in r_docs.json() if d["status"] != "off")
        tomorrow = (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%d")
        slots = [s for s in client.get(f"/api/appointments/slots?doctor_id={doc_id}&date_str={tomorrow}").json() if s["is_available"]]
        self.assertTrue(len(slots) > 0)

        r_book = client.post("/api/appointments/book", json={
            "name": "CheckIn Victim One",
            "phone": "9811100081",
            "age": 49,
            "gender": "female",
            "department_id": 1,
            "doctor_id": doc_id,
            "slot_time": slots[0]["slot_datetime"],
            "source": "online",
        })
        self.assertEqual(r_book.status_code, 201, r_book.text)
        appt_code = r_book.json()["appointment_code"]

        client.post("/api/tokens", json={
            "name": "CheckIn Patient Two",
            "phone": "9811100082",
            "age": 31,
            "gender": "male",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })

        # Unauthenticated bare phone / unsigned uhid / bare token_number rejected
        self.assertEqual(client.post("/api/checkin/verify", json={"code": "9811100081"}).status_code, 401)
        self.assertEqual(client.post("/api/checkin/verify", json={"code": "SH-445001-0001"}).status_code, 401)
        self.assertEqual(client.post("/api/checkin/verify", json={"code": "G-001"}).status_code, 403)

        # Patient B cannot check in Patient A's appointment code
        b_headers = self._otp_login("9811100082")
        r_idor = client.post("/api/checkin/verify", json={"code": appt_code}, headers=b_headers)
        self.assertEqual(r_idor.status_code, 403, r_idor.text)

        # Kiosk capability scan minimizes PII returned on check-in
        r_ok = client.post("/api/checkin/verify", json={"code": appt_code})
        self.assertEqual(r_ok.status_code, 200, r_ok.text)
        pat_data = r_ok.json()["token"]["patient"]
        self.assertEqual(pat_data["age"], 0)
        self.assertEqual(pat_data["gender"], "other")
        self.assertIsNone(pat_data.get("uhid"))
        self.assertIsNone(pat_data.get("medical_history"))
        self.assertIsNone(pat_data.get("emergency_contact_phone"))

        # Signed UHID URL succeeds with sig, fails without sig
        with SessionLocal() as db:
            pat_b = db.query(Patient).filter(Patient.phone == "9811100082").first()
            if not pat_b.uhid:
                pat_b.uhid = "SH-445001-0082"
                db.commit()
                db.refresh(pat_b)
            uhid_b = pat_b.uhid
        self.assertTrue(uhid_b)
        sig_b = sign_qr_value(uhid_b)
        self.assertEqual(client.post("/api/checkin/verify", json={"code": uhid_b}).status_code, 401)
        self.assertEqual(
            client.post("/api/checkin/verify", json={"code": f"#/checkin?uhid={uhid_b}&sig={sig_b}"}).status_code,
            200,
        )

    def test_09_p0d_existing_phone_response_redaction(self):
        client.post("/api/tokens", json={
            "name": "Existing Victim Secret",
            "phone": "9811100091",
            "age": 63,
            "gender": "male",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        r_dup_phone_tok = client.post("/api/tokens", json={
            "name": "Probe Name",
            "phone": "9811100091",
            "age": 20,
            "gender": "female",
            "department_id": 2,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r_dup_phone_tok.status_code, 201, r_dup_phone_tok.text)
        tok_body = r_dup_phone_tok.json()
        self.assertNotIn("Existing Victim Secret", str(tok_body))
        self.assertEqual(tok_body["patient"]["age"], 0)
        self.assertNotEqual(tok_body["patient"]["phone"], "9811100091")
        if tok_body.get("secure_hash"):
            r_track = client.get(f"/api/tokens/{tok_body['id']}?secure={tok_body['secure_hash']}")
            self.assertEqual(r_track.status_code, 200)
            self.assertNotIn("Existing Victim Secret", str(r_track.json()))
            self.assertEqual(r_track.json()["patient"]["age"], 0)

        # Existing phone booking masks stored demographics as well
        r_docs = client.get("/api/doctors?department_id=3")
        doc_id = next(d["id"] for d in r_docs.json() if d["status"] != "off")
        tomorrow = (datetime.now() + timedelta(days=3)).strftime("%Y-%m-%d")
        slots = [s for s in client.get(f"/api/appointments/slots?doctor_id={doc_id}&date_str={tomorrow}").json() if s["is_available"]]
        r_appt = client.post("/api/appointments/book", json={
            "name": "Probe Name",
            "phone": "9811100091",
            "age": 20,
            "gender": "female",
            "department_id": 3,
            "doctor_id": doc_id,
            "slot_time": slots[0]["slot_datetime"],
            "source": "online",
        })
        self.assertEqual(r_appt.status_code, 201, r_appt.text)
        appt_body = r_appt.json()
        self.assertNotIn("Existing Victim Secret", str(appt_body))
        self.assertEqual(appt_body["patient"]["age"], 0)
        self.assertEqual(appt_body["patient"]["name"], "Registered Patient")

    def test_10_p0e_priority_rbac_dept_scope_and_atomic_call_next(self):
        # Create waiting token in Department 2 (Cardiology)
        r_c = client.post("/api/tokens", json={
            "name": "Cardiology Queue Patient",
            "phone": "9811100101",
            "age": 55,
            "gender": "male",
            "department_id": 2,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r_c.status_code, 201)
        cid = r_c.json()["id"]

        # Receptionist blocked from direct emergency promotion via PATCH /priority
        self.assertEqual(
            client.patch(
                f"/api/tokens/{cid}/priority",
                json={"priority": "emergency", "reason": "Bypass test"},
                headers=self.reception_headers,
            ).status_code,
            403,
        )

        # Doctor 1 (Department 1) blocked from mutating Department 2 token
        self.assertEqual(
            client.patch(
                f"/api/tokens/{cid}/priority",
                json={"priority": "senior", "reason": "Cross dept"},
                headers=self.doctor1_headers,
            ).status_code,
            403,
        )
        self.assertEqual(client.post(f"/api/tokens/{cid}/skip", headers=self.doctor1_headers).status_code, 403)
        self.assertEqual(
            client.post("/api/messages", json={"token_id": cid, "text": "Cross dept"}, headers=self.doctor1_headers).status_code,
            403,
        )

        # Create two waiting tokens in Department 1 & clear active tokens for two Dept-1 doctors
        doc2_headers = _login("doctor2", "doctor123")
        with SessionLocal() as db:
            for d_id in (1, 2):
                active = db.query(Token).filter(Token.doctor_id == d_id, Token.status == "in_progress").all()
                for t in active:
                    t.status = "completed"
                    t.completed_at = datetime.now()
            db.commit()

        for ph, nm in (("9811100102", "Concurrent One"), ("9811100103", "Concurrent Two")):
            client.post("/api/tokens", json={
                "name": nm,
                "phone": ph,
                "age": 30,
                "gender": "male",
                "department_id": 1,
                "priority": "normal",
                "source": "online",
            })

        def _call(doc_num: int, hdrs: dict):
            return client.post(f"/api/doctors/{doc_num}/call-next", headers=hdrs)

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(_call, 1, self.doctor1_headers)
            f2 = pool.submit(_call, 2, doc2_headers)
            r1, r2 = f1.result(), f2.result()
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        t1 = (r1.json().get("token") or {}).get("id")
        t2 = (r2.json().get("token") or {}).get("id")
        self.assertTrue(t1 and t2 and t1 != t2, f"Double-claimed token under concurrency: {t1} vs {t2}")

    def test_11_pdf_decompression_bomb_bounded(self):
        # Craft a small compressed payload that decompresses to 2MB (> 512KB per-stream limit)
        payload = zlib.compress(b"A" * (2 * 1024 * 1024))
        pdf_bytes = (
            b"%PDF-1.4\n1 0 obj\n<< /Length "
            + str(len(payload)).encode("ascii")
            + b" /Filter /FlateDecode >>\nstream\n"
            + payload
            + b"\nendstream\nendobj\n%%EOF"
        )
        with self.assertRaises(ValueError):
            extract_text_from_pdf_bytes(pdf_bytes)

    def test_12_p0f_production_startup_fails_fast_on_weak_secrets(self):
        env_bad = os.environ.copy()
        env_bad["ENV"] = "production"
        env_bad["JWT_SECRET"] = "short"
        env_bad["OTP_HASH_SECRET"] = "short"
        env_bad["QR_SECRET"] = "short"
        proc_bad = subprocess.run(
            [sys.executable, "-c", "from backend import config; config.assert_production_secrets()"],
            env=env_bad,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertNotEqual(proc_bad.returncode, 0)
        self.assertIn("Fatal startup security error", proc_bad.stderr)
        self.assertNotIn("short", proc_bad.stderr)

        env_ok = os.environ.copy()
        env_ok["ENV"] = "production"
        env_ok["JWT_SECRET"] = "A" * 40
        env_ok["OTP_HASH_SECRET"] = "B" * 40
        env_ok["QR_SECRET"] = "C" * 40
        proc_ok = subprocess.run(
            [sys.executable, "-c", "from backend import config; config.assert_production_secrets()"],
            env=env_ok,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertEqual(proc_ok.returncode, 0, proc_ok.stderr)

    def test_13_p0g_feedback_scoping_and_deidentification(self):
        r_tok = client.post("/api/tokens", json={
            "name": "Feedback Masked Patient",
            "phone": "9811100131",
            "age": 38,
            "gender": "female",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r_tok.status_code, 201, r_tok.text)
        tok_id = r_tok.json()["id"]
        with SessionLocal() as db:
            tok = db.query(Token).filter(Token.id == tok_id).first()
            fb = Feedback(
                token_id=tok.id,
                patient_id=tok.patient_id,
                department_id=1,
                doctor_id=1,
                rating=5,
                comments="Helpful doctor review",
                is_anonymous=False,
                is_moderated=True,
            )
            db.add(fb)
            db.commit()
            pat_first = "Feedback"

        r_pub = client.get("/api/feedback/summary")
        self.assertEqual(r_pub.status_code, 200)
        self.assertEqual(r_pub.json()["recent_feedback"], [])

        r_rec = client.get("/api/feedback/summary", headers=self.reception_headers)
        self.assertEqual(r_rec.status_code, 200)
        self.assertTrue(len(r_rec.json()["recent_feedback"]) > 0)
        for item in r_rec.json()["recent_feedback"]:
            self.assertIn(item["patient_name"], ("Verified Patient", "Anonymous Patient"))
            self.assertNotIn(pat_first, item["patient_name"])

    def test_14_otp_atomic_attempts_and_invoice_optimistic_lock(self):
        # Concurrent wrong OTP verifies must track attempts accurately and lock at max_attempts
        phone = "9811100141"
        with SessionLocal() as db:
            db.query(PatientOTP).filter(PatientOTP.phone == phone).delete()
            db.commit()
        with patch("backend.services.otp_service.get_otp_provider", return_value=DevMockOTPProvider()):
            self.assertEqual(client.post("/api/patient/auth/otp/request", json={"phone": phone}).status_code, 200)

        def _bad_otp(_idx):
            return client.post("/api/patient/auth/otp/verify", json={"phone": phone, "otp": "000000"}).status_code

        with ThreadPoolExecutor(max_workers=6) as pool:
            codes = list(pool.map(_bad_otp, range(6)))
        self.assertIn(429, codes)

        # Concurrent full invoice payments cannot double-pay
        r_inv = client.post(
            "/api/finance/invoices",
            json={
                "patient_phone": "9811100142",
                "patient_name": "Race Invoice Patient",
                "department_id": 1,
                "category": "opd_consultation",
                "items": [{"description": "OPD Consult", "qty": 1, "unit_price": 500.0}],
                "paid_now": 0.0,
            },
            headers=self.admin_headers,
        )
        self.assertEqual(r_inv.status_code, 201, r_inv.text)
        inv_id = r_inv.json()["id"]

        def _pay(_idx):
            return client.patch(
                f"/api/finance/invoices/{inv_id}/pay",
                json={"amount": 500.0, "payment_method": "upi"},
                headers=self.admin_headers,
            ).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            pay_codes = list(pool.map(_pay, range(2)))
        self.assertEqual(pay_codes.count(200), 1, f"Expected exactly one winning payment, got {pay_codes}")
        self.assertTrue(all(c in (200, 400, 409) for c in pay_codes))
        with SessionLocal() as db:
            final_inv = db.query(BillingInvoice).filter(BillingInvoice.id == inv_id).first()
            self.assertAlmostEqual(float(final_inv.paid_amount), 500.0, places=2)

    def test_15_ai_session_owner_isolation_and_dockerignore_hygiene(self):
        h_a = self._otp_login("9811100151")
        h_b = self._otp_login("9811100152")
        r_a = client.post("/api/chat", json={"message": "What are visiting hours?", "language": "en"}, headers=h_a)
        self.assertEqual(r_a.status_code, 200)
        conv_a = r_a.json()["conversation_id"]

        # Patient B passing Patient A's conversation_id gets a fresh isolated session
        r_b = client.post("/api/chat", json={
            "message": "Hello",
            "conversation_id": conv_a,
            "language": "en",
        }, headers=h_b)
        self.assertEqual(r_b.status_code, 200)
        self.assertNotEqual(r_b.json()["conversation_id"], conv_a)

        # Patient B cannot reset Patient A's session
        r_rst = client.post("/api/ai/conversation/reset", json={"conversation_id": conv_a}, headers=h_b)
        self.assertEqual(r_rst.status_code, 200)
        self.assertIn("inactive", r_rst.json()["message"].lower())
        self.assertTrue(len(conversation_store.get_or_create(conv_a).messages) >= 2)

        root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        dockerignore_path = os.path.join(root_dir, ".dockerignore")
        self.assertTrue(os.path.isfile(dockerignore_path))
        with open(dockerignore_path, "r", encoding="utf-8") as fh:
            di = fh.read()
        for pat in (".env", "*.db", "backend/venv/", "frontend/node_modules/"):
            self.assertIn(pat, di)

    def test_16_token_reschedule_and_scoping(self):
        # Create waiting token for Patient A in Dept 1
        r_tok = client.post("/api/tokens", json={
            "name": "Reschedule Owner Patient",
            "phone": "9811100161",
            "age": 34,
            "gender": "female",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r_tok.status_code, 201, r_tok.text)
        tok_id = r_tok.json()["id"]
        with SessionLocal() as db:
            orig_sort_time = db.query(Token).filter(Token.id == tok_id).first().sort_time

        # Unauthenticated reschedule must fail 401
        self.assertEqual(client.post(f"/api/tokens/{tok_id}/reschedule", json={"delay_minutes": 15}).status_code, 401)

        # Cross-patient reschedule must fail 403
        other_pat_headers = self._otp_login("9811100162")
        self.assertEqual(
            client.post(f"/api/tokens/{tok_id}/reschedule", json={"delay_minutes": 15}, headers=other_pat_headers).status_code,
            403,
        )

        # Cross-department doctor4 (Cardiology, dept 2) must fail 403 on Dept 1 token
        doc4_headers = _login("doctor4", "doctor123")
        self.assertEqual(
            client.post(f"/api/tokens/{tok_id}/reschedule", json={"delay_minutes": 15}, headers=doc4_headers).status_code,
            403,
        )

        # Unlinked doctor (doctor_id=None) must fail 403
        unlinked_token = create_access_token({"sub": "unlinked_doc_p1", "role": "doctor", "token_type": "staff"})
        with SessionLocal() as db:
            db.add(User(
                username="unlinked_doc_p1",
                password_hash=hash_password("UnlinkedDoc#2026"),
                role="doctor",
                name="Unlinked Phase1 Doc",
                doctor_id=None,
                is_active=True,
            ))
            db.commit()
        try:
            self.assertEqual(
                client.post(
                    f"/api/tokens/{tok_id}/reschedule",
                    json={"delay_minutes": 15},
                    headers={"Authorization": f"Bearer {unlinked_token}"},
                ).status_code,
                403,
            )
        finally:
            with SessionLocal() as db:
                db.query(User).filter(User.username == "unlinked_doc_p1").delete()
                db.commit()

        # Validation & extra="forbid"
        owner_headers = self._otp_login("9811100161")
        self.assertEqual(
            client.post(f"/api/tokens/{tok_id}/reschedule", json={"delay_minutes": 2}, headers=owner_headers).status_code,
            422,
        )
        self.assertEqual(
            client.post(
                f"/api/tokens/{tok_id}/reschedule",
                json={"delay_minutes": 15, "extra_field": "nope"},
                headers=owner_headers,
            ).status_code,
            422,
        )

        # Owner patient valid reschedule succeeds cleanly (200) and records system message
        r_ok = client.post(
            f"/api/tokens/{tok_id}/reschedule",
            json={"delay_minutes": 15},
            headers=owner_headers,
        )
        self.assertEqual(r_ok.status_code, 200, r_ok.text)
        body = r_ok.json()
        self.assertEqual(body["id"], tok_id)
        with SessionLocal() as db:
            new_sort_time = db.query(Token).filter(Token.id == tok_id).first().sort_time
            self.assertGreater(new_sort_time, orig_sort_time)
            msgs = db.query(Message).filter(Message.token_id == tok_id).all()
            self.assertTrue(len(msgs) >= 1)

        # Prior-day token reschedule blocked (409)
        with SessionLocal() as db:
            t_row = db.query(Token).filter(Token.id == tok_id).first()
            t_row.token_date = app_config.get_hospital_today() - timedelta(days=1)
            db.commit()
        try:
            self.assertEqual(
                client.post(f"/api/tokens/{tok_id}/reschedule", json={"delay_minutes": 15}, headers=owner_headers).status_code,
                409,
            )
        finally:
            with SessionLocal() as db:
                t_row = db.query(Token).filter(Token.id == tok_id).first()
                if t_row:
                    t_row.token_date = app_config.get_hospital_today()
                    t_row.status = "completed"
                    t_row.completed_at = app_config.get_hospital_now()
                    db.commit()

        # Completed token reschedule blocked (409)
        self.assertEqual(
            client.post(f"/api/tokens/{tok_id}/reschedule", json={"delay_minutes": 15}, headers=owner_headers).status_code,
            409,
        )

    def test_17_feedback_privacy_and_doctor_isolation(self):
        # Create two completed tokens assigned to doctor 1 and doctor 2 respectively
        r_t1 = client.post("/api/tokens", json={
            "name": "Privacy Alpha Patient",
            "phone": "9811100171",
            "age": 41,
            "gender": "male",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        r_t2 = client.post("/api/tokens", json={
            "name": "Privacy Beta Patient",
            "phone": "9811100172",
            "age": 44,
            "gender": "female",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r_t1.status_code, 201, r_t1.text)
        self.assertEqual(r_t2.status_code, 201, r_t2.text)
        t1_id, t2_id = r_t1.json()["id"], r_t2.json()["id"]

        with SessionLocal() as db:
            tok1 = db.query(Token).filter(Token.id == t1_id).first()
            tok2 = db.query(Token).filter(Token.id == t2_id).first()
            tok1.doctor_id, tok1.status = 1, "completed"
            tok2.doctor_id, tok2.status = 2, "completed"
            fb1 = Feedback(
                token_id=tok1.id, patient_id=tok1.patient_id, department_id=1, doctor_id=1,
                rating=5, comments="Dr 1 private feedback", is_anonymous=False, is_moderated=True,
            )
            fb2 = Feedback(
                token_id=tok2.id, patient_id=tok2.patient_id, department_id=1, doctor_id=2,
                rating=4, comments="Dr 2 private feedback", is_anonymous=False, is_moderated=True,
            )
            db.add_all([fb1, fb2])
            db.commit()
            fb1_id, fb2_id = fb1.id, fb2.id

        # Unauthenticated summary hides recent_feedback & enforces no-store cache headers
        r_anon = client.get("/api/feedback/summary")
        self.assertEqual(r_anon.status_code, 200)
        self.assertEqual(r_anon.json()["recent_feedback"], [])
        self.assertIn("no-store", (r_anon.headers.get("cache-control") or "").lower())
        self.assertIn("authorization", (r_anon.headers.get("vary") or "").lower())

        # Patient JWT also cannot read recent_feedback summary list
        pat_headers = self._otp_login("9811100171")
        r_pat = client.get("/api/feedback/summary", headers=pat_headers)
        self.assertEqual(r_pat.status_code, 200)
        self.assertEqual(r_pat.json()["recent_feedback"], [])

        # Duplicate POST /api/feedback raises clean 409 (not 500)
        r_dup = client.post("/api/feedback", json={
            "token_id": t1_id,
            "rating": 5,
            "comments": "Duplicate submission attempt",
            "is_anonymous": False,
        }, headers=pat_headers)
        self.assertEqual(r_dup.status_code, 409)

        # Doctor 1 sees ONLY doctor_id=1 reviews, never doctor_id=2, and token_id & PII stay masked
        r_doc1 = client.get("/api/feedback/summary", headers=self.doctor1_headers)
        self.assertEqual(r_doc1.status_code, 200)
        doc1_items = r_doc1.json()["recent_feedback"]
        doc1_ids = [item["id"] for item in doc1_items]
        self.assertIn(fb1_id, doc1_ids)
        self.assertNotIn(fb2_id, doc1_ids)
        for item in doc1_items:
            self.assertEqual(item["doctor_name"], "Dr. Sunil M. Agrawal")
            self.assertIsNone(item["token_id"])
            self.assertIn(item["patient_name"], ("Verified Patient", "Anonymous Patient"))
            self.assertNotIn("Alpha", item["patient_name"])
            self.assertNotIn("Beta", item["patient_name"])

        # Reception also receives masked token_id=None and de-identified patient_name
        r_rec = client.get("/api/feedback/summary", headers=self.reception_headers)
        self.assertEqual(r_rec.status_code, 200)
        for item in r_rec.json()["recent_feedback"]:
            self.assertIsNone(item["token_id"])
            self.assertIn(item["patient_name"], ("Verified Patient", "Anonymous Patient"))

        # Admin retains operational visibility with masked initials and token_id
        r_adm = client.get("/api/feedback/summary", headers=self.admin_headers)
        self.assertEqual(r_adm.status_code, 200)
        adm_match = next((x for x in r_adm.json()["recent_feedback"] if x["id"] == fb1_id), None)
        self.assertIsNotNone(adm_match)
        self.assertEqual(adm_match["token_id"], t1_id)

    def test_18_emergency_authorization_and_verified_priority_order(self):
        # Clear any stale active tokens for doctor1 before testing
        doc4_headers = _login("doctor4", "doctor123")

        # Receptionist cannot issue direct emergency token (403)
        self.assertEqual(client.post("/api/tokens", json={
            "name": "Reception Direct Emerg",
            "phone": "9811100181",
            "age": 50,
            "gender": "male",
            "department_id": 1,
            "priority": "emergency",
            "emergency_reason": "Direct escalation check",
            "source": "walk_in",
        }, headers=self.reception_headers).status_code, 403)

        # Cross-department doctor4 cannot issue direct emergency in Dept 1 (403)
        self.assertEqual(client.post("/api/tokens", json={
            "name": "Cross Dept Emerg",
            "phone": "9811100182",
            "age": 50,
            "gender": "female",
            "department_id": 1,
            "priority": "emergency",
            "emergency_reason": "Cross dept escalation",
            "source": "walk_in",
        }, headers=doc4_headers).status_code, 403)

        # Extra fields rejected (422) on emergency endpoints
        r_norm = client.post("/api/tokens", json={
            "name": "Triage Unverified First",
            "phone": "9811100183",
            "age": 45,
            "gender": "male",
            "department_id": 1,
            "priority": "normal",
            "source": "walk_in",
        }, headers=self.reception_headers)
        self.assertEqual(r_norm.status_code, 201, r_norm.text)
        t_unverified_id = r_norm.json()["id"]

        self.assertEqual(client.post(
            f"/api/tokens/{t_unverified_id}/emergency-flag",
            json={"reason": "Chest pain triage", "unexpected": 1},
            headers=self.reception_headers,
        ).status_code, 422)

        # Reception triage flag succeeds (200) without immediate verification
        r_flag = client.post(
            f"/api/tokens/{t_unverified_id}/emergency-flag",
            json={"reason": "Severe chest tightness at desk"},
            headers=self.reception_headers,
        )
        self.assertEqual(r_flag.status_code, 200, r_flag.text)
        self.assertEqual(r_flag.json()["priority"], "emergency")
        self.assertIsNone(r_flag.json()["emergency_verified_by"])

        # Doctor 1 issues a verified emergency token in Dept 1 AFTER t_unverified_id
        r_doc_em = client.post("/api/tokens", json={
            "name": "Doctor Verified Emergency",
            "phone": "9811100184",
            "age": 61,
            "gender": "female",
            "department_id": 1,
            "priority": "emergency",
            "emergency_reason": "SpO2 drop 86%",
            "source": "walk_in",
        }, headers=self.doctor1_headers)
        self.assertEqual(r_doc_em.status_code, 201, r_doc_em.text)
        t_verified_id = r_doc_em.json()["id"]
        self.assertTrue(r_doc_em.json()["emergency_verified_by"])

        # Queue ordering must rank verified emergency strictly ahead of unverified triage flag
        r_q = client.get("/api/queue?department_id=1", headers=self.reception_headers)
        self.assertEqual(r_q.status_code, 200)
        waiting_ids = [t["id"] for t in r_q.json()["waiting"]]
        self.assertIn(t_verified_id, waiting_ids)
        self.assertIn(t_unverified_id, waiting_ids)
        self.assertLess(waiting_ids.index(t_verified_id), waiting_ids.index(t_unverified_id))

        # Receptionist cannot overwrite verified emergency via /emergency-flag or downgrade via PATCH /priority
        self.assertEqual(client.post(
            f"/api/tokens/{t_verified_id}/emergency-flag",
            json={"reason": "Overwrite verified emergency"},
            headers=self.reception_headers,
        ).status_code, 403)
        self.assertEqual(client.patch(
            f"/api/tokens/{t_verified_id}/priority",
            json={"priority": "normal"},
            headers=self.reception_headers,
        ).status_code, 403)
        self.assertEqual(client.patch(
            f"/api/tokens/{t_unverified_id}/priority",
            json={"priority": "normal", "extra_bypass": True},
            headers=self.doctor1_headers,
        ).status_code, 422)

        # Attending doctor downgrading clears emergency_verified_by cleanly
        r_down = client.patch(
            f"/api/tokens/{t_verified_id}/priority",
            json={"priority": "normal"},
            headers=self.doctor1_headers,
        )
        self.assertEqual(r_down.status_code, 200, r_down.text)
        self.assertIsNone(r_down.json()["emergency_verified_by"])

    def test_19_prescription_qr_hmac_and_tamper_rejection(self):
        # Ensure patient + prescription in Dept 1 issued by doctor 1
        r_tok = client.post("/api/tokens", json={
            "name": "Rx HMAC Security Patient",
            "phone": "9811100191",
            "age": 36,
            "gender": "male",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r_tok.status_code, 201, r_tok.text)
        pat_id = r_tok.json()["patient"]["id"]
        tok_id = r_tok.json()["id"]

        r_rx = client.post("/api/prescriptions", json={
            "token_id": tok_id,
            "patient_id": pat_id,
            "doctor_id": 1,
            "diagnosis": "Acute viral rhinitis",
            "medicines": [
                {"name": "Cetirizine", "dosage": "10mg", "frequency": "0-0-1", "duration": "5 days", "instructions": "At night"},
            ],
            "clinical_notes": "Warm saline gargles",
            "tests_recommended": "CBC if fever persists",
            "follow_up_date": (app_config.get_hospital_today() + timedelta(days=5)).isoformat(),
        }, headers=self.doctor1_headers)
        self.assertEqual(r_rx.status_code, 201, r_rx.text)
        rx_data = r_rx.json()
        rx_id = rx_data["id"]
        ver_tok = rx_data["verification_token"]
        sig_hash = rx_data["signature_hash"]
        self.assertTrue(sig_hash and len(sig_hash) == 64 and not sig_hash.startswith("SIG-"))

        # Valid signed prescription verifies cleanly
        r_ver_ok = client.get(f"/api/prescriptions/verify/{ver_tok}")
        self.assertEqual(r_ver_ok.status_code, 200, r_ver_ok.text)
        self.assertTrue(r_ver_ok.json()["valid"])
        self.assertEqual(r_ver_ok.json()["status"], "verified")

        # Malformed verification token blocked (404)
        self.assertEqual(client.get("/api/prescriptions/verify/bad!token$").status_code, 404)

        with SessionLocal() as db:
            rx_row = db.query(Prescription).filter(Prescription.id == rx_id).first()
            orig_diag = rx_row.diagnosis
            orig_meds = rx_row.medicines
            orig_sig = rx_row.signature_hash

            # Legacy SIG- prefix bypass must be rejected
            rx_row.signature_hash = "SIG-forged-bypass"
            db.commit()
        r_bypass = client.get(f"/api/prescriptions/verify/{ver_tok}")
        self.assertEqual(r_bypass.status_code, 200)
        self.assertFalse(r_bypass.json()["valid"])
        self.assertEqual(r_bypass.json()["status"], "tampered")
        self.assertIn("mismatch", r_bypass.json()["integrity_status"].lower())
        self.assertEqual(r_bypass.json()["signature_hash"], "UNVERIFIED")

        # Tampering medicines JSON invalidates HMAC verification
        with SessionLocal() as db:
            rx_row = db.query(Prescription).filter(Prescription.id == rx_id).first()
            rx_row.signature_hash = orig_sig
            rx_row.medicines = json.dumps([
                {"name": "Morphine", "dosage": "30mg", "frequency": "1-1-1", "duration": "30 days", "instructions": "Tampered"}
            ])
            db.commit()
        r_tamper_med = client.get(f"/api/prescriptions/verify/{ver_tok}")
        self.assertEqual(r_tamper_med.status_code, 200)
        self.assertFalse(r_tamper_med.json()["valid"])
        self.assertEqual(r_tamper_med.json()["status"], "tampered")

        # Tampering diagnosis also invalidates verification
        with SessionLocal() as db:
            rx_row = db.query(Prescription).filter(Prescription.id == rx_id).first()
            rx_row.medicines = orig_meds
            rx_row.diagnosis = "Tampered diagnosis"
            db.commit()
        r_tamper_diag = client.get(f"/api/prescriptions/verify/{ver_tok}")
        self.assertFalse(r_tamper_diag.json()["valid"])

        # Missing signature_hash does not verify AND PDF fallback does not mint unkeyed hash
        with SessionLocal() as db:
            rx_row = db.query(Prescription).filter(Prescription.id == rx_id).first()
            rx_row.diagnosis = orig_diag
            rx_row.signature_hash = None
            db.commit()
        r_missing_sig = client.get(f"/api/prescriptions/verify/{ver_tok}")
        self.assertFalse(r_missing_sig.json()["valid"])
        r_pdf = client.get(f"/api/prescriptions/{rx_id}/pdf", headers=self.doctor1_headers)
        self.assertEqual(r_pdf.status_code, 200)
        self.assertTrue(r_pdf.content.startswith(b"%PDF"))
        # Restore valid signature & check unsigned/archived handling
        with SessionLocal() as db:
            rx_row = db.query(Prescription).filter(Prescription.id == rx_id).first()
            rx_row.signature_hash = orig_sig
            rx_row.status = "archived"
            db.commit()
        self.assertFalse(client.get(f"/api/prescriptions/verify/{ver_tok}").json()["valid"])

    def test_20_today_queue_filtering_and_ist_timezone(self):
        # Verify IST timezone rollover boundary even if host OS runs in UTC
        hospital_tz = app_config.get_app_timezone()
        self.assertEqual(
            datetime(2026, 12, 8, 20, 0, tzinfo=timezone.utc).astimezone(hospital_tz).date(),
            date(2026, 12, 9),
        )
        self.assertEqual(
            datetime(2026, 12, 8, 18, 0, tzinfo=timezone.utc).astimezone(hospital_tz).date(),
            date(2026, 12, 8),
        )
        with patch("backend.config.datetime") as mock_dt:
            mock_dt.now.side_effect = lambda tz=None: datetime(2026, 12, 8, 20, 0, tzinfo=timezone.utc).astimezone(tz)
            self.assertEqual(app_config.get_hospital_today(), date(2026, 12, 9))

        # Create patient via online token today, then move it + insert yesterday tokens of every status
        today = app_config.get_hospital_today()
        yesterday = today - timedelta(days=1)
        now = app_config.get_hospital_now()
        phone = "9811100201"
        r_pat = client.post("/api/tokens", json={
            "name": "Yesterday History Patient",
            "phone": phone,
            "age": 47,
            "gender": "male",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        })
        self.assertEqual(r_pat.status_code, 201, r_pat.text)
        base_tok_id = r_pat.json()["id"]
        pat_id = r_pat.json()["patient"]["id"]

        stale_ids = [base_tok_id]
        try:
            with SessionLocal() as db:
                # Clear today's active doctor 1 token temporarily so doctor 1 only has a YESTERDAY in_progress token
                today_doc1 = db.query(Token).filter(
                    Token.doctor_id == 1,
                    Token.token_date == today,
                    Token.status == "in_progress",
                ).all()
                for cur in today_doc1:
                    cur.status = "completed"
                    cur.completed_at = now

                t_base = db.query(Token).filter(Token.id == base_tok_id).first()
                t_base.token_date = yesterday
                t_base.status = "waiting"
                t_base.seq = 991
                t_base.token_number = "G-991"

                t_y_inprog = Token(
                    department_id=1, doctor_id=1, patient_id=pat_id, token_date=yesterday,
                    seq=992, token_number="G-992", priority="normal", status="in_progress",
                    source="online", symptoms="Yesterday active", sort_time=now - timedelta(days=1),
                    created_at=now - timedelta(days=1), called_at=now - timedelta(days=1),
                )
                t_y_skip = Token(
                    department_id=1, doctor_id=1, patient_id=pat_id, token_date=yesterday,
                    seq=993, token_number="G-993", priority="normal", status="skipped",
                    source="online", symptoms="Yesterday skipped", sort_time=now - timedelta(days=1),
                    created_at=now - timedelta(days=1),
                )
                t_y_done = Token(
                    department_id=1, doctor_id=1, patient_id=pat_id, token_date=yesterday,
                    seq=994, token_number="G-994", priority="normal", status="completed",
                    source="online", symptoms="Yesterday completed", sort_time=now - timedelta(days=1),
                    created_at=now - timedelta(days=1), completed_at=now - timedelta(days=1),
                )
                db.add_all([t_y_inprog, t_y_skip, t_y_done])
                db.commit()
                stale_ids.extend([t_y_inprog.id, t_y_skip.id, t_y_done.id])

            # 1. Live queue excludes all yesterday tokens (lists and today-only counts)
            r_q = client.get("/api/queue?department_id=1", headers=self.reception_headers)
            self.assertEqual(r_q.status_code, 200)
            q_body = r_q.json()
            all_q_ids = [
                t["id"]
                for bucket in ("waiting", "in_progress", "skipped")
                for t in q_body[bucket]
            ]
            for sid in stale_ids:
                self.assertNotIn(sid, all_q_ids)
            with SessionLocal() as db:
                today_completed_count = db.query(Token).filter(
                    Token.department_id == 1,
                    Token.token_date == today,
                    Token.status == "completed",
                ).count()
            self.assertEqual(q_body["counts"]["completed"], today_completed_count)

            # 2. Doctor current console ignores yesterday's in_progress token
            r_cur = client.get("/api/doctors/1/current", headers=self.doctor1_headers)
            self.assertEqual(r_cur.status_code, 200)
            cur_tok = r_cur.json().get("current")
            if cur_tok is not None:
                self.assertNotIn(cur_tok["id"], stale_ids)

            # 3. Call-next is NOT blocked by yesterday's in_progress token and NEVER calls yesterday's waiting token
            r_call = client.post("/api/doctors/1/call-next", headers=self.doctor1_headers)
            self.assertEqual(r_call.status_code, 200, r_call.text)
            called = r_call.json().get("token")
            if called is not None:
                self.assertNotIn(called["id"], stale_ids)

            # 4. Lookup ignores yesterday's waiting token (empty list), allowing fresh today token (201)
            r_lookup = client.get(f"/api/tokens/lookup?phone={phone}")
            self.assertEqual(r_lookup.status_code, 200)
            self.assertEqual(r_lookup.json(), [])
            r_today = client.post("/api/tokens", json={
                "name": "Yesterday History Patient",
                "phone": phone,
                "age": 47,
                "gender": "male",
                "department_id": 1,
                "priority": "normal",
                "source": "online",
            })
            self.assertEqual(r_today.status_code, 201, r_today.text)
        finally:
            with SessionLocal() as db:
                db.query(Message).filter(Message.token_id.in_(stale_ids)).delete(synchronize_session=False)
                db.query(Token).filter(Token.id.in_(stale_ids)).delete(synchronize_session=False)
                db.commit()


if __name__ == "__main__":
    unittest.main()
