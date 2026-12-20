"""Step 2 regression tests for CRITICAL and HIGH security & reliability fixes.

Strictly uses isolated in-memory / TemporaryDirectory databases so running
this module standalone never modifies backend/queuecare.db.
"""

from __future__ import annotations

import hashlib
import os
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from unittest.mock import patch

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

from backend.auth import sign_qr_value, create_access_token
from backend.config import get_hospital_now, get_hospital_today
from backend.db import Base, build_engine, get_db, migrate_db
from backend.main import app
from backend.models import Appointment, Department, Doctor, Message, NotificationLog, Patient, Token, User
from backend.routers.appointments import _parse_slot_naive
from backend.services.hardware_gateway import HardwareGatewayService
from backend.services.notification import notification_service
from backend.services.prescription_pdf import generate_prescription_pdf
from backend.services.queue import trigger_near_turn_notifications


class Step2CriticalFixesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.db_path = os.path.join(cls._tmpdir.name, "step2_test.db")
        cls.engine = build_engine(f"sqlite:///{cls.db_path}")
        from sqlalchemy.orm import sessionmaker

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
            dept = Department(name="General Medicine", code="G", default_consult_min=8)
            db.add(dept)
            db.flush()
            doc = Doctor(
                name="Dr. Step Two",
                department_id=dept.id,
                room="Cabin 101",
                status="available",
                duty_status="in_opd",
                specialization="Medicine",
                shift_start="09:00",
                shift_end="17:00",
                break_start="13:00",
                break_end="14:00",
            )
            db.add(doc)
            db.flush()
            from backend.auth import hash_password

            doc_user = User(
                username="doc_step2",
                password_hash=hash_password("StrongTestPass123!"),
                role="doctor",
                name="Dr. Step Two",
                doctor_id=doc.id,
                is_active=True,
                session_version=1,
            )
            db.add(doc_user)
            db.flush()

            pat_a = Patient(name="Patient Alpha", phone="9000000001", age=28, gender="male", created_at=get_hospital_now())
            pat_b = Patient(name="Secret Victim", phone="9000000002", age=44, gender="female", created_at=get_hospital_now())
            db.add_all([pat_a, pat_b])
            db.flush()

            today = get_hospital_today()
            now = get_hospital_now()
            tok_a = Token(
                department_id=dept.id,
                patient_id=pat_a.id,
                token_date=today,
                seq=1,
                token_number="G-001",
                priority="normal",
                status="waiting",
                source="online",
                sort_time=now,
                created_at=now,
                secure_hash="a" * 32,
            )
            tok_b = Token(
                department_id=dept.id,
                patient_id=pat_b.id,
                token_date=today,
                seq=2,
                token_number="G-002",
                priority="normal",
                status="skipped",
                source="online",
                sort_time=now + timedelta(seconds=1),
                created_at=now + timedelta(seconds=1),
                secure_hash="b" * 32,
            )
            db.add_all([tok_a, tok_b])
            db.flush()

            appt_b = Appointment(
                patient_id=pat_b.id,
                department_id=dept.id,
                doctor_id=doc.id,
                slot_time=now + timedelta(hours=4),
                status="booked",
                appointment_code="APT-G-VICTIM01",
                source="online",
                payment_status="free",
                created_at=now,
            )
            db.add(appt_b)
            db.commit()

            cls.dept_id = dept.id
            cls.doc_id = doc.id
            cls.pat_a_id = pat_a.id
            cls.pat_b_id = pat_b.id
            cls.tok_a_id = tok_a.id
            cls.tok_b_id = tok_b.id
            cls.appt_b_id = appt_b.id
            cls.doc_headers = {
                "Authorization": f"Bearer {create_access_token({'sub': doc_user.username, 'role': 'doctor', 'token_type': 'staff', 'user_id': doc_user.id, 'doctor_id': doc.id, 'sv': 1})}"
            }
            cls.pat_a_headers = {
                "Authorization": f"Bearer {create_access_token({'sub': f'patient:{pat_a.id}', 'role': 'patient', 'token_type': 'patient', 'patient_id': pat_a.id, 'sv': 1})}"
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

    def test_01_qr_checkin_blocks_cross_parameter_sig_confusion(self):
        sig_a = sign_qr_value("G-001")

        # Unauthenticated attacker pairs own signed G-001 with victim's token_id
        r_tok = self.client.post(
            "/api/checkin/verify",
            json={"code": f"#/patient/track/{self.tok_b_id}?token=G-001&sig={sig_a}"},
        )
        self.assertEqual(r_tok.status_code, 200)
        body_tok = r_tok.json()
        self.assertEqual(body_tok["token"]["id"], self.tok_a_id)
        self.assertNotEqual(body_tok["token"].get("secure_hash"), "b" * 32)

        db = self.SessionLocal()
        try:
            victim_tok = db.query(Token).filter(Token.id == self.tok_b_id).first()
            self.assertEqual(victim_tok.status, "skipped")
        finally:
            db.close()

        # Unauthenticated attacker pairs own signed G-001 with victim's appointment_id
        r_appt = self.client.post(
            "/api/checkin/verify",
            json={"code": f"#/checkin?appointment_id={self.appt_b_id}&token=G-001&sig={sig_a}"},
        )
        self.assertEqual(r_appt.status_code, 200)
        self.assertEqual(r_appt.json()["kind"], "token")
        db = self.SessionLocal()
        try:
            victim_appt = db.query(Appointment).filter(Appointment.id == self.appt_b_id).first()
            self.assertEqual(victim_appt.status, "booked")
        finally:
            db.close()

        # Authenticated Patient A still cannot cross-check-in Patient B via token_id + own sig
        r_auth_cross = self.client.post(
            "/api/checkin/verify",
            headers=self.pat_a_headers,
            json={"code": f"#/patient/track/{self.tok_b_id}?token=G-001&sig={sig_a}"},
        )
        self.assertEqual(r_auth_cross.status_code, 403)

    def test_02_idempotency_replay_masks_existing_patient_pii(self):
        # Token replay while unauthenticated must mask victim demographics
        tok_payload = {
            "name": "Attacker Probe",
            "phone": "9000000002",
            "age": 20,
            "gender": "male",
            "department_id": self.dept_id,
            "priority": "normal",
            "source": "online",
            "idempotency_key": "step2-idem-tok-1",
        }
        r1 = self.client.post("/api/tokens", json=tok_payload)
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r1.json()["patient"]["name"], "Patient")
        r2 = self.client.post("/api/tokens", json=tok_payload)
        self.assertEqual(r2.status_code, 201)
        self.assertEqual(r2.json()["patient"]["name"], "Patient")
        self.assertNotIn("9000000002", r2.json()["patient"]["phone"])
        self.assertEqual(r2.json()["patient"]["age"], 0)

        # Appointment replay while unauthenticated must mask victim demographics
        slot_iso = (get_hospital_now() + timedelta(days=2)).replace(hour=11, minute=0, second=0, microsecond=0).isoformat()
        appt_payload = {
            "name": "Attacker Probe",
            "phone": "9000000002",
            "age": 20,
            "gender": "male",
            "department_id": self.dept_id,
            "doctor_id": self.doc_id,
            "slot_time": slot_iso,
            "idempotency_key": "step2-idem-appt-1",
        }
        a1 = self.client.post("/api/appointments/book", json=appt_payload)
        self.assertEqual(a1.status_code, 201)
        self.assertEqual(a1.json()["patient"]["name"], "Registered Patient")
        a2 = self.client.post("/api/appointments/book", json=appt_payload)
        self.assertEqual(a2.status_code, 201)
        self.assertEqual(a2.json()["patient"]["name"], "Registered Patient")
        self.assertNotIn("9000000002", a2.json()["patient"]["phone"])
        self.assertEqual(a2.json()["patient"]["age"], 0)

    def test_03_parse_slot_naive_converts_to_hospital_ist(self):
        parsed = _parse_slot_naive("2026-12-25T05:00:00Z")
        self.assertEqual(parsed, datetime(2026, 12, 25, 10, 30, 0))

    def test_04_hardware_gateway_isolates_cabins_and_device_ack(self):
        gw = HardwareGatewayService()
        evt_101 = gw.dispatch_display_event("CALL_NEXT", "G-777", cabin_id="101", department_id=1)
        self.assertEqual(gw.poll_events(cabin_id="102"), [])
        self.assertEqual(gw.poll_events(device_id="DISP-CABIN-102"), [])
        self.assertEqual(len(gw.poll_events(cabin_id="101")), 1)
        self.assertFalse(gw.acknowledge_event(evt_101["event_id"], "DISP-CABIN-102"))
        self.assertEqual(len(gw.poll_events(cabin_id="101")), 1)
        self.assertTrue(gw.acknowledge_event(evt_101["event_id"], "DISP-CABIN-101"))
        self.assertEqual(gw.poll_events(cabin_id="101"), [])

    def test_05_same_doctor_concurrent_call_next_allows_only_one(self):
        def _call_next():
            return self.client.post(f"/api/doctors/{self.doc_id}/call-next", headers=self.doc_headers)

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(_call_next)
            f2 = pool.submit(_call_next)
            statuses = sorted([f1.result().status_code, f2.result().status_code])

        self.assertEqual(statuses, [200, 409])
        db = self.SessionLocal()
        try:
            active_cnt = (
                db.query(Token)
                .filter(
                    Token.doctor_id == self.doc_id,
                    Token.token_date == get_hospital_today(),
                    Token.status == "in_progress",
                )
                .count()
            )
            self.assertEqual(active_cnt, 1)
        finally:
            db.close()

    def test_06_notification_short_phone_and_deferred_queue_tx_safety(self):
        db = self.SessionLocal()
        try:
            db.add(
                NotificationLog(
                    recipient_phone="919876543210",
                    recipient_name="Opted Out",
                    channel="whatsapp",
                    event_type="user_opt_out",
                    message_body="STOP",
                    status="opted_out",
                    delivery_status="opted_out",
                    is_opted_out=True,
                    created_at=get_hospital_now(),
                )
            )
            db.commit()
            self.assertFalse(notification_service.is_patient_opted_out(db, "91"))
            self.assertFalse(notification_service.is_patient_opted_out(db, ""))

            # Savepoint / non-committing path must survive rollback without poisoning session
            pat_c = Patient(name="Tx Patient", phone="9000000003", age=30, gender="male", created_at=get_hospital_now())
            db.add(pat_c)
            db.flush()
            tok_c = Token(
                department_id=self.dept_id,
                patient_id=pat_c.id,
                token_date=get_hospital_today(),
                seq=99,
                token_number="G-099",
                priority="normal",
                status="waiting",
                source="online",
                sort_time=get_hospital_now(),
                created_at=get_hospital_now(),
                near_notified=False,
                secure_hash="c" * 32,
            )
            db.add(tok_c)
            db.flush()
            deferred = trigger_near_turn_notifications(db, self.dept_id, defer_dispatch=True)
            self.assertGreaterEqual(len(deferred), 1)
            db.rollback()
            self.assertIsNone(db.query(Token).filter(Token.secure_hash == "c" * 32).first())

            # Inline savepoint mode must not raise PendingRollbackError when notify fails
            with patch.object(notification_service, "notify_turn_approaching", side_effect=RuntimeError("boom")):
                tok_d = Token(
                    department_id=self.dept_id,
                    patient_id=self.pat_a_id,
                    token_date=get_hospital_today(),
                    seq=100,
                    token_number="G-100",
                    priority="normal",
                    status="waiting",
                    source="online",
                    sort_time=get_hospital_now(),
                    created_at=get_hospital_now(),
                    near_notified=False,
                    secure_hash="d" * 32,
                )
                db.add(tok_d)
                db.flush()
                trigger_near_turn_notifications(db, self.dept_id, defer_dispatch=False)
                db.commit()
                self.assertIsNotNone(db.query(Token).filter(Token.secure_hash == "d" * 32).first())
        finally:
            db.close()

    def test_07_prescription_pdf_renders_devanagari_without_helvetica_crash(self):
        pdf_bytes = generate_prescription_pdf(
            {
                "prescription_number": "RX-देवनागरी-01",
                "verification_token": "tok-123",
                "doctor_name": "डॉ. शर्मा",
                "doctor_qualification": "एम.डी.",
                "doctor_registration": "REG-हिन्दी-01",
                "department_name": "सामान्य",
                "patient": {"name": "राजेश कुमार", "age": 35, "gender": "Male", "phone": "9876543210", "uhid": "HP-1001"},
                "diagnosis": "ज्वर",
                "medicines": [{"name": "Paracetamol", "dosage": "500mg", "frequency": "BD", "duration": "3d", "instructions": "खाना के बाद"}],
                "clinical_notes": "आराम करें",
                "tests_recommended": "सीबीसी",
            }
        )
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertGreater(len(pdf_bytes), 1000)

    def test_08_alembic_env_honors_provided_connection_without_touching_workspace_db(self):
        repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        workspace_db = os.path.join(repo_root, "backend", "queuecare.db")
        before_hash = None
        if os.path.exists(workspace_db):
            with open(workspace_db, "rb") as fh:
                before_hash = hashlib.sha256(fh.read()).hexdigest()

        eng = create_engine("sqlite:///:memory:")
        try:
            cfg = Config(os.path.join(repo_root, "backend", "alembic.ini"))
            with eng.connect() as conn:
                cfg.attributes["connection"] = conn
                command.upgrade(cfg, "head")
                insp = inspect(conn)
                self.assertIn("appointments", insp.get_table_names())
                self.assertIn("alembic_version", insp.get_table_names())
        finally:
            eng.dispose()

        if before_hash is not None:
            with open(workspace_db, "rb") as fh:
                after_hash = hashlib.sha256(fh.read()).hexdigest()
            self.assertEqual(before_hash, after_hash)

    def test_09_migrate_db_upgrades_non_unique_secure_hash_index(self):
        leg_db = os.path.join(self._tmpdir.name, "legacy_idx.db")
        raw = sqlite3.connect(leg_db)
        try:
            raw.execute(
                "CREATE TABLE tokens (id INTEGER PRIMARY KEY, department_id INTEGER, token_date DATE, "
                "seq INTEGER, token_number VARCHAR(20), status VARCHAR(20), secure_hash VARCHAR(64))"
            )
            raw.execute("CREATE INDEX ix_tokens_secure_hash ON tokens (secure_hash)")
            raw.execute("INSERT INTO tokens VALUES (1, 1, '2026-12-01', 1, 'G-001', 'waiting', 'hash1')")
            raw.execute("INSERT INTO tokens VALUES (2, 1, '2026-12-01', 2, 'G-002', 'waiting', 'hash2')")
            raw.commit()
        finally:
            raw.close()

        eng = build_engine(f"sqlite:///{leg_db}")
        try:
            migrate_db(eng)
            insp = inspect(eng)
            idx_map = {idx["name"]: idx for idx in insp.get_indexes("tokens")}
            self.assertTrue(idx_map["ix_tokens_secure_hash"]["unique"])
        finally:
            eng.dispose()


if __name__ == "__main__":
    unittest.main()
