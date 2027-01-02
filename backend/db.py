import os
import logging
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker

import backend.config as app_config

logger = logging.getLogger("healpath.db")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "queuecare.db")


def normalize_database_url(raw_url: str | None) -> str:
    """Normalize Render/Heroku postgres:// and postgresql:// URLs to postgresql+psycopg2://."""
    url = (raw_url or "").strip()
    if not url:
        return f"sqlite:///{DB_PATH}"
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg2://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg2://", 1)
    # Validate syntax safely without logging embedded credentials
    make_url(url)
    return url


def build_engine(database_url: str):
    """Build SQLAlchemy Engine tailored for SQLite dev or pooled Cloud PostgreSQL."""
    if database_url.startswith("sqlite"):
        eng = create_engine(
            database_url,
            connect_args={"check_same_thread": False},
        )

        @event.listens_for(eng, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            try:
                cursor.execute("PRAGMA foreign_keys=ON")
                cursor.execute("PRAGMA journal_mode=WAL")
                cursor.execute("PRAGMA busy_timeout=5000")
            finally:
                cursor.close()

        return eng
    return create_engine(
        database_url,
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=app_config.DB_POOL_SIZE,
        max_overflow=app_config.DB_MAX_OVERFLOW,
    )


DATABASE_URL = normalize_database_url(os.getenv("DATABASE_URL"))
engine = build_engine(DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def check_db_connection(eng=engine) -> tuple[bool, str]:
    """Perform a read-only database connectivity check without exposing URL secrets."""
    try:
        with eng.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True, eng.dialect.name
    except Exception as exc:
        logger.error("Database connectivity check failed (%s): %s", eng.dialect.name, type(exc).__name__)
        return False, eng.dialect.name


def _ensure_additive_columns(conn, dialect: str, table_name: str, existing_cols: set[str], columns_spec: list[tuple[str, str, str]]) -> None:
    """Safely append missing additive columns on existing tables (never drops or overwrites data)."""
    if not existing_cols:
        return
    for col_name, sqlite_ddl, pg_ddl in columns_spec:
        if col_name not in existing_cols:
            ddl = sqlite_ddl if dialect == "sqlite" else pg_ddl
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {ddl}"))


def migrate_db(eng):
    """Non-destructive schema evolution compatible with both SQLite and PostgreSQL."""
    dialect = eng.dialect.name
    inspector = inspect(eng)

    with eng.connect() as conn:
        def _cols(tbl: str) -> set[str]:
            if not inspector.has_table(tbl):
                return set()
            return {c["name"] for c in inspector.get_columns(tbl)}

        _ensure_additive_columns(
            conn,
            dialect,
            "doctors",
            _cols("doctors"),
            [
                ("shift_start", "shift_start VARCHAR(10) DEFAULT '09:00'", "IF NOT EXISTS shift_start VARCHAR(10) DEFAULT '09:00'"),
                ("shift_end", "shift_end VARCHAR(10) DEFAULT '17:00'", "IF NOT EXISTS shift_end VARCHAR(10) DEFAULT '17:00'"),
                ("break_start", "break_start VARCHAR(10) DEFAULT '13:00'", "IF NOT EXISTS break_start VARCHAR(10) DEFAULT '13:00'"),
                ("break_end", "break_end VARCHAR(10) DEFAULT '14:00'", "IF NOT EXISTS break_end VARCHAR(10) DEFAULT '14:00'"),
                ("duty_status", "duty_status VARCHAR(20) DEFAULT 'available'", "IF NOT EXISTS duty_status VARCHAR(20) DEFAULT 'available'"),
                ("registration_number", "registration_number VARCHAR(50) DEFAULT 'MMC-2015/08/4120'", "IF NOT EXISTS registration_number VARCHAR(50) DEFAULT 'MMC-2015/08/4120'"),
                ("qualification", "qualification VARCHAR(100) DEFAULT 'MBBS, MD'", "IF NOT EXISTS qualification VARCHAR(100) DEFAULT 'MBBS, MD'"),
                ("image_url", "image_url VARCHAR(255)", "IF NOT EXISTS image_url VARCHAR(255)"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "users",
            _cols("users"),
            [
                ("session_version", "session_version INTEGER DEFAULT 1 NOT NULL", "IF NOT EXISTS session_version INTEGER DEFAULT 1 NOT NULL"),
                ("is_active", "is_active BOOLEAN DEFAULT 1 NOT NULL", "IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE NOT NULL"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "patients",
            _cols("patients"),
            [
                ("email", "email VARCHAR(120)", "IF NOT EXISTS email VARCHAR(120)"),
                ("uhid", "uhid VARCHAR(30)", "IF NOT EXISTS uhid VARCHAR(30)"),
                ("blood_group", "blood_group VARCHAR(10)", "IF NOT EXISTS blood_group VARCHAR(10)"),
                ("allergies", "allergies VARCHAR(200)", "IF NOT EXISTS allergies VARCHAR(200)"),
                ("medical_history", "medical_history TEXT", "IF NOT EXISTS medical_history TEXT"),
                ("whatsapp_consent", "whatsapp_consent BOOLEAN DEFAULT 1", "IF NOT EXISTS whatsapp_consent BOOLEAN DEFAULT TRUE"),
                ("opted_out_at", "opted_out_at DATETIME", "IF NOT EXISTS opted_out_at TIMESTAMP"),
                ("session_version", "session_version INTEGER DEFAULT 1 NOT NULL", "IF NOT EXISTS session_version INTEGER DEFAULT 1 NOT NULL"),
                ("is_active", "is_active BOOLEAN DEFAULT 1 NOT NULL", "IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE NOT NULL"),
                ("abha_number", "abha_number VARCHAR(20)", "IF NOT EXISTS abha_number VARCHAR(20)"),
                ("abha_address", "abha_address VARCHAR(80)", "IF NOT EXISTS abha_address VARCHAR(80)"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "patient_otps",
            _cols("patient_otps"),
            [
                ("email", "email VARCHAR(120)", "IF NOT EXISTS email VARCHAR(120)"),
                ("request_ip", "request_ip VARCHAR(64)", "IF NOT EXISTS request_ip VARCHAR(64)"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "tokens",
            _cols("tokens"),
            [
                ("near_notified", "near_notified BOOLEAN DEFAULT 0 NOT NULL", "IF NOT EXISTS near_notified BOOLEAN DEFAULT FALSE NOT NULL"),
                ("secure_hash", "secure_hash VARCHAR(64)", "IF NOT EXISTS secure_hash VARCHAR(64)"),
                ("emergency_reason", "emergency_reason VARCHAR(300)", "IF NOT EXISTS emergency_reason VARCHAR(300)"),
                ("emergency_flagged_by", "emergency_flagged_by VARCHAR(100)", "IF NOT EXISTS emergency_flagged_by VARCHAR(100)"),
                ("emergency_verified_by", "emergency_verified_by VARCHAR(100)", "IF NOT EXISTS emergency_verified_by VARCHAR(100)"),
                ("emergency_flagged_at", "emergency_flagged_at DATETIME", "IF NOT EXISTS emergency_flagged_at TIMESTAMP"),
                ("idempotency_key", "idempotency_key VARCHAR(64)", "IF NOT EXISTS idempotency_key VARCHAR(64)"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "appointments",
            _cols("appointments"),
            [
                ("appointment_code", "appointment_code VARCHAR(30)", "IF NOT EXISTS appointment_code VARCHAR(30)"),
                ("notes", "notes VARCHAR(300)", "IF NOT EXISTS notes VARCHAR(300)"),
                ("source", "source VARCHAR(20) DEFAULT 'online'", "IF NOT EXISTS source VARCHAR(20) DEFAULT 'online'"),
                ("payment_status", "payment_status VARCHAR(20) DEFAULT 'free'", "IF NOT EXISTS payment_status VARCHAR(20) DEFAULT 'free'"),
                ("cancellation_reason", "cancellation_reason VARCHAR(200)", "IF NOT EXISTS cancellation_reason VARCHAR(200)"),
                ("idempotency_key", "idempotency_key VARCHAR(64)", "IF NOT EXISTS idempotency_key VARCHAR(64)"),
                ("hold_expires_at", "hold_expires_at DATETIME", "IF NOT EXISTS hold_expires_at TIMESTAMP"),
                ("hold_token", "hold_token VARCHAR(64)", "IF NOT EXISTS hold_token VARCHAR(64)"),
                ("razorpay_order_id", "razorpay_order_id VARCHAR(80)", "IF NOT EXISTS razorpay_order_id VARCHAR(80)"),
                ("razorpay_payment_id", "razorpay_payment_id VARCHAR(80)", "IF NOT EXISTS razorpay_payment_id VARCHAR(80)"),
                ("payment_amount", "payment_amount NUMERIC(12, 2)", "IF NOT EXISTS payment_amount NUMERIC(12, 2)"),
                ("paid_at", "paid_at DATETIME", "IF NOT EXISTS paid_at TIMESTAMP"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "doctors",
            _cols("doctors"),
            [
                ("consultation_fee", "consultation_fee NUMERIC(12, 2) DEFAULT 500.0", "IF NOT EXISTS consultation_fee NUMERIC(12, 2) DEFAULT 500.0"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "notification_logs",
            _cols("notification_logs"),
            [
                ("reference_type", "reference_type VARCHAR(20)", "IF NOT EXISTS reference_type VARCHAR(20)"),
                ("reference_id", "reference_id INTEGER", "IF NOT EXISTS reference_id INTEGER"),
                ("error_detail", "error_detail TEXT", "IF NOT EXISTS error_detail TEXT"),
                ("meta_message_id", "meta_message_id VARCHAR(100)", "IF NOT EXISTS meta_message_id VARCHAR(100)"),
                ("delivery_status", "delivery_status VARCHAR(30) DEFAULT 'sent'", "IF NOT EXISTS delivery_status VARCHAR(30) DEFAULT 'sent'"),
                ("delivered_at", "delivered_at DATETIME", "IF NOT EXISTS delivered_at TIMESTAMP"),
                ("read_at", "read_at DATETIME", "IF NOT EXISTS read_at TIMESTAMP"),
                ("is_opted_out", "is_opted_out BOOLEAN DEFAULT 0", "IF NOT EXISTS is_opted_out BOOLEAN DEFAULT FALSE"),
                ("language", "language VARCHAR(10) DEFAULT 'en'", "IF NOT EXISTS language VARCHAR(10) DEFAULT 'en'"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "prescriptions",
            _cols("prescriptions"),
            [
                ("appointment_id", "appointment_id INTEGER", "IF NOT EXISTS appointment_id INTEGER"),
                ("tests_recommended", "tests_recommended TEXT", "IF NOT EXISTS tests_recommended TEXT"),
                ("follow_up_date", "follow_up_date DATE", "IF NOT EXISTS follow_up_date DATE"),
                ("status", "status VARCHAR(20) DEFAULT 'active' NOT NULL", "IF NOT EXISTS status VARCHAR(20) DEFAULT 'active' NOT NULL"),
                ("prescription_number", "prescription_number VARCHAR(30)", "IF NOT EXISTS prescription_number VARCHAR(30)"),
                ("verification_token", "verification_token VARCHAR(64)", "IF NOT EXISTS verification_token VARCHAR(64)"),
                ("is_signed", "is_signed BOOLEAN DEFAULT 1", "IF NOT EXISTS is_signed BOOLEAN DEFAULT TRUE"),
                ("signed_at", "signed_at DATETIME", "IF NOT EXISTS signed_at TIMESTAMP"),
                ("signature_hash", "signature_hash VARCHAR(64)", "IF NOT EXISTS signature_hash VARCHAR(64)"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "lab_reports",
            _cols("lab_reports"),
            [
                ("reviewed_by_doctor_id", "reviewed_by_doctor_id INTEGER", "IF NOT EXISTS reviewed_by_doctor_id INTEGER"),
                ("doctor_notes", "doctor_notes TEXT", "IF NOT EXISTS doctor_notes TEXT"),
                ("reviewed_by_doctor_name", "reviewed_by_doctor_name VARCHAR(100)", "IF NOT EXISTS reviewed_by_doctor_name VARCHAR(100)"),
                ("reviewed_at", "reviewed_at DATETIME", "IF NOT EXISTS reviewed_at TIMESTAMP"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "appointments",
            _cols("appointments"),
            [
                ("family_member_id", "family_member_id INTEGER", "IF NOT EXISTS family_member_id INTEGER"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "billing_invoices",
            _cols("billing_invoices"),
            [
                ("insurance_provider", "insurance_provider VARCHAR(120)", "IF NOT EXISTS insurance_provider VARCHAR(120)"),
                ("insurance_claim_id", "insurance_claim_id VARCHAR(80)", "IF NOT EXISTS insurance_claim_id VARCHAR(80)"),
                ("collected_by_username", "collected_by_username VARCHAR(60)", "IF NOT EXISTS collected_by_username VARCHAR(60)"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "hospital_expenses",
            _cols("hospital_expenses"),
            [
                ("vendor_name", "vendor_name VARCHAR(120)", "IF NOT EXISTS vendor_name VARCHAR(120)"),
                ("recorded_by_username", "recorded_by_username VARCHAR(60)", "IF NOT EXISTS recorded_by_username VARCHAR(60)"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "command_alert_states",
            _cols("command_alert_states"),
            [
                ("is_custom", "is_custom BOOLEAN DEFAULT 0 NOT NULL", "IF NOT EXISTS is_custom BOOLEAN DEFAULT FALSE NOT NULL"),
                ("severity", "severity VARCHAR(20) DEFAULT 'warning' NOT NULL", "IF NOT EXISTS severity VARCHAR(20) DEFAULT 'warning' NOT NULL"),
                ("category", "category VARCHAR(40) DEFAULT 'emergency' NOT NULL", "IF NOT EXISTS category VARCHAR(40) DEFAULT 'emergency' NOT NULL"),
                ("title", "title VARCHAR(180)", "IF NOT EXISTS title VARCHAR(180)"),
                ("description", "description VARCHAR(350)", "IF NOT EXISTS description VARCHAR(350)"),
                ("note", "note VARCHAR(300)", "IF NOT EXISTS note VARCHAR(300)"),
                ("acted_by_username", "acted_by_username VARCHAR(60)", "IF NOT EXISTS acted_by_username VARCHAR(60)"),
                ("acted_by_role", "acted_by_role VARCHAR(20)", "IF NOT EXISTS acted_by_role VARCHAR(20)"),
                ("acted_at", "acted_at DATETIME", "IF NOT EXISTS acted_at TIMESTAMP"),
            ],
        )

        # Refresh schema inspector after additive ALTER TABLEs before creating indexes
        fresh_insp = inspect(conn)

        def _fresh_cols(tbl: str) -> set[str]:
            if not fresh_insp.has_table(tbl):
                return set()
            return {c["name"] for c in fresh_insp.get_columns(tbl)}

        index_specs = [
            ("patients", {"email"}, "CREATE INDEX IF NOT EXISTS ix_patients_email ON patients (email)"),
            ("patient_otps", {"email"}, "CREATE INDEX IF NOT EXISTS ix_patient_otps_email ON patient_otps (email)"),
            ("tokens", {"department_id", "token_date"}, "CREATE INDEX IF NOT EXISTS ix_tokens_dept_date ON tokens (department_id, token_date)"),
            ("tokens", {"department_id", "status"}, "CREATE INDEX IF NOT EXISTS ix_tokens_dept_status ON tokens (department_id, status)"),
            ("tokens", {"idempotency_key"}, "CREATE INDEX IF NOT EXISTS ix_tokens_idempotency_key ON tokens (idempotency_key)"),
            ("appointments", {"doctor_id", "slot_time"}, "CREATE INDEX IF NOT EXISTS ix_appointments_doctor_slot ON appointments (doctor_id, slot_time)"),
            ("appointments", {"idempotency_key"}, "CREATE INDEX IF NOT EXISTS ix_appointments_idempotency_key ON appointments (idempotency_key)"),
            ("appointments", {"hold_expires_at"}, "CREATE INDEX IF NOT EXISTS ix_appointments_hold_expires_at ON appointments (hold_expires_at)"),
            ("appointments", {"razorpay_order_id"}, "CREATE INDEX IF NOT EXISTS ix_appointments_razorpay_order_id ON appointments (razorpay_order_id)"),
            ("appointments", {"razorpay_payment_id"}, "CREATE INDEX IF NOT EXISTS ix_appointments_razorpay_payment_id ON appointments (razorpay_payment_id)"),
            ("appointments", {"family_member_id"}, "CREATE INDEX IF NOT EXISTS ix_appointments_family_member_id ON appointments (family_member_id)"),
            ("family_members", {"owner_patient_id"}, "CREATE INDEX IF NOT EXISTS ix_family_members_owner_patient_id ON family_members (owner_patient_id)"),
            ("medicine_reminders", {"patient_id"}, "CREATE INDEX IF NOT EXISTS ix_medicine_reminders_patient_id ON medicine_reminders (patient_id)"),
            ("medicine_reminders", {"prescription_id"}, "CREATE INDEX IF NOT EXISTS ix_medicine_reminders_prescription_id ON medicine_reminders (prescription_id)"),
            ("medicine_reminders", {"is_active"}, "CREATE INDEX IF NOT EXISTS ix_medicine_reminders_is_active ON medicine_reminders (is_active)"),
            ("opd_broadcasts", {"is_active"}, "CREATE INDEX IF NOT EXISTS ix_opd_broadcasts_is_active ON opd_broadcasts (is_active)"),
            ("opd_broadcasts", {"expires_at"}, "CREATE INDEX IF NOT EXISTS ix_opd_broadcasts_expires_at ON opd_broadcasts (expires_at)"),
            ("opd_broadcasts", {"department_id"}, "CREATE INDEX IF NOT EXISTS ix_opd_broadcasts_department_id ON opd_broadcasts (department_id)"),
            ("opd_broadcasts", {"doctor_id"}, "CREATE INDEX IF NOT EXISTS ix_opd_broadcasts_doctor_id ON opd_broadcasts (doctor_id)"),
            ("rx_templates", {"doctor_id"}, "CREATE INDEX IF NOT EXISTS ix_rx_templates_doctor_id ON rx_templates (doctor_id)"),
            ("rx_templates", {"is_active"}, "CREATE INDEX IF NOT EXISTS ix_rx_templates_is_active ON rx_templates (is_active)"),
            ("hospital_wards", {"ward_type"}, "CREATE INDEX IF NOT EXISTS ix_hospital_wards_ward_type ON hospital_wards (ward_type)"),
            ("hospital_wards", {"floor_level"}, "CREATE INDEX IF NOT EXISTS ix_hospital_wards_floor_level ON hospital_wards (floor_level)"),
            ("hospital_wards", {"is_active"}, "CREATE INDEX IF NOT EXISTS ix_hospital_wards_is_active ON hospital_wards (is_active)"),
            ("lab_test_catalog", {"category"}, "CREATE INDEX IF NOT EXISTS ix_lab_test_catalog_category ON lab_test_catalog (category)"),
            ("lab_test_catalog", {"is_active"}, "CREATE INDEX IF NOT EXISTS ix_lab_test_catalog_is_active ON lab_test_catalog (is_active)"),
            ("lab_bookings", {"patient_id"}, "CREATE INDEX IF NOT EXISTS ix_lab_bookings_patient_id ON lab_bookings (patient_id)"),
            ("lab_bookings", {"family_member_id"}, "CREATE INDEX IF NOT EXISTS ix_lab_bookings_family_member_id ON lab_bookings (family_member_id)"),
            ("lab_bookings", {"preferred_date"}, "CREATE INDEX IF NOT EXISTS ix_lab_bookings_preferred_date ON lab_bookings (preferred_date)"),
            ("lab_bookings", {"status"}, "CREATE INDEX IF NOT EXISTS ix_lab_bookings_status ON lab_bookings (status)"),
            ("pharmacy_tokens", {"token_date"}, "CREATE INDEX IF NOT EXISTS ix_pharmacy_tokens_token_date ON pharmacy_tokens (token_date)"),
            ("pharmacy_tokens", {"patient_id"}, "CREATE INDEX IF NOT EXISTS ix_pharmacy_tokens_patient_id ON pharmacy_tokens (patient_id)"),
            ("pharmacy_tokens", {"prescription_id"}, "CREATE INDEX IF NOT EXISTS ix_pharmacy_tokens_prescription_id ON pharmacy_tokens (prescription_id)"),
            ("pharmacy_tokens", {"status"}, "CREATE INDEX IF NOT EXISTS ix_pharmacy_tokens_status ON pharmacy_tokens (status)"),
            ("insurance_preauth_requests", {"patient_id"}, "CREATE INDEX IF NOT EXISTS ix_insurance_preauth_requests_patient_id ON insurance_preauth_requests (patient_id)"),
            ("insurance_preauth_requests", {"family_member_id"}, "CREATE INDEX IF NOT EXISTS ix_insurance_preauth_requests_family_member_id ON insurance_preauth_requests (family_member_id)"),
            ("insurance_preauth_requests", {"preferred_admission_date"}, "CREATE INDEX IF NOT EXISTS ix_insurance_preauth_requests_preferred_admission_date ON insurance_preauth_requests (preferred_admission_date)"),
            ("insurance_preauth_requests", {"status"}, "CREATE INDEX IF NOT EXISTS ix_insurance_preauth_requests_status ON insurance_preauth_requests (status)"),
            ("ambulances", {"vehicle_type"}, "CREATE INDEX IF NOT EXISTS ix_ambulances_vehicle_type ON ambulances (vehicle_type)"),
            ("ambulances", {"status"}, "CREATE INDEX IF NOT EXISTS ix_ambulances_status ON ambulances (status)"),
            ("ambulances", {"is_active"}, "CREATE INDEX IF NOT EXISTS ix_ambulances_is_active ON ambulances (is_active)"),
            ("ambulance_dispatches", {"patient_id"}, "CREATE INDEX IF NOT EXISTS ix_ambulance_dispatches_patient_id ON ambulance_dispatches (patient_id)"),
            ("ambulance_dispatches", {"assigned_ambulance_id"}, "CREATE INDEX IF NOT EXISTS ix_ambulance_dispatches_assigned_ambulance_id ON ambulance_dispatches (assigned_ambulance_id)"),
            ("ambulance_dispatches", {"status"}, "CREATE INDEX IF NOT EXISTS ix_ambulance_dispatches_status ON ambulance_dispatches (status)"),
            ("notification_logs", {"meta_message_id"}, "CREATE INDEX IF NOT EXISTS ix_notification_logs_meta_message_id ON notification_logs (meta_message_id)"),
        ]
        for tbl_name, req_cols, ddl in index_specs:
            if req_cols <= _fresh_cols(tbl_name):
                conn.execute(text(ddl))
        conn.commit()

        unique_index_specs = [
            (
                "patients",
                {"uhid"},
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_patients_uhid ON patients (uhid)",
                "ix_patients_uhid",
            ),
            (
                "tokens",
                {"secure_hash"},
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_tokens_secure_hash ON tokens (secure_hash)",
                "ix_tokens_secure_hash",
            ),
            (
                "prescriptions",
                {"prescription_number"},
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_prescriptions_prescription_number ON prescriptions (prescription_number)",
                "ix_prescriptions_prescription_number",
            ),
            (
                "prescriptions",
                {"verification_token"},
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_prescriptions_verification_token ON prescriptions (verification_token)",
                "ix_prescriptions_verification_token",
            ),
            (
                "appointments",
                {"appointment_code"},
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_appointments_appointment_code ON appointments (appointment_code)",
                "ix_appointments_appointment_code",
            ),
            (
                "appointments",
                {"hold_token"},
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_appointments_hold_token ON appointments (hold_token)",
                "ix_appointments_hold_token",
            ),
            (
                "appointments",
                {"doctor_id", "slot_time", "status"},
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_active_doctor_slot "
                "ON appointments (doctor_id, slot_time) "
                "WHERE doctor_id IS NOT NULL AND status IN ('booked', 'checked_in')",
                "uq_active_doctor_slot",
            ),
        ]
        for tbl_name, req_cols, ddl, idx_name in unique_index_specs:
            if req_cols <= _fresh_cols(tbl_name):
                try:
                    existing_indexes = fresh_insp.get_indexes(tbl_name) or []
                    existing_idx = next(
                        (idx for idx in existing_indexes if isinstance(idx, dict) and idx.get("name") == idx_name),
                        None,
                    )
                    if existing_idx is not None and not existing_idx.get("unique"):
                        # Verify zero duplicate values before replacing a legacy non-unique index
                        cols_expr = ", ".join(sorted(req_cols))
                        null_guard = " AND ".join(f"{c} IS NOT NULL" for c in sorted(req_cols))
                        dup_row = conn.execute(
                            text(
                                f"SELECT 1 FROM {tbl_name} WHERE {null_guard} "
                                f"GROUP BY {cols_expr} HAVING COUNT(*) > 1 LIMIT 1"
                            )
                        ).first()
                        if dup_row is not None:
                            logger.warning(
                                "Could not upgrade non-unique %s to UNIQUE (duplicate rows present in %s).",
                                idx_name,
                                tbl_name,
                            )
                            continue
                        conn.execute(text(f"DROP INDEX {idx_name}"))
                    conn.execute(text(ddl))
                    conn.commit()
                except Exception as exc:
                    conn.rollback()
                    logger.warning("Could not enforce %s unique index (clean existing duplicates first): %s", idx_name, exc)


def get_db():
    """Yield a transactional SQLAlchemy session that safely rolls back on unhandled errors."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
