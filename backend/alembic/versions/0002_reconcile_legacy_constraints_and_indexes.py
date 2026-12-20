"""reconcile_legacy_constraints_and_indexes

Revision ID: 0002_reconcile_legacy_schema
Revises: 0001_initial_schema
Create Date: 2026-12-09 12:25:00.000000

Safely converges pre-Alembic legacy SQLite/PostgreSQL databases (created before
Alembic via SQLAlchemy create_all + ALTER TABLE ADD COLUMN) to exact ORM
constraint and index parity without dropping tables or losing clinical rows.
On fresh databases upgraded from 0001_initial_schema, this revision is a fast no-op.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "0002_reconcile_legacy_schema"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


_INDEX_TARGETS = [
    ("departments", "ix_departments_id", ["id"], False),
    ("doctors", "ix_doctors_id", ["id"], False),
    ("patients", "ix_patients_id", ["id"], False),
    ("patients", "ix_patients_phone", ["phone"], False),
    ("patients", "ix_patients_uhid", ["uhid"], True),
    ("patient_otps", "ix_patient_otps_email", ["email"], False),
    ("appointments", "ix_appointments_id", ["id"], False),
    ("appointments", "ix_appointments_appointment_code", ["appointment_code"], True),
    ("appointments", "ix_appointments_idempotency_key", ["idempotency_key"], False),
    ("notification_logs", "ix_notification_logs_id", ["id"], False),
    ("notification_logs", "ix_notification_logs_recipient_phone", ["recipient_phone"], False),
    ("notification_logs", "ix_notification_logs_meta_message_id", ["meta_message_id"], False),
    ("tokens", "ix_tokens_id", ["id"], False),
    ("tokens", "ix_tokens_secure_hash", ["secure_hash"], True),
    ("prescriptions", "ix_prescriptions_id", ["id"], False),
    ("prescriptions", "ix_prescriptions_token_id", ["token_id"], False),
    ("prescriptions", "ix_prescriptions_appointment_id", ["appointment_id"], False),
    ("prescriptions", "ix_prescriptions_prescription_number", ["prescription_number"], True),
    ("prescriptions", "ix_prescriptions_verification_token", ["verification_token"], True),
    ("command_alert_states", "ix_command_alert_states_id", ["id"], False),
    ("command_alert_states", "ix_command_alert_states_alert_key", ["alert_key"], True),
    ("command_alert_states", "ix_command_alert_states_state", ["state"], False),
    ("command_alert_states", "ix_command_alert_states_is_custom", ["is_custom"], False),
]

# Legacy additive columns created via ALTER TABLE without NOT NULL constraints
_NOT_NULL_TARGETS = {
    "appointments": [
        ("source", sa.String(length=20), "'online'", "'online'"),
        ("payment_status", sa.String(length=20), "'free'", "'free'"),
    ],
    "doctors": [
        ("shift_start", sa.String(length=10), "'09:00'", "'09:00'"),
        ("shift_end", sa.String(length=10), "'17:00'", "'17:00'"),
        ("break_start", sa.String(length=10), "'13:00'", "'13:00'"),
        ("break_end", sa.String(length=10), "'14:00'", "'14:00'"),
        ("duty_status", sa.String(length=20), "'available'", "'available'"),
    ],
    "notification_logs": [
        ("delivery_status", sa.String(length=30), "'sent'", "'sent'"),
        ("is_opted_out", sa.Boolean(), "0", "FALSE"),
        ("language", sa.String(length=10), "'en'", "'en'"),
    ],
    "patients": [
        ("whatsapp_consent", sa.Boolean(), "1", "TRUE"),
    ],
    "prescriptions": [
        ("is_signed", sa.Boolean(), "1", "TRUE"),
        ("signed_at", sa.DateTime(), "CURRENT_TIMESTAMP", "NOW()"),
    ],
    "command_alert_states": [
        ("acted_at", sa.DateTime(), "CURRENT_TIMESTAMP", "NOW()"),
    ],
}


def upgrade() -> None:
    if context.is_offline_mode():
        # Offline DDL mode generates fresh schema SQL via 0001_initial_schema; runtime inspection is online-only.
        return
    bind = op.get_bind()
    insp = sa.inspect(bind)
    is_sqlite = bind.dialect.name == "sqlite"

    # 1. Align indexes & unique indexes (non-destructive)
    for table_name, index_name, columns, should_be_unique in _INDEX_TARGETS:
        if not insp.has_table(table_name):
            continue
        existing = {idx["name"]: idx for idx in insp.get_indexes(table_name)}
        if index_name in existing:
            cur_unique = bool(existing[index_name].get("unique"))
            if cur_unique == should_be_unique:
                continue
            op.drop_index(index_name, table_name=table_name)
        op.create_index(index_name, table_name, columns, unique=should_be_unique)

    # 2. Enforce NOT NULL on legacy additive columns via safe backfill + batch alter
    for table_name, col_specs in _NOT_NULL_TARGETS.items():
        if not insp.has_table(table_name):
            continue
        cols_by_name = {c["name"]: c for c in insp.get_columns(table_name)}
        needs_update = []
        for col_name, col_type, sqlite_fill, pg_fill in col_specs:
            info = cols_by_name.get(col_name)
            if info and info.get("nullable", True):
                needs_update.append((col_name, col_type, sqlite_fill if is_sqlite else pg_fill))

        if not needs_update:
            continue

        for col_name, _col_type, fill_expr in needs_update:
            op.execute(sa.text(f"UPDATE {table_name} SET {col_name} = {fill_expr} WHERE {col_name} IS NULL"))

        with op.batch_alter_table(table_name, schema=None) as batch_op:
            for col_name, col_type, _fill_expr in needs_update:
                batch_op.alter_column(col_name, existing_type=col_type, nullable=False)

    # Re-ensure partial unique index on appointments in case batch table recreation ran
    if is_sqlite and insp.has_table("appointments"):
        op.execute(
            sa.text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_active_doctor_slot "
                "ON appointments (doctor_id, slot_time) "
                "WHERE doctor_id IS NOT NULL AND status IN ('booked', 'checked_in')"
            )
        )
        fk_violations = bind.execute(sa.text("PRAGMA foreign_key_check")).fetchall()
        if fk_violations:
            raise RuntimeError(f"Foreign key violations detected after migration: {fk_violations}")


def downgrade() -> None:
    # Intentionally non-destructive: loosening NOT NULL or dropping unique constraints
    # could admit invalid/duplicate clinical data; baseline rollback occurs via 0001_initial_schema.
    pass
