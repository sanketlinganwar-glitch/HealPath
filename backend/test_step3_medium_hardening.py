"""Step 3 regression tests for MEDIUM hardening, headers, stale-queue filtering, and manifest parity.

Run via backend/run_all_tests.py (which sets DATABASE_URL to an isolated temp SQLite DB).
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from backend.auth import create_access_token, hash_password
from backend.config import get_hospital_now, get_hospital_today
from backend.db import Base, build_engine, get_db, migrate_db
from backend.main import app
from backend.models import Department, Doctor, Patient, PatientOTP, Token, User
from backend.services.otp_service import OTPError, _hash_otp, verify_patient_otp


class Step3MediumHardeningTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.db_path = os.path.join(cls._tmpdir.name, "step3_test.db")
        cls.engine = build_engine(f"sqlite:///{cls.db_path}")
        cls.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)
        Base.metadata.create_all(bind=cls.engine)
        migrate_db(cls.engine)

        def _override_get_db():
            db = cls.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        cls._prev_override = app.dependency_overrides.get(get_db)
        app.dependency_overrides[get_db] = _override_get_db
        cls.client = TestClient(app)

        db = cls.SessionLocal()
        try:
            dept = Department(name="Cardiology Step3", code="S3", default_consult_min=10)
            db.add(dept)
            db.flush()
            doc = Doctor(
                name="Dr. Step Three",
                department_id=dept.id,
                room="Cabin 301",
                status="available",
                duty_status="available",
                specialization="Cardiology",
            )
            db.add(doc)
            db.flush()
            admin = User(
                username="admin_step3",
                password_hash=hash_password("StrongAdminPass123!"),
                role="admin",
                name="Admin Step3",
                is_active=True,
                session_version=1,
            )
            db.add(admin)
            pat = Patient(name="Step3 Patient", phone="9111111111", age=32, gender="female", created_at=get_hospital_now())
            db.add(pat)
            db.flush()

            yesterday = get_hospital_today() - timedelta(days=1)
            old_waiting = Token(
                department_id=dept.id,
                patient_id=pat.id,
                token_date=yesterday,
                seq=1,
                token_number="S3-001",
                priority="normal",
                status="waiting",
                source="online",
                sort_time=get_hospital_now() - timedelta(days=1),
                created_at=get_hospital_now() - timedelta(days=1),
                secure_hash="1" * 32,
            )
            old_in_progress = Token(
                department_id=dept.id,
                doctor_id=doc.id,
                patient_id=pat.id,
                token_date=yesterday,
                seq=2,
                token_number="S3-002",
                priority="normal",
                status="in_progress",
                source="online",
                sort_time=get_hospital_now() - timedelta(days=1),
                created_at=get_hospital_now() - timedelta(days=1),
                secure_hash="2" * 32,
            )
            old_skipped = Token(
                department_id=dept.id,
                patient_id=pat.id,
                token_date=yesterday,
                seq=3,
                token_number="S3-003",
                priority="normal",
                status="skipped",
                source="online",
                sort_time=get_hospital_now() - timedelta(days=1),
                created_at=get_hospital_now() - timedelta(days=1),
                secure_hash="3" * 32,
            )
            today_tok = Token(
                department_id=dept.id,
                patient_id=pat.id,
                token_date=get_hospital_today(),
                seq=1,
                token_number="S3-001T",
                priority="normal",
                status="waiting",
                source="online",
                sort_time=get_hospital_now(),
                created_at=get_hospital_now(),
                secure_hash="4" * 32,
            )
            db.add_all([old_waiting, old_in_progress, old_skipped, today_tok])
            db.commit()

            cls.dept_id = dept.id
            cls.doc_id = doc.id
            cls.pat_id = pat.id
            cls.old_skipped_id = old_skipped.id
            cls.today_tok_id = today_tok.id
            cls.admin_headers = {
                "Authorization": f"Bearer {create_access_token({'sub': admin.username, 'role': 'admin', 'token_type': 'staff', 'user_id': admin.id, 'sv': 1})}"
            }
            cls.pat_headers = {
                "Authorization": f"Bearer {create_access_token({'sub': f'patient:{pat.id}', 'role': 'patient', 'token_type': 'patient', 'patient_id': pat.id, 'sv': 1})}"
            }
        finally:
            db.close()

    @classmethod
    def tearDownClass(cls):
        if cls._prev_override is not None:
            app.dependency_overrides[get_db] = cls._prev_override
        else:
            app.dependency_overrides.pop(get_db, None)
        cls.engine.dispose()
        cls._tmpdir.cleanup()

    def test_01_middleware_rejects_malformed_content_length_and_sets_headers(self):
        for bad_len in ("-1", "1_000", "+5", "abc"):
            res = self.client.post("/api/checkin/verify", content=b"{}", headers={"Content-Length": bad_len})
            self.assertEqual(res.status_code, 400, f"Expected 400 for Content-Length={bad_len}")
            self.assertEqual(res.headers.get("x-content-type-options"), "nosniff")
            self.assertEqual(res.headers.get("x-frame-options"), "DENY")

    def test_02_chunked_mid_stream_disconnect_aborts_with_499(self):
        sent = {"status": None}
        messages = iter(
            [
                {"type": "http.request", "body": b'{"code":', "more_body": True},
                {"type": "http.disconnect"},
            ]
        )

        async def _receive():
            return next(messages, {"type": "http.disconnect"})

        async def _send(msg):
            if msg["type"] == "http.response.start":
                sent["status"] = msg["status"]

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": "/api/checkin/verify",
            "raw_path": b"/api/checkin/verify",
            "query_string": b"",
            "headers": [(b"host", b"testserver"), (b"content-type", b"application/json")],
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }
        asyncio.run(app(scope, _receive, _send))
        self.assertEqual(sent["status"], 499)

    def test_03_no_store_headers_on_doctors_current_ot_stats_and_hardware(self):
        for path in (
            f"/api/doctors/{self.doc_id}/current",
            "/api/ot-schedule",
            "/api/stats",
            "/api/hardware/devices",
        ):
            res = self.client.get(path, headers=self.admin_headers)
            self.assertEqual(res.status_code, 200, f"Unexpected status on {path}")
            self.assertIn("no-store", res.headers.get("cache-control", "").lower(), f"Missing no-store on {path}")

    def test_04_today_only_filters_across_detail_wallet_requeue_and_checkin(self):
        # format_token_detail must exclude yesterday's waiting/in_progress tokens
        r_det = self.client.get(f"/api/tokens/{self.today_tok_id}", headers=self.admin_headers)
        self.assertEqual(r_det.status_code, 200)
        det = r_det.json()
        self.assertIsNone(det["now_serving"])
        self.assertEqual(det["department_waiting_count"], 1)

        # Patient wallet active_token must return today's token, never yesterday's
        r_wal = self.client.get("/api/patient/wallet", headers=self.pat_headers)
        self.assertEqual(r_wal.status_code, 200)
        self.assertEqual(r_wal.json()["active_token"]["id"], self.today_tok_id)

        # Requeueing yesterday's skipped token must return 409 Conflict
        r_req = self.client.post(f"/api/tokens/{self.old_skipped_id}/requeue", headers=self.admin_headers)
        self.assertEqual(r_req.status_code, 409)

        # Restoring yesterday's skipped token via QR check-in must return 409 Conflict
        r_chk = self.client.post(
            "/api/checkin/verify",
            headers=self.admin_headers,
            json={"secure_hash": "3" * 32},
        )
        self.assertEqual(r_chk.status_code, 409)

    def test_05_qr_checkin_request_forbids_extra_fields(self):
        res = self.client.post(
            "/api/checkin/verify",
            headers=self.admin_headers,
            json={"code": "S3-001T", "unexpected_extra_field": "injected"},
        )
        self.assertEqual(res.status_code, 422)

    def test_06_webhook_rejects_nan_and_inf_timestamp(self):
        secret = "test_step3_wa_secret"
        raw_body = json.dumps({"entry": []}).encode("utf-8")
        sig = "sha256=" + hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        with patch.dict(os.environ, {"WHATSAPP_APP_SECRET": secret}):
            for bad_ts in ("NaN", "inf", "-inf"):
                res = self.client.post(
                    "/api/webhook/whatsapp",
                    content=raw_body,
                    headers={
                        "Content-Type": "application/json",
                        "X-Hub-Signature-256": sig,
                        "X-Webhook-Timestamp": bad_ts,
                    },
                )
                self.assertEqual(res.status_code, 401, f"Expected 401 for timestamp={bad_ts}")

    def test_07_otp_verify_blocks_exhausted_attempts_even_if_unused(self):
        db = self.SessionLocal()
        try:
            now = get_hospital_now()
            otp_row = PatientOTP(
                phone="9111111119",
                otp_hash=_hash_otp("9111111119", "123456"),
                expires_at=now + timedelta(minutes=5),
                attempts=5,
                max_attempts=5,
                is_used=False,
                created_at=now,
            )
            db.add(otp_row)
            db.commit()
            with self.assertRaises(OTPError) as ctx:
                verify_patient_otp(db, "9111111119", "123456")
            self.assertEqual(ctx.exception.status_code, 429)
        finally:
            db.close()

    def test_08_all_three_requirements_files_are_synchronized_and_bounded(self):
        repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        contents = []
        for rel in ("requirements.txt", "api/requirements.txt", "backend/requirements.txt"):
            with open(os.path.join(repo_root, rel), "r", encoding="utf-8") as fh:
                contents.append(fh.read().strip())
        self.assertEqual(contents[0], contents[1])
        self.assertEqual(contents[1], contents[2])
        self.assertIn("alembic>=1.14.0,<2.0.0", contents[0])
        self.assertIn("google-genai>=1.0.0,<3.0.0", contents[0])
        for line in contents[0].splitlines():
            self.assertIn("<", line, f"Missing upper bound on requirement line: {line}")


if __name__ == "__main__":
    unittest.main()
