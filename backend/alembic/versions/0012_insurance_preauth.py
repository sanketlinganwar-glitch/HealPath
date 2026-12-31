"""add_insurance_preauth_requests_table

Revision ID: 0012_insurance_preauth
Revises: 0011_pharmacy_queue
Create Date: 2026-12-31 16:45:00.000000

Adds insurance_preauth_requests table for internal Cashless TPA / PM-JAY / MJPJAY
pre-authorization tracking at Sanjeevan Hospital's Ground Floor TPA Desk.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0012_insurance_preauth"
down_revision = "0011_pharmacy_queue"
branch_labels = None
depends_on = None


def _create_table_and_indexes() -> None:
    op.create_table(
        "insurance_preauth_requests",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("request_code", sa.String(length=24), nullable=False),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("family_member_id", sa.Integer(), sa.ForeignKey("family_members.id"), nullable=True),
        sa.Column("scheme_type", sa.String(length=24), nullable=False),
        sa.Column("insurer_name", sa.String(length=100), nullable=False),
        sa.Column("policy_number", sa.String(length=64), nullable=False),
        sa.Column("tpa_member_id", sa.String(length=64), nullable=True),
        sa.Column("planned_procedure", sa.String(length=160), nullable=False),
        sa.Column("estimated_amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("approved_amount", sa.Numeric(precision=12, scale=2), nullable=True),
        sa.Column("preferred_admission_date", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="submitted"),
        sa.Column("desk_remarks", sa.String(length=300), nullable=True),
        sa.Column("updated_by_role", sa.String(length=20), nullable=False, server_default="patient"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("request_code", name="uq_insurance_preauth_request_code"),
    )
    op.create_index("ix_insurance_preauth_requests_id", "insurance_preauth_requests", ["id"])
    op.create_index("ix_insurance_preauth_requests_patient_id", "insurance_preauth_requests", ["patient_id"])
    op.create_index("ix_insurance_preauth_requests_family_member_id", "insurance_preauth_requests", ["family_member_id"])
    op.create_index("ix_insurance_preauth_requests_preferred_admission_date", "insurance_preauth_requests", ["preferred_admission_date"])
    op.create_index("ix_insurance_preauth_requests_status", "insurance_preauth_requests", ["status"])


def upgrade() -> None:
    if context.is_offline_mode():
        _create_table_and_indexes()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("insurance_preauth_requests"):
        _create_table_and_indexes()


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_insurance_preauth_requests_status", table_name="insurance_preauth_requests")
        op.drop_index("ix_insurance_preauth_requests_preferred_admission_date", table_name="insurance_preauth_requests")
        op.drop_index("ix_insurance_preauth_requests_family_member_id", table_name="insurance_preauth_requests")
        op.drop_index("ix_insurance_preauth_requests_patient_id", table_name="insurance_preauth_requests")
        op.drop_index("ix_insurance_preauth_requests_id", table_name="insurance_preauth_requests")
        op.drop_table("insurance_preauth_requests")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("insurance_preauth_requests"):
        op.drop_table("insurance_preauth_requests")
