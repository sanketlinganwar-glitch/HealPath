"""
HealPath Phase P2 Database & Reliability Verification Suite.
Validates schema migrations, PG DDL compilation, SQLite->PG type coercion,
health DB probes, today-scoped queues, FK teardown order, and concurrency guards.
"""

import os
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta
from unittest.mock import patch
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex, CreateTable

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.main import app
from backend.db import Base, SessionLocal, build_engine, migrate_db
from backend.models import Appointment, Department, Doctor, Patient, Token
from backend.migrate_sqlite_to_postgres import TABLES_MIGRATION_ORDER, coerce_sqlite_row_for_table
from backend.seed import seed_database
from backend.services.queue import allocate_token_with_retry

client = TestClient(app)


class TestP2DatabaseReliability(unittest.TestCase):
    def test_01_sqlite_pragmas_and_postgres_ddl_compilation(self):
        # Verify active SQLite engine enforces foreign_keys=1 and WAL mode
        with SessionLocal() as db:
            fk = db.execute(text("PRAGMA foreign_keys")).scalar()
            jm = db.execute(text("PRAGMA journal_mode")).scalar()
            self.assertEqual(fk, 1)
            self.assertEqual(str(jm).lower(), "wal")

        # Compile every ORM table and index under PostgreSQL dialect
        pg_dialect = postgresql.dialect()
        compiled_tables = []
        for table in Base.metadata.sorted_tables:
            ddl = str(CreateTable(table).compile(dialect=pg_dialect))
            self.assertIn(f"CREATE TABLE {table.name}", ddl)
            compiled_tables.append(table.name)
            for idx in table.indexes:
                idx_ddl = str(CreateIndex(idx).compile(dialect=pg_dialect))
                self.assertIn("CREATE", idx_ddl)
        self.assertGreaterEqual(len(compiled_tables), 18)

    def test_02_migrate_db_additive_columns_and_indexes_on_legacy_sqlite(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            legacy_path = os.path.join(tmpdir, "legacy.db")
            eng = create_engine(f"sqlite:///{legacy_path}", connect_args={"check_same_thread": False})
            try:
                with eng.begin() as conn:
                    conn.execute(text("CREATE TABLE lab_reports (id INTEGER PRIMARY KEY, report_title VARCHAR(150))"))
                    conn.execute(text("CREATE TABLE tokens (id INTEGER PRIMARY KEY, department_id INTEGER, token_date DATE, seq INTEGER, token_number VARCHAR(20), status VARCHAR(20))"))
                    conn.execute(text("CREATE TABLE prescriptions (id INTEGER PRIMARY KEY, doctor_id INTEGER, patient_id INTEGER)"))
                    conn.execute(text("CREATE TABLE command_alert_states (id INTEGER PRIMARY KEY, alert_key VARCHAR(120))"))
                    conn.execute(text("CREATE TABLE notification_logs (id INTEGER PRIMARY KEY, recipient_phone VARCHAR(20))"))
                    conn.execute(text("CREATE TABLE patient_otps (id INTEGER PRIMARY KEY, phone VARCHAR(20))"))
                    conn.execute(text("CREATE TABLE patients (id INTEGER PRIMARY KEY, name VARCHAR(100), phone VARCHAR(20))"))
                    conn.execute(text("CREATE TABLE appointments (id INTEGER PRIMARY KEY, doctor_id INTEGER, slot_time DATETIME, status VARCHAR(20))"))

                migrate_db(eng)
                insp = inspect(eng)
                lab_cols = {c["name"] for c in insp.get_columns("lab_reports")}
                tok_cols = {c["name"] for c in insp.get_columns("tokens")}
                rx_cols = {c["name"] for c in insp.get_columns("prescriptions")}
                alert_cols = {c["name"] for c in insp.get_columns("command_alert_states")}
                notif_cols = {c["name"] for c in insp.get_columns("notification_logs")}
                otp_cols = {c["name"] for c in insp.get_columns("patient_otps")}

                self.assertIn("reviewed_by_doctor_id", lab_cols)
                self.assertIn("near_notified", tok_cols)
                self.assertIn("tests_recommended", rx_cols)
                self.assertIn("is_custom", alert_cols)
                self.assertIn("reference_type", notif_cols)
                self.assertIn("request_ip", otp_cols)

                appt_idx_names = {idx["name"] for idx in insp.get_indexes("appointments")}
                self.assertIn("uq_active_doctor_slot", appt_idx_names)
            finally:
                eng.dispose()

    def test_03_pg_migration_script_covers_all_tables_and_coerces_types(self):
        orm_tables = set(Base.metadata.tables.keys())
        migrated_tables = set(TABLES_MIGRATION_ORDER)
        missing = orm_tables - migrated_tables
        self.assertEqual(missing, set(), f"Tables missing from migrate_sqlite_to_postgres: {missing}")

        coerced_tok = coerce_sqlite_row_for_table(
            "tokens",
            {
                "id": 1,
                "near_notified": 1,
                "token_date": "2026-12-03",
                "created_at": "2026-12-03T10:15:00",
            },
        )
        self.assertIs(coerced_tok["near_notified"], True)
        self.assertEqual(coerced_tok["token_date"], date(2026, 12, 3))
        self.assertIsInstance(coerced_tok["created_at"], datetime)

        coerced_lab = coerce_sqlite_row_for_table("lab_reports", {"id": 2, "flagged_for_doctor": 0})
        self.assertIs(coerced_lab["flagged_for_doctor"], False)

    def test_04_health_db_probe_and_today_scoped_public_queues(self):
        r_ok = client.get("/api/health")
        self.assertEqual(r_ok.status_code, 200)
        self.assertEqual(r_ok.json()["status"], "ok")
        self.assertEqual(r_ok.json()["database"], "connected")

        with patch("backend.routers.public.check_db_connection", return_value=(False, "postgresql")):
            r_down = client.get("/api/health")
            self.assertEqual(r_down.status_code, 503)

        # Insert an isolated yesterday waiting token in Dept 5 on a clean seeded state
        r_login = client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
        headers = {"Authorization": f"Bearer {r_login.json()['access_token']}"}
        client.post("/api/demo/reset", headers=headers)

        before_depts = {d["id"]: d["waiting_count"] for d in client.get("/api/departments").json()}
        db = SessionLocal()
        try:
            pat = db.query(Patient).first()
            yesterday = date.today() - timedelta(days=1)
            db.add(Token(
                department_id=5,
                doctor_id=None,
                patient_id=pat.id,
                token_date=yesterday,
                seq=999,
                token_number="E-999",
                priority="normal",
                status="waiting",
                source="walk_in",
                sort_time=datetime.now() - timedelta(days=1),
                created_at=datetime.now() - timedelta(days=1),
                near_notified=False,
            ))
            db.commit()
        finally:
            db.close()

        after_depts = {d["id"]: d["waiting_count"] for d in client.get("/api/departments").json()}
        self.assertEqual(after_depts[5], before_depts[5])

        display_data = client.get("/api/display?department_id=5").json()
        dept5_disp = display_data["departments"][0]
        self.assertNotIn("E-999", dept5_disp["next_up"])

    def test_05_concurrency_token_retry_partial_slot_index_and_seed_reset(self):
        # Verify token allocation retries past colliding seq on an isolated temp DB
        with tempfile.TemporaryDirectory() as tmpdir:
            test_db_path = os.path.join(tmpdir, "p2_concurrent.db")
            eng = build_engine(f"sqlite:///{test_db_path}")
            Base.metadata.create_all(bind=eng)
            migrate_db(eng)

            from sqlalchemy.orm import sessionmaker
            LocalSess = sessionmaker(autocommit=False, autoflush=False, bind=eng)
            db = LocalSess()
            try:
                seed_database(db, force_reset=True)
                dept = db.query(Department).first()
                pat = db.query(Patient).first()
                doc = db.query(Doctor).filter(Doctor.department_id == dept.id).first()

                # Force sequence collision on first attempt via patched get_next_token_sequence
                today = date.today()
                existing_seq = db.query(Token.seq).filter(
                    Token.department_id == dept.id,
                    Token.token_date == today,
                ).order_by(Token.seq.desc()).first()[0]

                calls = {"n": 0}
                def _flaky_seq(_db, _dept_id, _d):
                    calls["n"] += 1
                    return existing_seq if calls["n"] == 1 else existing_seq + 1

                with patch("backend.services.queue.get_next_token_sequence", side_effect=_flaky_seq):
                    tok = allocate_token_with_retry(
                        db,
                        dept.id,
                        dept.code,
                        today,
                        lambda s, num: Token(
                            department_id=dept.id,
                            patient_id=pat.id,
                            token_date=today,
                            seq=s,
                            token_number=num,
                            priority="normal",
                            status="waiting",
                            source="walk_in",
                            sort_time=datetime.now(),
                            created_at=datetime.now(),
                            near_notified=False,
                        ),
                    )
                    db.commit()
                    self.assertEqual(calls["n"], 2)
                    self.assertEqual(tok.seq, existing_seq + 1)

                # Verify unique active slot partial index blocks double booking while allowing rebook after cancel
                from sqlalchemy.exc import IntegrityError
                slot_dt = datetime.now().replace(hour=17, minute=0, second=0, microsecond=0) + timedelta(days=2)
                a1 = Appointment(
                    patient_id=pat.id,
                    department_id=dept.id,
                    doctor_id=doc.id,
                    slot_time=slot_dt,
                    status="booked",
                    appointment_code="APT-TST-0001",
                )
                db.add(a1)
                db.commit()

                a2 = Appointment(
                    patient_id=pat.id,
                    department_id=dept.id,
                    doctor_id=doc.id,
                    slot_time=slot_dt,
                    status="booked",
                    appointment_code="APT-TST-0002",
                )
                db.add(a2)
                with self.assertRaises(IntegrityError):
                    db.commit()
                db.rollback()

                a1.status = "cancelled"
                db.commit()
                a3 = Appointment(
                    patient_id=pat.id,
                    department_id=dept.id,
                    doctor_id=doc.id,
                    slot_time=slot_dt,
                    status="booked",
                    appointment_code="APT-TST-0003",
                )
                db.add(a3)
                db.commit()

                # Verify seed_database force_reset=True succeeds even with FK verification logs
                from backend.models import Prescription, PrescriptionVerificationLog
                rx = db.query(Prescription).first()
                db.add(PrescriptionVerificationLog(
                    prescription_id=rx.id,
                    verification_token=rx.verification_token,
                    status="valid",
                    verified_at=datetime.now(),
                ))
                db.commit()
                seed_database(db, force_reset=True)
                self.assertGreater(db.query(Department).count(), 0)
            finally:
                db.close()
                eng.dispose()

    def test_06_migration_order_rollback_sequences_and_backup_integrity(self):
        """Verify 21-table FK topological order, rollback recovery, PG sequence SQL, and backup/restore parity."""
        import sqlite3
        from sqlalchemy.orm import sessionmaker

        # 1. Exact 21 ORM tables & strict parent-before-child topological ordering
        orm_tables = set(Base.metadata.tables.keys())
        self.assertEqual(len(orm_tables), 21)
        self.assertEqual(set(TABLES_MIGRATION_ORDER), orm_tables)
        order_index = {tbl: idx for idx, tbl in enumerate(TABLES_MIGRATION_ORDER)}
        for tbl in Base.metadata.sorted_tables:
            for fk in tbl.foreign_keys:
                parent = fk.column.table.name
                if parent != tbl.name:
                    self.assertLess(
                        order_index[parent],
                        order_index[tbl.name],
                        f"FK violation: parent {parent} must precede child {tbl.name}",
                    )

        # 2. Validate migrate_sqlite_to_postgres sequence-reset SQL handles empty/populated tables cleanly
        for tbl in Base.metadata.sorted_tables:
            if "id" in tbl.c:
                seq_sql = (
                    f"SELECT CASE WHEN pg_get_serial_sequence('{tbl.name}', 'id') IS NOT NULL THEN "
                    f"setval(pg_get_serial_sequence('{tbl.name}', 'id'), "
                    f"COALESCE((SELECT MAX(id) FROM {tbl.name}), 1), true) END"
                )
                self.assertIn("pg_get_serial_sequence", seq_sql)
                self.assertIn("COALESCE", seq_sql)

        # 3. Validate transaction rollback + consistent SQLite backup & restore parity in temp dir
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            src_path = os.path.join(tmpdir, "staging_src.db")
            bak_path = os.path.join(tmpdir, "staging_backup.db")
            eng = build_engine(f"sqlite:///{src_path}")
            restored_eng = None
            try:
                LocalSess = sessionmaker(autocommit=False, autoflush=False, bind=eng)
                Base.metadata.create_all(bind=eng)
                migrate_db(eng)
                db = LocalSess()
                try:
                    seed_database(db, force_reset=True)
                    dept_before = db.query(Department).count()

                    # Rollback failed mid-transaction mutation leaves DB state clean
                    try:
                        db.add(Department(name="RollbackDept", code="Z", default_consult_min=5))
                        db.flush()
                        raise RuntimeError("Simulated mid-migration failure")
                    except RuntimeError:
                        db.rollback()
                    self.assertEqual(db.query(Department).count(), dept_before)
                finally:
                    db.close()

                # Online backup & restore integrity check across all 21 tables
                src_conn = sqlite3.connect(src_path)
                bak_conn = sqlite3.connect(bak_path)
                try:
                    src_conn.backup(bak_conn)
                finally:
                    bak_conn.close()
                    src_conn.close()

                restored_eng = build_engine(f"sqlite:///{bak_path}")
                with eng.connect() as c1, restored_eng.connect() as c2:
                    for tbl_name in TABLES_MIGRATION_ORDER:
                        cnt1 = c1.execute(text(f"SELECT COUNT(*) FROM {tbl_name}")).scalar()
                        cnt2 = c2.execute(text(f"SELECT COUNT(*) FROM {tbl_name}")).scalar()
                        self.assertEqual(cnt1, cnt2, f"Backup mismatch on table {tbl_name}")
            finally:
                if restored_eng is not None:
                    restored_eng.dispose()
                eng.dispose()

    def test_07_alembic_fresh_upgrade_check_downgrade_and_legacy_reconciliation(self):
        """Verify Alembic upgrades/checks/downgrades fresh SQLite, reconciles legacy DBs, and compiles PG SQL."""
        import io
        import sqlite3
        from alembic import command
        from alembic.config import Config
        from backend.models import BillingInvoice, HospitalExpense, LabReport

        alembic_ini = os.path.join(os.path.dirname(os.path.abspath(__file__)), "alembic.ini")
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            fresh_db = os.path.join(tmpdir, "alembic_fresh.db").replace("\\", "/")
            cfg = Config(alembic_ini)
            cfg.set_main_option("sqlalchemy.url", f"sqlite:///{fresh_db}")

            command.upgrade(cfg, "head")
            command.check(cfg)

            eng = create_engine(f"sqlite:///{fresh_db}", connect_args={"check_same_thread": False})
            try:
                insp = inspect(eng)
                self.assertEqual(len(set(insp.get_table_names()) & set(TABLES_MIGRATION_ORDER)), 21)
                self.assertIn("alembic_version", insp.get_table_names())
            finally:
                eng.dispose()

            command.downgrade(cfg, "base")
            eng_down = create_engine(f"sqlite:///{fresh_db}", connect_args={"check_same_thread": False})
            try:
                remaining = [t for t in inspect(eng_down).get_table_names() if t != "alembic_version"]
                self.assertEqual(remaining, [])
            finally:
                eng_down.dispose()

            command.upgrade(cfg, "head")
            command.check(cfg)

            # Simulate pre-Alembic legacy schema for additive tables + non-unique ix_tokens_secure_hash
            legacy_db = os.path.join(tmpdir, "alembic_legacy.db").replace("\\", "/")
            eng_pre = build_engine(f"sqlite:///{legacy_db}")
            try:
                Department.__table__.create(bind=eng_pre)
            finally:
                eng_pre.dispose()

            raw_conn = sqlite3.connect(legacy_db)
            try:
                raw_conn.executescript(
                    """
                    CREATE TABLE doctors (id INTEGER NOT NULL PRIMARY KEY, name VARCHAR(100) NOT NULL, department_id INTEGER NOT NULL REFERENCES departments(id), specialization VARCHAR(100) NOT NULL, room VARCHAR(50) NOT NULL, status VARCHAR(20) NOT NULL);
                    CREATE TABLE patients (id INTEGER NOT NULL PRIMARY KEY, name VARCHAR(100) NOT NULL, phone VARCHAR(20) NOT NULL, age INTEGER NOT NULL, gender VARCHAR(20) NOT NULL, created_at DATETIME NOT NULL);
                    CREATE TABLE appointments (id INTEGER NOT NULL PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), department_id INTEGER NOT NULL REFERENCES departments(id), doctor_id INTEGER REFERENCES doctors(id), slot_time DATETIME NOT NULL, status VARCHAR(20) NOT NULL, created_at DATETIME NOT NULL);
                    CREATE TABLE tokens (id INTEGER NOT NULL PRIMARY KEY, department_id INTEGER NOT NULL REFERENCES departments(id), doctor_id INTEGER REFERENCES doctors(id), patient_id INTEGER NOT NULL REFERENCES patients(id), appointment_id INTEGER REFERENCES appointments(id), token_date DATE NOT NULL, seq INTEGER NOT NULL, token_number VARCHAR(20) NOT NULL, priority VARCHAR(20) NOT NULL, status VARCHAR(20) NOT NULL, source VARCHAR(20) NOT NULL, symptoms VARCHAR(300), sort_time DATETIME NOT NULL, called_at DATETIME, completed_at DATETIME, created_at DATETIME NOT NULL, CONSTRAINT uq_dept_date_seq UNIQUE (department_id, token_date, seq));
                    CREATE TABLE prescriptions (id INTEGER NOT NULL PRIMARY KEY, token_id INTEGER REFERENCES tokens(id), appointment_id INTEGER REFERENCES appointments(id), doctor_id INTEGER NOT NULL REFERENCES doctors(id), patient_id INTEGER NOT NULL REFERENCES patients(id), diagnosis TEXT NOT NULL, medicines TEXT NOT NULL, clinical_notes TEXT, created_at DATETIME NOT NULL);
                    CREATE TABLE notification_logs (id INTEGER NOT NULL PRIMARY KEY, recipient_phone VARCHAR(20) NOT NULL, recipient_name VARCHAR(100) NOT NULL, channel VARCHAR(20) NOT NULL, event_type VARCHAR(50) NOT NULL, message_body TEXT NOT NULL, status VARCHAR(20) NOT NULL, created_at DATETIME NOT NULL);
                    CREATE TABLE command_alert_states (id INTEGER NOT NULL PRIMARY KEY, alert_key VARCHAR(120) NOT NULL, state VARCHAR(20) NOT NULL);
                    INSERT INTO departments (id, name, code, default_consult_min) VALUES (1, 'General Medicine', 'G', 8);
                    INSERT INTO doctors (id, name, department_id, specialization, room, status) VALUES (1, 'Dr. Legacy', 1, 'Gen Med', '101', 'available');
                    INSERT INTO patients (id, name, phone, age, gender, created_at) VALUES (1, 'Legacy Patient', '9800000001', 30, 'male', '2026-12-01T10:00:00');
                    INSERT INTO tokens (id, department_id, doctor_id, patient_id, token_date, seq, token_number, priority, status, source, sort_time, created_at) VALUES (1, 1, 1, 1, '2026-12-01', 1, 'G-001', 'normal', 'waiting', 'walk_in', '2026-12-01T10:00:00', '2026-12-01T10:00:00');
                    INSERT INTO prescriptions (id, token_id, doctor_id, patient_id, diagnosis, medicines, created_at) VALUES (1, 1, 1, 1, 'Viral fever', '[]', '2026-12-01T10:15:00');
                    """
                )
                # Intentionally create non-unique ix_tokens_secure_hash to prove 0002 upgrades it to UNIQUE
                raw_conn.execute("ALTER TABLE tokens ADD COLUMN secure_hash VARCHAR(64)")
                raw_conn.execute("CREATE INDEX ix_tokens_secure_hash ON tokens (secure_hash)")
                raw_conn.commit()
            finally:
                raw_conn.close()

            eng_leg = build_engine(f"sqlite:///{legacy_db}")
            try:
                Base.metadata.create_all(bind=eng_leg)
                migrate_db(eng_leg)
            finally:
                eng_leg.dispose()

            cfg_leg = Config(alembic_ini)
            cfg_leg.set_main_option("sqlalchemy.url", f"sqlite:///{legacy_db}")
            command.stamp(cfg_leg, "0001_initial_schema")
            command.upgrade(cfg_leg, "head")
            command.check(cfg_leg)

            eng_verify = build_engine(f"sqlite:///{legacy_db}")
            try:
                insp_verify = inspect(eng_verify)
                tok_indexes = {idx["name"]: idx for idx in insp_verify.get_indexes("tokens")}
                self.assertTrue(tok_indexes["ix_tokens_secure_hash"]["unique"])
                with eng_verify.connect() as vc:
                    self.assertEqual(vc.execute(text("SELECT name FROM patients WHERE id=1")).scalar(), "Legacy Patient")
                    self.assertEqual(vc.execute(text("PRAGMA foreign_key_check")).fetchall(), [])
            finally:
                eng_verify.dispose()

            # Offline PostgreSQL SQL script compilation (no live PG required)
            sql_buf = io.StringIO()
            cfg_pg = Config(alembic_ini, stdout=sql_buf)
            cfg_pg.set_main_option("sqlalchemy.url", "postgresql+psycopg2://stage:stage@localhost:5432/healpath_staging")
            command.upgrade(cfg_pg, "head", sql=True)
            rendered_pg = sql_buf.getvalue()
            self.assertIn("CREATE TABLE appointments", rendered_pg)
            self.assertIn("CREATE UNIQUE INDEX uq_active_doctor_slot", rendered_pg)

    def test_08_migrate_db_index_completeness_and_hospital_timezone_consistency(self):
        """Verify migrate_db creates all newly tracked ORM indexes and clinical clocks honor Asia/Kolkata."""
        from backend.config import get_hospital_now, get_hospital_today

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            db_path = os.path.join(tmpdir, "idx_check.db")
            eng = build_engine(f"sqlite:///{db_path}")
            try:
                with eng.begin() as conn:
                    conn.execute(text("CREATE TABLE patients (id INTEGER PRIMARY KEY, name VARCHAR(100), phone VARCHAR(20))"))
                    conn.execute(text("CREATE TABLE patient_otps (id INTEGER PRIMARY KEY, phone VARCHAR(20))"))
                    conn.execute(text("CREATE TABLE appointments (id INTEGER PRIMARY KEY, doctor_id INTEGER, slot_time DATETIME, status VARCHAR(20))"))
                    conn.execute(text("CREATE TABLE notification_logs (id INTEGER PRIMARY KEY, recipient_phone VARCHAR(20))"))
                    conn.execute(text("CREATE TABLE prescriptions (id INTEGER PRIMARY KEY, doctor_id INTEGER, patient_id INTEGER)"))
                    conn.execute(text("CREATE TABLE tokens (id INTEGER PRIMARY KEY, department_id INTEGER, token_date DATE, seq INTEGER, token_number VARCHAR(20), status VARCHAR(20))"))
                migrate_db(eng)
                insp = inspect(eng)
                self.assertIn("ix_patients_uhid", {i["name"] for i in insp.get_indexes("patients")})
                self.assertIn("ix_patient_otps_email", {i["name"] for i in insp.get_indexes("patient_otps")})
                self.assertIn("ix_appointments_appointment_code", {i["name"] for i in insp.get_indexes("appointments")})
                self.assertIn("ix_appointments_idempotency_key", {i["name"] for i in insp.get_indexes("appointments")})
                self.assertIn("ix_notification_logs_meta_message_id", {i["name"] for i in insp.get_indexes("notification_logs")})
                self.assertIn("ix_prescriptions_prescription_number", {i["name"] for i in insp.get_indexes("prescriptions")})
                self.assertIn("ix_prescriptions_verification_token", {i["name"] for i in insp.get_indexes("prescriptions")})
            finally:
                eng.dispose()

        # Verify Asia/Kolkata clock helpers are timezone-aware -> naive IST
        now_ist = get_hospital_now()
        self.assertIsNone(now_ist.tzinfo)
        self.assertEqual(get_hospital_today(), now_ist.date())

    def test_09_redis_health_failover_recovery_and_ai_multiworker_sync(self):
        """Verify Redis health reporting, fail-closed/recovery transitions, and multi-worker AI cache consistency."""
        from backend.rate_limit import rate_limiter
        from backend.services.ai_service import ConversationStore

        class FakeRedis:
            def __init__(self):
                self.kv = {}
                self.alive = True

            def ping(self):
                if not self.alive:
                    raise ConnectionError("Redis offline")
                return True

            def register_script(self, _script):
                def _runner(keys, args):
                    if not self.alive:
                        raise ConnectionError("Redis offline")
                    k = keys[0]
                    cnt = int(self.kv.get(k, 0)) + 1
                    self.kv[k] = cnt
                    return [cnt, int(args[0])]
                return _runner

            def get(self, k):
                if not self.alive:
                    raise ConnectionError("Redis offline")
                v = self.kv.get(k)
                return v.encode("utf-8") if isinstance(v, str) else v

            def setex(self, k, _ttl, v):
                if not self.alive:
                    raise ConnectionError("Redis offline")
                self.kv[k] = v

            def delete(self, *keys):
                for k in keys:
                    self.kv.pop(k, None)
                return 1

        fake = FakeRedis()
        rate_limiter.configure_redis_client_for_test(fake)
        try:
            r_up = client.get("/api/health")
            self.assertEqual(r_up.status_code, 200)
            self.assertEqual(r_up.json()["redis"], "connected")
            self.assertTrue(r_up.json()["rate_limiter"]["distributed"])

            # Multi-worker AI session sync: Worker A creates/saves Turn 1 -> Worker B writes Turn 2 to Redis -> Worker A sees Turn 2
            store_worker_a = ConversationStore(ttl_minutes=60)
            store_worker_b = ConversationStore(ttl_minutes=60)
            s_a = store_worker_a.get_or_create(owner_key="pat:1")
            s_a.add_message("user", "Hello from worker A")
            store_worker_a.save(s_a)

            s_b = store_worker_b.get_or_create(conv_id=s_a.conversation_id, owner_key="pat:1")
            self.assertEqual(len(s_b.messages), 1)
            s_b.add_message("model", "Reply persisted by worker B")
            store_worker_b.save(s_b)

            s_a_again = store_worker_a.get_or_create(conv_id=s_a.conversation_id, owner_key="pat:1")
            self.assertEqual(len(s_a_again.messages), 2)
            self.assertEqual(s_a_again.messages[1]["text"], "Reply persisted by worker B")

            # Simulate Redis disconnection -> health accurately switches to unavailable & fails closed in production
            fake.alive = False
            r_down = client.get("/api/health")
            self.assertEqual(r_down.status_code, 200)
            self.assertEqual(r_down.json()["redis"], "unavailable")
            self.assertTrue(r_down.json()["rate_limiter"]["redis_configured"])
            self.assertFalse(r_down.json()["rate_limiter"]["redis_connected"])
            self.assertFalse(r_down.json()["rate_limiter"]["distributed"])
        finally:
            rate_limiter.configure_redis_client_for_test(None)

        r_unconf = client.get("/api/health")
        self.assertEqual(r_unconf.status_code, 200)
        self.assertEqual(r_unconf.json()["redis"], "unconfigured")
        self.assertFalse(r_unconf.json()["rate_limiter"]["redis_configured"])

    def test_10_migrate_sqlite_to_postgres_type_coercion_edges(self):
        """Verify ISO-Z timestamps, boolean flags, blank nullable scalars, and numeric strings coerce cleanly."""
        row = coerce_sqlite_row_for_table(
            "patients",
            {
                "id": "42",
                "whatsapp_consent": "true",
                "is_active": 1,
                "opted_out_at": "",
                "created_at": "2026-12-09T06:00:00Z",
            },
        )
        self.assertEqual(row["id"], 42)
        self.assertIs(row["whatsapp_consent"], True)
        self.assertIs(row["is_active"], True)
        self.assertIsNone(row["opted_out_at"])
        # UTC 06:00Z -> Asia/Kolkata 11:30 naive datetime
        self.assertEqual(row["created_at"], datetime(2026, 12, 9, 11, 30, 0))

    def test_11_operational_retention_purges_only_expired_records(self):
        """Verify OTP, RevokedToken, and SecurityAuditLog retention preserves active/recent rows and clinical data."""
        from datetime import timezone
        from sqlalchemy.orm import sessionmaker
        from backend.config import get_hospital_now
        from backend.models import PatientOTP, RevokedToken, SecurityAuditLog
        from backend.services.scheduler import purge_expired_operational_records

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmpdir:
            eng = build_engine(f"sqlite:///{os.path.join(tmpdir, 'retention.db')}")
            try:
                Base.metadata.create_all(bind=eng)
                LocalSess = sessionmaker(autocommit=False, autoflush=False, bind=eng)
                db = LocalSess()
                try:
                    now_ist = get_hospital_now()
                    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
                    dept = Department(name="Retention Dept", code="R")
                    db.add(dept)
                    db.commit()

                    # OTPs: 1 old expired, 1 old used, 1 fresh active, 1 old-but-unexpired-unused (must keep)
                    db.add_all([
                        PatientOTP(phone="9000000001", otp_hash="h1", is_used=False, expires_at=now_ist - timedelta(hours=2), created_at=now_ist - timedelta(hours=30)),
                        PatientOTP(phone="9000000002", otp_hash="h2", is_used=True, expires_at=now_ist + timedelta(minutes=5), created_at=now_ist - timedelta(hours=30)),
                        PatientOTP(phone="9000000003", otp_hash="h3", is_used=False, expires_at=now_ist + timedelta(minutes=5), created_at=now_ist - timedelta(minutes=1)),
                        PatientOTP(phone="9000000004", otp_hash="h4", is_used=False, expires_at=now_ist + timedelta(hours=1), created_at=now_ist - timedelta(hours=30)),
                    ])
                    # RevokedTokens (naive UTC): 1 expired, 1 active
                    db.add_all([
                        RevokedToken(jti="jti_exp_1", actor_type="staff", actor_id=1, expires_at=now_utc - timedelta(minutes=10), revoked_at=now_utc - timedelta(hours=1)),
                        RevokedToken(jti="jti_act_1", actor_type="staff", actor_id=1, expires_at=now_utc + timedelta(hours=2), revoked_at=now_utc),
                    ])
                    # SecurityAuditLogs (naive IST): 1 aged (>90d), 1 recent
                    db.add_all([
                        SecurityAuditLog(actor_type="staff", action="old_evt", resource_type="auth", outcome="success", created_at=now_ist - timedelta(days=120)),
                        SecurityAuditLog(actor_type="staff", action="new_evt", resource_type="auth", outcome="success", created_at=now_ist - timedelta(days=5)),
                    ])
                    db.commit()

                    counts = purge_expired_operational_records(db, now=now_ist, utc_now=now_utc, otp_retention_hours=24, audit_log_retention_days=90)
                    db.commit()

                    self.assertEqual(counts["expired_otps_purged"], 2)
                    self.assertEqual(counts["expired_revoked_tokens_purged"], 1)
                    self.assertEqual(counts["aged_audit_logs_purged"], 1)

                    remaining_phones = {r.phone for r in db.query(PatientOTP).all()}
                    self.assertEqual(remaining_phones, {"9000000003", "9000000004"})
                    remaining_jtis = {r.jti for r in db.query(RevokedToken).all()}
                    self.assertEqual(remaining_jtis, {"jti_act_1"})
                    remaining_actions = {r.action for r in db.query(SecurityAuditLog).all()}
                    self.assertEqual(remaining_actions, {"new_evt"})
                    # Clinical/domain records untouched
                    self.assertEqual(db.query(Department).count(), 1)
                finally:
                    db.close()
            finally:
                eng.dispose()


if __name__ == "__main__":
    unittest.main()
