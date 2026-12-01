import os
import logging
from sqlalchemy import create_engine, inspect, text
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
        return create_engine(
            database_url,
            connect_args={"check_same_thread": False},
        )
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
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "patient_otps",
            _cols("patient_otps"),
            [
                ("email", "email VARCHAR(120)", "IF NOT EXISTS email VARCHAR(120)"),
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "tokens",
            _cols("tokens"),
            [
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
            ],
        )

        _ensure_additive_columns(
            conn,
            dialect,
            "notification_logs",
            _cols("notification_logs"),
            [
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
                ("doctor_notes", "doctor_notes TEXT", "IF NOT EXISTS doctor_notes TEXT"),
                ("reviewed_by_doctor_name", "reviewed_by_doctor_name VARCHAR(100)", "IF NOT EXISTS reviewed_by_doctor_name VARCHAR(100)"),
                ("reviewed_at", "reviewed_at DATETIME", "IF NOT EXISTS reviewed_at TIMESTAMP"),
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
                ("note", "note VARCHAR(300)", "IF NOT EXISTS note VARCHAR(300)"),
                ("acted_by_username", "acted_by_username VARCHAR(60)", "IF NOT EXISTS acted_by_username VARCHAR(60)"),
            ],
        )

        conn.commit()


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
