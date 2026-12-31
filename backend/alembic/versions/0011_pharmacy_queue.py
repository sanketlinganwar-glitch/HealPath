"""add_pharmacy_tokens_table

Revision ID: 0011_pharmacy_queue
Revises: 0010_lab_test_booking
Create Date: 2026-12-31 16:30:00.000000

Adds pharmacy_tokens table for hospital pharmacy queue & prescription pickup tracking.
Public display strictly returns token numbers, counters, and statuses (zero PHI).
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0011_pharmacy_queue"
down_revision = "0010_lab_test_booking"
branch_labels = None
depends_on = None


def _create_table_and_indexes() -> None:
    op.create_table(
        "pharmacy_tokens",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("token_date", sa.Date(), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("token_number", sa.String(length=20), nullable=False),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("prescription_id", sa.Integer(), sa.ForeignKey("prescriptions.id"), nullable=True),
        sa.Column("counter_number", sa.String(length=20), nullable=False, server_default="Counter 1"),
        sa.Column("items_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("priority", sa.String(length=16), nullable=False, server_default="normal"),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="waiting"),
        sa.Column("notes", sa.String(length=200), nullable=True),
        sa.Column("ready_at", sa.DateTime(), nullable=True),
        sa.Column("dispensed_at", sa.DateTime(), nullable=True),
        sa.Column("updated_by_role", sa.String(length=20), nullable=False, server_default="patient"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("token_date", "seq", name="uq_pharmacy_tokens_date_seq"),
    )
    op.create_index("ix_pharmacy_tokens_id", "pharmacy_tokens", ["id"])
    op.create_index("ix_pharmacy_tokens_token_date", "pharmacy_tokens", ["token_date"])
    op.create_index("ix_pharmacy_tokens_patient_id", "pharmacy_tokens", ["patient_id"])
    op.create_index("ix_pharmacy_tokens_prescription_id", "pharmacy_tokens", ["prescription_id"])
    op.create_index("ix_pharmacy_tokens_status", "pharmacy_tokens", ["status"])


def upgrade() -> None:
    if context.is_offline_mode():
        _create_table_and_indexes()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("pharmacy_tokens"):
        _create_table_and_indexes()


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_pharmacy_tokens_status", table_name="pharmacy_tokens")
        op.drop_index("ix_pharmacy_tokens_prescription_id", table_name="pharmacy_tokens")
        op.drop_index("ix_pharmacy_tokens_patient_id", table_name="pharmacy_tokens")
        op.drop_index("ix_pharmacy_tokens_token_date", table_name="pharmacy_tokens")
        op.drop_index("ix_pharmacy_tokens_id", table_name="pharmacy_tokens")
        op.drop_table("pharmacy_tokens")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("pharmacy_tokens"):
        op.drop_table("pharmacy_tokens")
