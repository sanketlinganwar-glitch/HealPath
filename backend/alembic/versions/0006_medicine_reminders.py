"""add_medicine_reminders_table

Revision ID: 0006_medicine_reminders
Revises: 0005_family_profiles
Create Date: 2026-12-30 19:00:00.000000

Adds the standalone medicine_reminders table for patient dose schedules and
per-slot daily adherence logs without mutating HMAC-signed prescriptions.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0006_medicine_reminders"
down_revision = "0005_family_profiles"
branch_labels = None
depends_on = None


def _create_table_and_indexes() -> None:
    op.create_table(
        "medicine_reminders",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("prescription_id", sa.Integer(), sa.ForeignKey("prescriptions.id"), nullable=True),
        sa.Column("medicine_name", sa.String(length=120), nullable=False),
        sa.Column("dosage", sa.String(length=60), nullable=True),
        sa.Column("frequency_label", sa.String(length=60), nullable=True),
        sa.Column("times_of_day", sa.Text(), nullable=False, server_default='["morning"]'),
        sa.Column("custom_times", sa.Text(), nullable=True),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("instructions", sa.String(length=240), nullable=True),
        sa.Column("channel", sa.String(length=20), nullable=False, server_default="in_app"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("last_taken_at", sa.DateTime(), nullable=True),
        sa.Column("taken_log_json", sa.Text(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_medicine_reminders_id", "medicine_reminders", ["id"])
    op.create_index("ix_medicine_reminders_patient_id", "medicine_reminders", ["patient_id"])
    op.create_index("ix_medicine_reminders_prescription_id", "medicine_reminders", ["prescription_id"])
    op.create_index("ix_medicine_reminders_is_active", "medicine_reminders", ["is_active"])


def upgrade() -> None:
    if context.is_offline_mode():
        _create_table_and_indexes()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("medicine_reminders"):
        _create_table_and_indexes()


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_medicine_reminders_is_active", table_name="medicine_reminders")
        op.drop_index("ix_medicine_reminders_prescription_id", table_name="medicine_reminders")
        op.drop_index("ix_medicine_reminders_patient_id", table_name="medicine_reminders")
        op.drop_index("ix_medicine_reminders_id", table_name="medicine_reminders")
        op.drop_table("medicine_reminders")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("medicine_reminders"):
        op.drop_table("medicine_reminders")
