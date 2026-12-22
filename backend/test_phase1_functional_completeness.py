"""Phase 1 Functional Completeness tests (#16 Slot Hold & Scheduler, #28 Razorpay, #26 Fast2SMS, #30 MQTT status, Alembic 0003).

Run through backend/run_all_tests.py (uses isolated temp SQLite DB). Never touches backend/queuecare.db.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import tempfile
import unittest
from datetime import timedelta
from unittest.mock import MagicMock, patch

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import sessionmaker

from backend.auth import create_access_token, hash_password
from backend.config import get_hospital_now
from backend.db import Base, build_engine, get_db, migrate_db
from backend.main import app
from backend.models import Appointment, BillingInvoice, Department, Doctor, NotificationLog, Patient, User
from backend.services.hardware_gateway import HardwareGatewayService
from backend.services.notification import NotificationService
from backend.services.scheduler import (
    process_missed_appointments,
    release_expired_slot_holds,
    send_upcoming_appointment_reminders,
)


class Phase1FunctionalCompletenessTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.db_path = os.path.join(cls._tmpdir.name, "phase1_fc.db")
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
            dept = Department(name="Ortho Phase1", code="P1", default_consult_min=10)
            db.add(dept)
            db.flush()
            doc = Doctor(
                name="Dr. Phase One",
                department_id=dept.id,
                room="Cabin 201",
                status="available",
                duty_status="available",
                specialization="Orthopedics",
                shift_start="09:00",
                shift_end="17:00",
                break_start="13:00",
                break_end="14:00",
                consultation_fee=600.0,
            )
            db.add(doc)
            admin = User(
                username="admin_p1",
                password_hash=hash_password("StrongAdminPass123!"),
                role="admin",
                name="Admin P1",
                is_active=True,
                session_version=1,
            )
            pat = Patient(
                name="Phase1 Patient",
                phone="9222222222",
                age=36,
                gender="male",
                whatsapp_consent=True,
                created_at=get_hospital_now(),
            )
            db.add_all([admin, pat])
            db.commit()

            cls.dept_id = dept.id
            cls.doc_id = doc.id
            cls.pat_id = pat.id
            cls.admin_headers = {
                "Authorization": f"Bearer {create_access_token({'sub': admin.username, 'role': 'admin', 'token_type': 'staff', 'user_id': admin.id, 'sv': 1})}"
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

    def test_01_slot_hold_conflict_release_and_booking_conversion(self):
        tomorrow = (get_hospital_now() + timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0)
        date_str = tomorrow.strftime("%Y-%m-%d")
        slot_iso = tomorrow.isoformat()

        # Hold slot
        r_hold = self.client.post(
            "/api/appointments/slots/hold",
            json={"department_id": self.dept_id, "doctor_id": self.doc_id, "slot_time": slot_iso},
        )
        self.assertEqual(r_hold.status_code, 201)
        hold_token = r_hold.json()["hold_token"]

        # GET /slots must mark slot unavailable with reason 'held'
        r_slots = self.client.get("/api/appointments/slots", params={"doctor_id": self.doc_id, "date_str": date_str})
        self.assertEqual(r_slots.status_code, 200)
        match = next((s for s in r_slots.json() if s["time"] == "10:00"), None)
        self.assertIsNotNone(match)
        self.assertFalse(match["is_available"])
        self.assertEqual(match["unavailable_reason"], "held")

        # Competing hold or booking without hold_token must return 409
        r_dup = self.client.post(
            "/api/appointments/slots/hold",
            json={"department_id": self.dept_id, "doctor_id": self.doc_id, "slot_time": slot_iso},
        )
        self.assertEqual(r_dup.status_code, 409)

        # Release with wrong hold_token is idempotently rejected without leaking hold state
        r_bad_rel = self.client.post("/api/appointments/slots/release-hold", json={"hold_token": "x" * 32})
        self.assertEqual(r_bad_rel.status_code, 200)
        self.assertFalse(r_bad_rel.json()["released"])

        # Book converting hold_token atomically succeeds
        r_book = self.client.post(
            "/api/appointments/book",
            json={
                "department_id": self.dept_id,
                "doctor_id": self.doc_id,
                "slot_time": slot_iso,
                "name": "Hold Converter",
                "phone": "9222222233",
                "age": 29,
                "gender": "female",
                "hold_token": hold_token,
            },
        )
        self.assertEqual(r_book.status_code, 201)
        self.assertEqual(r_book.json()["status"], "booked")

        # Hold + explicit release on a different slot
        slot2 = tomorrow.replace(hour=10, minute=30).isoformat()
        r_h2 = self.client.post(
            "/api/appointments/slots/hold",
            json={"department_id": self.dept_id, "doctor_id": self.doc_id, "slot_time": slot2},
        )
        self.assertEqual(r_h2.status_code, 201)
        r_rel = self.client.post("/api/appointments/slots/release-hold", json={"hold_token": r_h2.json()["hold_token"]})
        self.assertEqual(r_rel.status_code, 200)
        self.assertTrue(r_rel.json()["released"])

        # Regression: Admin /api/appointments/my and /api/appointments must exclude patient_id=None held/released rows (no 500)
        for list_url in ("/api/appointments/my", "/api/appointments"):
            r_admin_appts = self.client.get(list_url, headers=self.admin_headers)
            self.assertEqual(r_admin_appts.status_code, 200)
            for row in r_admin_appts.json():
                self.assertNotIn(row["status"], ("held", "released"))
                self.assertTrue(row["patient"]["name"])

    def test_02_scheduler_jobs_and_admin_endpoints(self):
        # Unauth denied
        self.assertEqual(self.client.get("/api/admin/scheduler/status").status_code, 401)
        self.assertEqual(self.client.post("/api/admin/scheduler/run").status_code, 401)

        db = self.SessionLocal()
        try:
            now = get_hospital_now()
            exp_hold = Appointment(
                patient_id=None,
                department_id=self.dept_id,
                doctor_id=self.doc_id,
                slot_time=now + timedelta(days=3, hours=1),
                status="held",
                appointment_code="APT-P1-EXP01",
                source="online",
                payment_status="free",
                hold_token="e" * 32,
                hold_expires_at=now - timedelta(minutes=1),
                created_at=now - timedelta(minutes=15),
            )
            missed_appt = Appointment(
                patient_id=self.pat_id,
                department_id=self.dept_id,
                doctor_id=self.doc_id,
                slot_time=now - timedelta(minutes=45),
                status="booked",
                appointment_code="APT-P1-MISS01",
                source="online",
                payment_status="free",
                created_at=now - timedelta(hours=2),
            )
            soon_appt = Appointment(
                patient_id=self.pat_id,
                department_id=self.dept_id,
                doctor_id=self.doc_id,
                slot_time=now + timedelta(minutes=30),
                status="booked",
                appointment_code="APT-P1-SOON01",
                source="online",
                payment_status="free",
                created_at=now - timedelta(hours=1),
            )
            db.add_all([exp_hold, missed_appt, soon_appt])
            db.commit()

            self.assertEqual(release_expired_slot_holds(db, now=now), 1)
            self.assertEqual(process_missed_appointments(db, grace_minutes=30, now=now), 1)
            self.assertEqual(send_upcoming_appointment_reminders(db, window_minutes=60, now=now), 1)
            db.commit()

            # Second run must be idempotent (zero duplicate reminders)
            self.assertEqual(send_upcoming_appointment_reminders(db, window_minutes=60, now=now), 0)
            self.assertEqual(exp_hold.status, "released")
            self.assertEqual(missed_appt.status, "missed")
        finally:
            db.close()

        r_st = self.client.get("/api/admin/scheduler/status", headers=self.admin_headers)
        self.assertEqual(r_st.status_code, 200)
        r_run = self.client.post("/api/admin/scheduler/run", headers=self.admin_headers)
        self.assertEqual(r_run.status_code, 200)
        self.assertIn("counts", r_run.json())

    def test_03_payments_fail_closed_unconfigured_and_verified_mocked_flow(self):
        tomorrow_slot = (get_hospital_now() + timedelta(days=2)).replace(hour=11, minute=0, second=0, microsecond=0).isoformat()
        with patch.dict(os.environ, {"RAZORPAY_KEY_ID": "", "RAZORPAY_KEY_SECRET": "", "RAZORPAY_WEBHOOK_SECRET": ""}):
            r_cfg = self.client.get("/api/payments/config")
            self.assertEqual(r_cfg.status_code, 200)
            self.assertFalse(r_cfg.json()["enabled"])
            self.assertEqual(r_cfg.json()["mode"], "unconfigured")

            r_ord = self.client.post(
                "/api/payments/create-order",
                json={
                    "department_id": self.dept_id,
                    "doctor_id": self.doc_id,
                    "slot_time": tomorrow_slot,
                    "name": "Pay Probe",
                    "phone": "9222222244",
                    "age": 31,
                    "gender": "male",
                },
            )
            self.assertEqual(r_ord.status_code, 503)

            r_wh = self.client.post("/api/payments/webhook", content=b"{}")
            self.assertEqual(r_wh.status_code, 503)

        # Configured test mode (mocked Razorpay Orders HTTPS response, genuine HMAC verification)
        key_id = "rzp_test_mockkey123"
        key_secret = "mock_razorpay_secret_32bytes_min!"
        wh_secret = "mock_razorpay_wh_secret_32bytes!"
        mock_http_resp = MagicMock()
        mock_http_resp.status_code = 200
        mock_http_resp.json.return_value = {"id": "order_MOCK123", "amount": 60000, "currency": "INR"}

        with patch.dict(
            os.environ,
            {
                "RAZORPAY_KEY_ID": key_id,
                "RAZORPAY_KEY_SECRET": key_secret,
                "RAZORPAY_WEBHOOK_SECRET": wh_secret,
            },
        ), patch("backend.services.payment_service.httpx.Client") as mock_client_cls:
            mock_client_cls.return_value.__enter__.return_value.post.return_value = mock_http_resp

            r_cfg_ok = self.client.get("/api/payments/config")
            self.assertTrue(r_cfg_ok.json()["enabled"])
            self.assertEqual(r_cfg_ok.json()["mode"], "test")
            self.assertNotIn("secret", json.dumps(r_cfg_ok.json()).lower())

            r_ord_ok = self.client.post(
                "/api/payments/create-order",
                json={
                    "department_id": self.dept_id,
                    "doctor_id": self.doc_id,
                    "slot_time": tomorrow_slot,
                    "name": "Online Payer",
                    "phone": "9222222255",
                    "age": 34,
                    "gender": "female",
                },
            )
            self.assertEqual(r_ord_ok.status_code, 200)
            ord_data = r_ord_ok.json()
            self.assertEqual(ord_data["amount_paise"], 60000)

            # Reject bad signature
            r_bad_sig = self.client.post(
                "/api/payments/verify",
                json={
                    "appointment_code": ord_data["appointment_code"],
                    "hold_token": ord_data["hold_token"],
                    "razorpay_order_id": "order_MOCK123",
                    "razorpay_payment_id": "pay_MOCK456",
                    "razorpay_signature": "0" * 64,
                },
            )
            self.assertEqual(r_bad_sig.status_code, 400)

            # Valid signature confirms appointment & records paid BillingInvoice
            good_sig = hmac.new(
                key_secret.encode("utf-8"),
                b"order_MOCK123|pay_MOCK456",
                hashlib.sha256,
            ).hexdigest()
            r_ver = self.client.post(
                "/api/payments/verify",
                json={
                    "appointment_code": ord_data["appointment_code"],
                    "hold_token": ord_data["hold_token"],
                    "razorpay_order_id": "order_MOCK123",
                    "razorpay_payment_id": "pay_MOCK456",
                    "razorpay_signature": good_sig,
                },
            )
            self.assertEqual(r_ver.status_code, 200)
            self.assertEqual(r_ver.json()["status"], "booked")
            self.assertEqual(r_ver.json()["payment_status"], "paid")

            db = self.SessionLocal()
            try:
                inv = db.query(BillingInvoice).filter(BillingInvoice.payment_method == "online_razorpay").first()
                self.assertIsNotNone(inv)
                self.assertEqual(inv.total_amount, 600.0)
            finally:
                db.close()

            # Webhook signature enforcement + amount/currency match
            wh_body = json.dumps({"event": "payment.captured", "payload": {"payment": {"entity": {"order_id": "order_MOCK123", "id": "pay_MOCK456", "amount": 60000, "currency": "INR"}}}}).encode("utf-8")
            self.assertEqual(self.client.post("/api/payments/webhook", content=wh_body, headers={"X-Razorpay-Signature": "bad"}).status_code, 401)
            wh_sig = hmac.new(wh_secret.encode("utf-8"), wh_body, hashlib.sha256).hexdigest()
            self.assertEqual(self.client.post("/api/payments/webhook", content=wh_body, headers={"X-Razorpay-Signature": wh_sig}).status_code, 200)

    def test_04_fast2sms_fallback_and_mqtt_honest_status(self):
        with patch.dict(
            os.environ,
            {
                "TWILIO_ACCOUNT_SID": "",
                "TWILIO_AUTH_TOKEN": "",
                "FAST2SMS_API_KEY": "mock_fast2sms_key",
            },
        ), patch("httpx.Client") as mock_http:
            resp = MagicMock()
            resp.status_code = 200
            resp.content = b'{"return": true, "request_id": "f2s_req_1"}'
            resp.json.return_value = {"return": True, "request_id": "f2s_req_1"}
            mock_http.return_value.__enter__.return_value.post.return_value = resp

            svc = NotificationService()
            db = self.SessionLocal()
            try:
                entry = svc.dispatch(db, "9222222266", "SMS Test", "sms", "token_created", "Hello HealPath")
                self.assertEqual(entry.status, "sent")
                self.assertEqual(entry.meta_message_id, "f2s_req_1")
            finally:
                db.close()

        gw = HardwareGatewayService()
        st = gw.get_mqtt_status()
        self.assertIn("mqtt_configured", st)
        self.assertIn("mode", st)

    def test_05_alembic_0003_upgrade_and_downgrade_in_memory(self):
        repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        eng = create_engine("sqlite:///:memory:")
        try:
            cfg = Config(os.path.join(repo_root, "backend", "alembic.ini"))
            with eng.connect() as conn:
                cfg.attributes["connection"] = conn
                command.upgrade(cfg, "head")
                insp = inspect(conn)
                appt_cols = {c["name"]: c for c in insp.get_columns("appointments")}
                self.assertIn("hold_token", appt_cols)
                self.assertIn("razorpay_order_id", appt_cols)
                self.assertTrue(appt_cols["patient_id"]["nullable"])
                doc_cols = {c["name"] for c in insp.get_columns("doctors")}
                self.assertIn("consultation_fee", doc_cols)

                command.downgrade(cfg, "0002_reconcile_legacy_schema")
                insp_down = inspect(conn)
                appt_cols_down = {c["name"] for c in insp_down.get_columns("appointments")}
                self.assertNotIn("hold_token", appt_cols_down)
                self.assertNotIn("razorpay_order_id", appt_cols_down)
        finally:
            eng.dispose()

    def test_06_mqtt_topic_serializer_and_optional_publish_adapter(self):
        gw = HardwareGatewayService()
        self.assertEqual(gw.build_mqtt_topic("101"), "hospital/sanjeevan/cabin/101/display")
        self.assertEqual(gw.build_mqtt_topic("101/a+#"), "hospital/sanjeevan/cabin/101_a__/display")

        # Unconfigured path stays strictly HTTP-only without fabricating publish success
        with patch.dict(os.environ, {"MQTT_BROKER_URL": ""}):
            evt = gw.dispatch_display_event("CALL_NEXT", "G-101", "101", department_id=self.dept_id)
            self.assertEqual(evt["mqtt_topic"], "hospital/sanjeevan/cabin/101/display")
            self.assertFalse(evt["mqtt_published"])
            self.assertNotIn("patient_name", evt)

        # Configured + paho-mqtt path publishes once and survives broker error gracefully
        import sys
        import types
        fake_publish = types.ModuleType("paho.mqtt.publish")
        fake_calls = []
        fake_publish.single = lambda **kwargs: fake_calls.append(kwargs)
        fake_mqtt = types.ModuleType("paho.mqtt")
        fake_mqtt.publish = fake_publish
        fake_paho = types.ModuleType("paho")
        fake_paho.mqtt = fake_mqtt

        with patch.dict(os.environ, {"MQTT_BROKER_URL": "mqtt://broker.local:1883"}), \
             patch.dict(sys.modules, {"paho": fake_paho, "paho.mqtt": fake_mqtt, "paho.mqtt.publish": fake_publish}), \
             patch.object(gw, "get_mqtt_status", return_value={"mqtt_configured": True, "broker_set": True, "client_library_installed": True, "mode": "mqtt+http"}):
            evt2 = gw.dispatch_display_event("RECALL", "G-102", "102", department_id=self.dept_id)
            self.assertTrue(evt2["mqtt_published"])
            self.assertEqual(len(fake_calls), 1)
            self.assertEqual(fake_calls[0]["topic"], "hospital/sanjeevan/cabin/102/display")
            self.assertEqual(fake_calls[0]["hostname"], "broker.local")

            # Broker failure must keep HTTP poll queue intact and return False
            def _boom(**_kw):
                raise ConnectionError("broker down")
            fake_publish.single = _boom
            evt3 = gw.dispatch_display_event("CALL_NEXT", "G-103", "103", department_id=self.dept_id)
            self.assertFalse(evt3["mqtt_published"])
            self.assertTrue(any(e["token_number"] == "G-103" for e in gw.poll_events(cabin_id="103")))

    def test_07_scheduler_sms_fallback_and_razorpay_webhook_idempotency(self):
        from backend.services.scheduler import send_upcoming_appointment_reminders
        from backend.services.notification import notification_service

        db = self.SessionLocal()
        try:
            now = get_hospital_now()
            appt = Appointment(
                patient_id=self.pat_id,
                department_id=self.dept_id,
                doctor_id=self.doc_id,
                slot_time=now + timedelta(minutes=25),
                status="booked",
                appointment_code="APT-P1-SMSFB1",
                source="online",
                payment_status="free",
                created_at=now,
            )
            db.add(appt)
            db.commit()

            with patch.object(notification_service, "is_live_whatsapp", return_value=False), \
                 patch.object(notification_service, "is_live_sms", return_value=True), \
                 patch.object(notification_service, "dispatch") as mock_dispatch:
                sent = send_upcoming_appointment_reminders(db, window_minutes=60, now=now)
                self.assertGreaterEqual(sent, 1)
                channels = [c.args[3] for c in mock_dispatch.call_args_list if c.kwargs.get("reference_id") == appt.id]
                self.assertEqual(channels, ["sms"])

            # Duplicate Razorpay payment.captured webhook must remain idempotent (1 BillingInvoice)
            wh_secret = "whsec_test_idemp_secret_123456"
            paid_appt = Appointment(
                patient_id=self.pat_id,
                department_id=self.dept_id,
                doctor_id=self.doc_id,
                slot_time=now + timedelta(days=5, hours=2),
                status="held",
                appointment_code="APT-P1-WHIDEMP",
                source="online",
                payment_status="pending",
                payment_amount=600.0,
                razorpay_order_id="order_WHIDEMP_1",
                hold_token="w" * 32,
                hold_expires_at=now + timedelta(minutes=10),
                created_at=now,
            )
            db.add(paid_appt)
            db.commit()

            wh_bad_amt = json.dumps({
                "event": "payment.captured",
                "payload": {"payment": {"entity": {"order_id": "order_WHIDEMP_1", "id": "pay_BAD_AMT", "amount": 100, "currency": "INR"}}},
            }).encode("utf-8")
            wh_bad_sig = hmac.new(wh_secret.encode("utf-8"), wh_bad_amt, hashlib.sha256).hexdigest()
            with patch.dict(os.environ, {"RAZORPAY_WEBHOOK_SECRET": wh_secret}):
                r_bad = self.client.post("/api/payments/webhook", content=wh_bad_amt, headers={"X-Razorpay-Signature": wh_bad_sig})
                self.assertEqual(r_bad.status_code, 400)

            wh_body = json.dumps({
                "event": "payment.captured",
                "payload": {"payment": {"entity": {"order_id": "order_WHIDEMP_1", "id": "pay_WHIDEMP_1", "amount": 60000, "currency": "INR"}}},
            }).encode("utf-8")
            wh_sig = hmac.new(wh_secret.encode("utf-8"), wh_body, hashlib.sha256).hexdigest()
            with patch.dict(os.environ, {"RAZORPAY_WEBHOOK_SECRET": wh_secret}):
                r1 = self.client.post("/api/payments/webhook", content=wh_body, headers={"X-Razorpay-Signature": wh_sig})
                r2 = self.client.post("/api/payments/webhook", content=wh_body, headers={"X-Razorpay-Signature": wh_sig})
                self.assertEqual(r1.status_code, 200)
                self.assertEqual(r2.status_code, 200)

            db.expire_all()
            inv_count = db.query(BillingInvoice).filter(BillingInvoice.notes.contains("APT-P1-WHIDEMP")).count()
            self.assertEqual(inv_count, 1)
        finally:
            db.close()

    def test_08_ai_emergency_next_step_override_even_with_gemini_response(self):
        from backend.services.ai_service import triage_symptoms_with_gemini

        fake_resp = MagicMock()
        fake_resp.text = json.dumps({
            "symptom_summary": "Chest pain",
            "recommended_department_id": self.dept_id,
            "recommended_department_name": "General Medicine",
            "urgency_category": "EMERGENCY",
            "reason": "Severe cardiac red flag",
            "suggested_next_step": "Please proceed to OPD registration.",
            "follow_up_questions": [],
            "emergency_warning_indicators": [],
        })
        fake_client = MagicMock()
        fake_client.models.generate_content.return_value = fake_resp

        db = self.SessionLocal()
        try:
            depts = db.query(Department).all()
            with patch("backend.services.ai_service.get_gemini_client", return_value=fake_client):
                res = triage_symptoms_with_gemini(
                    main_symptom="Crushing chest pain radiating to left arm",
                    duration="20 minutes",
                    severity="severe",
                    age_group="adult",
                    language="en",
                    departments=depts,
                )
            self.assertEqual(res["urgency_category"], "EMERGENCY")
            self.assertIn("Emergency", res["suggested_next_step"])
            self.assertNotIn("OPD registration", res["suggested_next_step"])
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
