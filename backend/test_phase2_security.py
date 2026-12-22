"""
HealPath Phase 2 Comprehensive Security Hardening Suite.
Validates JWT security, strict RBAC & department boundaries, cross-patient IDOR
protections (including QR cross-identifier signature binding), distributed/local
API rate limiting without permanent lockout, and legacy Express container isolation.
"""

import json
import os
import subprocess
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

import jwt
from fastapi import HTTPException
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import backend.config as app_config
from backend.auth import create_access_token, hash_password, sign_qr_value
from backend.db import SessionLocal
from backend.main import app
from backend.models import (
    Appointment,
    BillingInvoice,
    Department,
    Doctor,
    LabReport,
    Patient,
    PatientOTP,
    Prescription,
    Token,
    User,
)
from backend.rate_limit import HybridRateLimiter, get_client_ip, rate_limiter
from backend.services.otp_service import DevMockOTPProvider, get_dev_otp_for_testing

client = TestClient(app)


def _login(username: str, password: str) -> dict:
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, f"Login failed for {username}: {r.text}"
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _otp_login(phone: str, name: str | None = None) -> dict:
    with SessionLocal() as db:
        db.query(PatientOTP).filter(PatientOTP.phone == phone).delete()
        db.commit()
    with patch("backend.services.otp_service.get_otp_provider", return_value=DevMockOTPProvider()):
        r1 = client.post("/api/patient/auth/otp/request", json={"phone": phone})
        assert r1.status_code == 200, r1.text
        otp = get_dev_otp_for_testing(phone)
        assert otp, f"Expected dev OTP for {phone}"
        payload = {"phone": phone, "otp": otp}
        if name:
            payload["name"] = name
        r2 = client.post("/api/patient/auth/otp/verify", json=payload)
        assert r2.status_code == 200, r2.text
        return r2.json()


class TestPhase2SecurityHardening(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rate_limiter.clear()
        cls.admin_headers = _login("admin", "admin123")
        r_reset = client.post("/api/demo/reset", headers=cls.admin_headers)
        assert r_reset.status_code == 200, r_reset.text

        cls.reception_headers = _login("reception", "reception123")
        cls.doctor1_headers = _login("doctor1", "doctor123")
        cls.doctor2_headers = _login("doctor2", "doctor123")
        cls.doctor4_headers = _login("doctor4", "doctor123")  # Cardiology (Department 2)

        cls.pat_a_data = _otp_login("9822200011", name="Phase2 Patient Alpha")
        cls.pat_b_data = _otp_login("9822200022", name="Phase2 Patient Beta")
        cls.pat_a_headers = {"Authorization": f"Bearer {cls.pat_a_data['access_token']}"}
        cls.pat_b_headers = {"Authorization": f"Bearer {cls.pat_b_data['access_token']}"}

    def setUp(self):
        rate_limiter.clear()

    # ------------------------------------------------------------------
    # STEP 1: JWT Authentication & Token Security
    # ------------------------------------------------------------------

    def test_01_jwt_validation_algorithms_claims_and_secret_policy(self):
        now = datetime.now(timezone.utc)
        pat_id = self.pat_a_data["patient_id"]
        valid_claims = {
            "sub": f"patient:{pat_id}",
            "role": "patient",
            "token_type": "patient",
            "patient_id": pat_id,
            "iss": app_config.JWT_ISSUER,
            "aud": app_config.JWT_AUDIENCE,
            "iat": now,
            "exp": now + timedelta(minutes=15),
            "sv": 1,
            "jti": "phase2-valid-jti-001",
        }

        # Valid JWT succeeds cleanly
        valid_jwt = jwt.encode(valid_claims, app_config.JWT_SECRET, algorithm="HS256")
        self.assertEqual(client.get("/api/patient/profile", headers={"Authorization": f"Bearer {valid_jwt}"}).status_code, 200)

        # Malformed token formats rejected with 401
        for bad_hdr in ("Bearer invalid", "Bearer a.b", "Bearer ", "Basic dXNlcjpwYXNz"):
            self.assertEqual(client.get("/api/patient/profile", headers={"Authorization": bad_hdr}).status_code, 401)

        # Invalid signature rejected with 401
        bad_sig = jwt.encode(valid_claims, "completely-different-invalid-secret-key-32bytes", algorithm="HS256")
        self.assertEqual(client.get("/api/patient/profile", headers={"Authorization": f"Bearer {bad_sig}"}).status_code, 401)

        # Expired token rejected with 401
        exp_tok = jwt.encode({**valid_claims, "exp": now - timedelta(seconds=10)}, app_config.JWT_SECRET, algorithm="HS256")
        self.assertEqual(client.get("/api/patient/profile", headers={"Authorization": f"Bearer {exp_tok}"}).status_code, 401)

        # Unsigned 'none' algorithm and wrong HS384 algorithm rejected with 401
        import base64
        none_hdr = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).decode().rstrip("=")
        none_pay = base64.urlsafe_b64encode(json.dumps({
            **{k: v for k, v in valid_claims.items() if k not in ("iat", "exp")},
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=15)).timestamp()),
        }).encode()).decode().rstrip("=")
        self.assertEqual(
            client.get("/api/patient/profile", headers={"Authorization": f"Bearer {none_hdr}.{none_pay}."}).status_code,
            401,
        )
        hs384_tok = jwt.encode(valid_claims, app_config.JWT_SECRET + "extra_padding_for_hs384", algorithm="HS384")
        self.assertEqual(client.get("/api/patient/profile", headers={"Authorization": f"Bearer {hs384_tok}"}).status_code, 401)

        # Missing each required claim rejected with 401
        for required_claim in ("exp", "sub", "iss", "aud", "token_type"):
            stripped = {k: v for k, v in valid_claims.items() if k != required_claim}
            tok_missing = jwt.encode(stripped, app_config.JWT_SECRET, algorithm="HS256")
            self.assertEqual(
                client.get("/api/patient/profile", headers={"Authorization": f"Bearer {tok_missing}"}).status_code,
                401,
                f"Expected 401 when missing required claim '{required_claim}'",
            )

        # Non-integer session_version ('sv') and empty 'jti' must return clean 401, never 500
        for bad_sv in ("not-an-int", True):
            tok_bad_sv = jwt.encode({**valid_claims, "sv": bad_sv}, app_config.JWT_SECRET, algorithm="HS256")
            r_sv = client.get("/api/patient/profile", headers={"Authorization": f"Bearer {tok_bad_sv}"})
            self.assertEqual(r_sv.status_code, 401, r_sv.text)

        tok_empty_jti = jwt.encode({**valid_claims, "jti": ""}, app_config.JWT_SECRET, algorithm="HS256")
        self.assertEqual(
            client.get("/api/patient/profile", headers={"Authorization": f"Bearer {tok_empty_jti}"}).status_code,
            401,
        )

        # Production startup rejects duplicate secrets across JWT, OTP, and QR
        dup_env = os.environ.copy()
        dup_env["ENV"] = "production"
        same_secret = "DuplicateProdSecretValueOver32Chars!!"
        dup_env["JWT_SECRET"] = same_secret
        dup_env["OTP_HASH_SECRET"] = same_secret
        dup_env["QR_SECRET"] = same_secret
        proc = subprocess.run(
            [sys.executable, "-c", "from backend import config; config.assert_production_secrets()"],
            env=dup_env,
            capture_output=True,
            text=True,
            timeout=15,
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("distinct", proc.stderr.lower())
        self.assertNotIn(same_secret, proc.stderr)

    # ------------------------------------------------------------------
    # STEP 2: RBAC, Department Isolation & Privilege Boundaries
    # ------------------------------------------------------------------

    def test_02_rbac_queue_reassignment_audit_messages_ai_and_roles(self):
        # Create a waiting token in Dept 1 assigned temporarily to doctor1
        r_tok = client.post(
            "/api/tokens",
            json={
                "name": "RBAC Dept1 Patient",
                "phone": "9822200031",
                "age": 40,
                "gender": "male",
                "department_id": 1,
                "priority": "normal",
                "source": "online",
            },
        )
        self.assertEqual(r_tok.status_code, 201, r_tok.text)
        tok1_id = r_tok.json()["id"]
        tok1_num = r_tok.json()["token_number"]

        with SessionLocal() as db:
            tok_row = db.query(Token).filter(Token.id == tok1_id).first()
            tok_row.doctor_id = 1
            db.commit()

        # 1. Queue reassignment RBAC & doctor isolation
        self.assertEqual(
            client.post("/api/doctors/1/reassign-queue?target_doctor_id=2").status_code,
            401,
        )
        self.assertEqual(
            client.post("/api/doctors/1/reassign-queue?target_doctor_id=2", headers=self.pat_a_headers).status_code,
            403,
        )
        # Doctor 2 (same dept) & Doctor 4 (cross dept) cannot hijack Doctor 1's queue
        self.assertEqual(
            client.post("/api/doctors/1/reassign-queue?target_doctor_id=2", headers=self.doctor2_headers).status_code,
            403,
        )
        self.assertEqual(
            client.post("/api/doctors/1/reassign-queue?target_doctor_id=2", headers=self.doctor4_headers).status_code,
            403,
        )

        # Unlinked doctor cannot reassign any queue
        unlinked_tok = create_access_token({"sub": "unlinked_p2_doc", "role": "doctor", "token_type": "staff"})
        with SessionLocal() as db:
            db.add(User(
                username="unlinked_p2_doc",
                password_hash=hash_password("UnlinkedP2!2026"),
                role="doctor",
                name="Unlinked P2 Doc",
                doctor_id=None,
                is_active=True,
            ))
            db.commit()
        try:
            self.assertEqual(
                client.post(
                    "/api/doctors/1/reassign-queue?target_doctor_id=2",
                    headers={"Authorization": f"Bearer {unlinked_tok}"},
                ).status_code,
                403,
            )
        finally:
            with SessionLocal() as db:
                db.query(User).filter(User.username == "unlinked_p2_doc").delete()
                db.commit()

        # Cross-department reassignment target blocked (400) for owning doctor & reception
        self.assertEqual(
            client.post("/api/doctors/1/reassign-queue?target_doctor_id=4", headers=self.doctor1_headers).status_code,
            400,
        )
        # Doctor 1 reassigns OWN waiting token to Doctor 2 cleanly (200)
        r_own_re = client.post("/api/doctors/1/reassign-queue?target_doctor_id=2", headers=self.doctor1_headers)
        self.assertEqual(r_own_re.status_code, 200, r_own_re.text)
        self.assertGreaterEqual(r_own_re.json()["reassigned_count"], 1)

        # Doctor 1 can no longer send staff messages directly to a token now assigned to Doctor 2 (403)
        self.assertEqual(
            client.post(
                "/api/messages",
                json={"token_id": tok1_id, "text": "Doctor 1 after reassign"},
                headers=self.doctor1_headers,
            ).status_code,
            403,
        )
        # Assigned Doctor 2 & Reception can message it (200)
        self.assertEqual(
            client.post(
                "/api/messages",
                json={"token_id": tok1_id, "text": "Doctor 2 note"},
                headers=self.doctor2_headers,
            ).status_code,
            200,
        )
        self.assertEqual(
            client.post(
                "/api/messages",
                json={"token_id": tok1_id, "text": "Reception desk reminder"},
                headers=self.reception_headers,
            ).status_code,
            200,
        )
        # Reception can reassign back within Dept 1 cleanly
        self.assertEqual(
            client.post("/api/doctors/2/reassign-queue?target_doctor_id=1", headers=self.reception_headers).status_code,
            200,
        )

        # 2. Emergency audit log department scoping & 404 check
        self.assertEqual(client.get(f"/api/tokens/{tok1_id}/emergency-audit").status_code, 401)
        self.assertEqual(client.get(f"/api/tokens/{tok1_id}/emergency-audit", headers=self.pat_a_headers).status_code, 403)
        self.assertEqual(client.get(f"/api/tokens/{tok1_id}/emergency-audit", headers=self.doctor4_headers).status_code, 403)
        self.assertEqual(client.get("/api/tokens/999999/emergency-audit", headers=self.admin_headers).status_code, 404)
        self.assertEqual(client.get(f"/api/tokens/{tok1_id}/emergency-audit", headers=self.doctor1_headers).status_code, 200)
        self.assertEqual(client.get(f"/api/tokens/{tok1_id}/emergency-audit", headers=self.reception_headers).status_code, 200)

        # 3. Prescription-by-token probing & AI chat doctor isolation
        self.assertEqual(client.get(f"/api/prescriptions/token/{tok1_id}", headers=self.doctor4_headers).status_code, 403)
        self.assertEqual(client.get(f"/api/prescriptions/token/{tok1_id}", headers=self.reception_headers).status_code, 403)

        r_chat_cross = client.post(
            "/api/chat",
            json={"message": f"What is wait time for token {tok1_num}?", "token_id": tok1_id, "language": "en"},
            headers=self.doctor4_headers,
        )
        self.assertEqual(r_chat_cross.status_code, 200)
        self.assertNotIn(tok1_num, r_chat_cross.json()["reply"])

        # 4. Critical Admin/Finance/Lab RBAC boundaries
        for path in ("/api/finance/summary", "/api/finance/expenses", "/api/finance/export-csv", "/api/admin/users"):
            self.assertEqual(client.get(path, headers=self.pat_a_headers).status_code, 403)
            self.assertEqual(client.get(path, headers=self.reception_headers).status_code, 403)
            self.assertEqual(client.get(path, headers=self.doctor1_headers).status_code, 403)
            self.assertEqual(client.get(path, headers=self.admin_headers).status_code, 200)

        self.assertEqual(client.get("/api/lab-reports/flagged", headers=self.reception_headers).status_code, 403)
        self.assertEqual(client.get("/api/lab-reports/flagged", headers=self.doctor1_headers).status_code, 200)

    # ------------------------------------------------------------------
    # STEP 3: IDOR & Cross-Patient Resource Ownership
    # ------------------------------------------------------------------

    def test_03_idor_qr_cross_identifier_sig_confusion_and_patient_isolation(self):
        # Create owned entities for Victim Patient Beta (9822200022)
        with SessionLocal() as db:
            pat_b = db.query(Patient).filter(Patient.id == self.pat_b_data["patient_id"]).first()
            if not pat_b.uhid:
                pat_b.uhid = f"SH-445001-{pat_b.id:04d}"
                db.commit()
                db.refresh(pat_b)
            victim_uhid = pat_b.uhid

        # Victim books a token, appointment, Rx, lab report, invoice
        r_tok_b = client.post("/api/tokens", json={
            "name": "Phase2 Victim Beta",
            "phone": "9822200022",
            "age": 31,
            "gender": "female",
            "department_id": 1,
            "priority": "normal",
            "source": "online",
        }, headers=self.pat_b_headers)
        self.assertEqual(r_tok_b.status_code, 201, r_tok_b.text)
        tok_b_id = r_tok_b.json()["id"]

        tomorrow = (app_config.get_hospital_today() + timedelta(days=2)).strftime("%Y-%m-%d")
        slots = [s for s in client.get(f"/api/appointments/slots?doctor_id=1&date_str={tomorrow}").json() if s["is_available"]]
        self.assertTrue(len(slots) > 0)
        r_appt_b = client.post("/api/appointments/book", json={
            "name": "Phase2 Victim Beta",
            "phone": "9822200022",
            "age": 31,
            "gender": "female",
            "department_id": 1,
            "doctor_id": 1,
            "slot_time": slots[0]["slot_datetime"],
            "source": "online",
        }, headers=self.pat_b_headers)
        self.assertEqual(r_appt_b.status_code, 201, r_appt_b.text)
        appt_b_id = r_appt_b.json()["id"]

        r_rx_b = client.post("/api/prescriptions", json={
            "token_id": tok_b_id,
            "patient_id": self.pat_b_data["patient_id"],
            "doctor_id": 1,
            "diagnosis": "Beta private allergy",
            "medicines": [{"name": "Bilastine", "dosage": "20mg", "frequency": "0-0-1", "duration": "7 days"}],
        }, headers=self.doctor1_headers)
        self.assertEqual(r_rx_b.status_code, 201, r_rx_b.text)
        rx_b_id = r_rx_b.json()["id"]

        r_rep_b = client.post(
            "/api/lab-reports/analyze",
            data={"report_text": "Hemoglobin: 9.2 g/dL\nWBC Count: 11200 /uL", "report_title": "Victim CBC"},
            headers=self.pat_b_headers,
        )
        self.assertEqual(r_rep_b.status_code, 201, r_rep_b.text)
        rep_b_id = r_rep_b.json()["id"]

        r_inv_b = client.post("/api/finance/invoices", json={
            "patient_id": self.pat_b_data["patient_id"],
            "token_id": tok_b_id,
            "department_id": 1,
            "category": "opd_consultation",
            "items": [{"description": "OPD Consult", "qty": 1, "unit_price": 400.0}],
            "paid_now": 0.0,
        }, headers=self.admin_headers)
        self.assertEqual(r_inv_b.status_code, 201, r_inv_b.text)
        inv_b_id = r_inv_b.json()["id"]

        # CRITICAL IDOR REGRESSION: Cross-identifier QR signature confusion must NOT check in Victim Beta!
        # Attacker holds valid signature for unrelated non-existent token "ZZ-999" and injects Victim's UHID
        forged_compound_sig = sign_qr_value("ZZ-999")
        r_confuse_anon = client.post(
            "/api/checkin/verify",
            json={"code": f"#/checkin?token=ZZ-999&uhid={victim_uhid}&sig={forged_compound_sig}"},
        )
        self.assertEqual(r_confuse_anon.status_code, 401, r_confuse_anon.text)

        r_confuse_pat_a = client.post(
            "/api/checkin/verify",
            json={"code": f"#/checkin?token=ZZ-999&uhid={victim_uhid}&sig={forged_compound_sig}"},
            headers=self.pat_a_headers,
        )
        self.assertEqual(r_confuse_pat_a.status_code, 403, r_confuse_pat_a.text)

        # Genuine signed UHID check-in for Victim Beta works cleanly
        valid_uhid_sig = sign_qr_value(victim_uhid)
        r_valid_qr = client.post(
            "/api/checkin/verify",
            json={"code": f"#/checkin?uhid={victim_uhid}&sig={valid_uhid_sig}"},
        )
        self.assertEqual(r_valid_qr.status_code, 200, r_valid_qr.text)

        # Cross-patient horizontal IDOR checks from Patient Alpha against Victim Beta
        idor_gets = [
            "/api/patient/profile?phone=9822200022",
            "/api/patient/wallet?phone=9822200022",
            f"/api/tokens/{tok_b_id}",
            f"/api/tokens/{tok_b_id}/messages",
            f"/api/appointments/{appt_b_id}",
            f"/api/prescriptions/{rx_b_id}",
            f"/api/prescriptions/{rx_b_id}/pdf",
            f"/api/prescriptions/token/{tok_b_id}",
            f"/api/lab-reports/{rep_b_id}",
            f"/api/finance/invoices/{inv_b_id}",
        ]
        for path in idor_gets:
            self.assertEqual(client.get(path, headers=self.pat_a_headers).status_code, 403, f"IDOR leak on GET {path}")

        self.assertEqual(client.delete(f"/api/lab-reports/{rep_b_id}", headers=self.pat_a_headers).status_code, 403)
        self.assertEqual(
            client.post(f"/api/tokens/{tok_b_id}/reschedule", json={"delay_minutes": 15}, headers=self.pat_a_headers).status_code,
            403,
        )
        self.assertEqual(
            client.post(f"/api/appointments/{appt_b_id}/cancel", json={"reason": "IDOR cancel"}, headers=self.pat_a_headers).status_code,
            403,
        )
        self.assertEqual(
            client.post("/api/notifications/opt-out", json={"phone": "9822200022"}, headers=self.pat_a_headers).status_code,
            403,
        )

    # ------------------------------------------------------------------
    # STEP 4: API Rate Limiting, XFF Spoofing, Window Recovery & Lockout Safety
    # ------------------------------------------------------------------

    def test_04_rate_limiting_limits_recovery_concurrency_xff_and_no_permanent_lockout(self):
        limiter = HybridRateLimiter()
        st = limiter.status()
        self.assertEqual(st["backend"], "memory_process_local")
        self.assertFalse(st["distributed"])

        # Below limit allowed; exceeding returns 429 with bounded Retry-After
        limiter.check("unit:ip_a", max_requests=2, window_seconds=5)
        limiter.check("unit:ip_a", max_requests=2, window_seconds=5)
        with self.assertRaises(HTTPException) as exc_429:
            limiter.check("unit:ip_a", max_requests=2, window_seconds=5)
        self.assertEqual(exc_429.exception.status_code, 429)
        retry_hdr = int(exc_429.exception.headers["Retry-After"])
        self.assertTrue(1 <= retry_hdr <= 5)

        # Distinct client IP identity unaffected
        limiter.check("unit:ip_b", max_requests=2, window_seconds=5)

        # Window recovery via monotonic advance
        with patch("backend.rate_limit.time.monotonic", return_value=1000.0):
            limiter.check("win:ip_c", max_requests=1, window_seconds=10)
            with self.assertRaises(HTTPException):
                limiter.check("win:ip_c", max_requests=1, window_seconds=10)
        with patch("backend.rate_limit.time.monotonic", return_value=1011.0):
            limiter.check("win:ip_c", max_requests=1, window_seconds=10)

        # Concurrency check: 8 parallel calls against limit=3 -> max 3 allowed, >=5 rejected 429
        def _burst(_i):
            try:
                limiter.check("concurrent:scope", max_requests=3, window_seconds=30)
                return 200
            except HTTPException as he:
                return he.status_code

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(_burst, range(8)))
        self.assertEqual(results.count(200), 3)
        self.assertEqual(results.count(429), 5)

        # Untrusted peer spoofing X-Forwarded-For / CF-Connecting-IP ignored
        untrusted = SimpleNamespace(
            client=SimpleNamespace(host="198.51.100.77"),
            headers={"x-forwarded-for": "8.8.8.8", "cf-connecting-ip": "9.9.9.9"},
        )
        self.assertEqual(get_client_ip(untrusted), "198.51.100.77")

        # Trusted proxy multi-hop picks rightmost non-proxy client hop (blocks leftmost XFF spoof)
        trusted_chain = SimpleNamespace(
            client=SimpleNamespace(host="127.0.0.1"),
            headers={"x-forwarded-for": "1.1.1.1, 203.0.113.88, 10.0.0.5"},
        )
        self.assertEqual(get_client_ip(trusted_chain), "203.0.113.88")

        # Compound login brute-force throttling returns 429 without permanently locking out DB user
        login_statuses = []
        for _ in range(16):
            r = client.post("/api/auth/login", json={"username": "reception", "password": "wrong_password"})
            login_statuses.append(r.status_code)
        self.assertIn(429, login_statuses)
        rate_limiter.clear()
        self.assertEqual(
            client.post("/api/auth/login", json={"username": "reception", "password": "reception123"}).status_code,
            200,
        )

        # Verify newly throttled Phase 2 public/sensitive endpoints enforce 429
        fb_codes = [client.get("/api/feedback/summary").status_code for _ in range(62)]
        self.assertIn(429, fb_codes)
        rate_limiter.clear()
        pred_codes = [client.get("/api/queue/doctor-predictions/1").status_code for _ in range(62)]
        self.assertIn(429, pred_codes)

    # ------------------------------------------------------------------
    # STEP 5 & 6: Legacy Express Container Isolation & Config Hygiene
    # ------------------------------------------------------------------

    def test_05_legacy_express_isolation_and_deployment_targets(self):
        root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        with open(os.path.join(root_dir, ".dockerignore"), "r", encoding="utf-8") as fh:
            dockerignore = fh.read()
        for entry in ("server.js", "routes/", "services/", "socket/", "database/", "public/", "package.json", "package-lock.json", ".env", "*.db"):
            self.assertIn(entry, dockerignore)

        with open(os.path.join(root_dir, "render.yaml"), "r", encoding="utf-8") as fh:
            render_yaml = fh.read()
        self.assertIn("uvicorn backend.main:app", render_yaml)
        self.assertNotIn("server.js", render_yaml)

        with open(os.path.join(root_dir, "Dockerfile"), "r", encoding="utf-8") as fh:
            dockerfile = fh.read()
        self.assertIn("uvicorn backend.main:app", dockerfile)
        self.assertNotIn("server.js", dockerfile)

        # Verify S9 quarantined legacy Express folders and Vercel config out of repo root
        for legacy_root in ("routes", "services", "socket", "public", "utils", "test_stage3_4.js", "official_consultants.json", "vercel.json"):
            self.assertFalse(
                os.path.exists(os.path.join(root_dir, legacy_root)),
                f"Legacy/conflicting entry should be quarantined out of root: {legacy_root}",
            )
        self.assertFalse(os.path.exists(os.path.join(root_dir, "api", "index.py")))

        quarantined_vercel = os.path.join(root_dir, "legacy", "vercel-quarantined", "vercel.json")
        self.assertTrue(os.path.exists(quarantined_vercel))
        with open(quarantined_vercel, "r", encoding="utf-8") as fh:
            vercel_json = fh.read()
        self.assertIn("/api/index.py", vercel_json)
        self.assertNotIn("server.js", vercel_json)


if __name__ == "__main__":
    unittest.main()
