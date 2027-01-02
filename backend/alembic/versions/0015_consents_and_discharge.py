"""add_consents_and_discharge_summaries

Revision ID: 0015_consents_and_discharge
Revises: 0014_abdm_abha_fields
Create Date: 2027-01-02 11:20:00.000000

Adds patient_consents (digital admission/OT/anesthesia/blood/DPDP consents)
and discharge_summaries (structured IPD discharge summary records).
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0015_consents_and_discharge"
down_revision = "0014_abdm_abha_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if context.is_offline_mode():
        _create_consents()
        _create_discharge()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("patient_consents"):
        _create_consents()
    if not insp.has_table("discharge_summaries"):
        _create_discharge()


def _create_consents() -> None:
    op.create_table(
        "patient_consents",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("consent_code", sa.String(length=24), nullable=False),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("consent_type", sa.String(length=32), nullable=False),
        sa.Column("procedure_or_ward", sa.String(length=160), nullable=True),
        sa.Column("acknowledged_items", sa.Text(), nullable=False),
        sa.Column("signer_name", sa.String(length=100), nullable=False),
        sa.Column("signer_relation", sa.String(length=24), nullable=False, server_default="self"),
        sa.Column("witness_name", sa.String(length=100), nullable=True),
        sa.Column("signature_text", sa.String(length=120), nullable=False),
        sa.Column("content_sha256", sa.String(length=64), nullable=False),
        sa.Column("signed_ip", sa.String(length=64), nullable=True),
        sa.Column("signed_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("consent_code", name="uq_patient_consents_consent_code"),
    )
    op.create_index("ix_patient_consents_id", "patient_consents", ["id"])
    op.create_index("ix_patient_consents_patient_id", "patient_consents", ["patient_id"])
    op.create_index("ix_patient_consents_consent_type", "patient_consents", ["consent_type"])


def _create_discharge() -> None:
    op.create_table(
        "discharge_summaries",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("summary_code", sa.String(length=24), nullable=False),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("doctor_id", sa.Integer(), sa.ForeignKey("doctors.id"), nullable=True),
        sa.Column("ward_name", sa.String(length=80), nullable=True),
        sa.Column("admission_date", sa.Date(), nullable=False),
        sa.Column("discharge_date", sa.Date(), nullable=False),
        sa.Column("discharge_status", sa.String(length=24), nullable=False, server_default="improved"),
        sa.Column("admission_diagnosis", sa.String(length=240), nullable=False),
        sa.Column("final_diagnosis", sa.String(length=240), nullable=False),
        sa.Column("hospital_course", sa.Text(), nullable=False),
        sa.Column("procedures_performed", sa.Text(), nullable=True),
        sa.Column("discharge_medicines", sa.Text(), nullable=False),
        sa.Column("investigations_summary", sa.Text(), nullable=True),
        sa.Column("diet_and_activity", sa.Text(), nullable=True),
        sa.Column("warning_signs", sa.Text(), nullable=True),
        sa.Column("follow_up_date", sa.Date(), nullable=True),
        sa.Column("follow_up_instructions", sa.Text(), nullable=True),
        sa.Column("issued_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("signature_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("summary_code", name="uq_discharge_summaries_summary_code"),
    )
    op.create_index("ix_discharge_summaries_id", "discharge_summaries", ["id"])
    op.create_index("ix_discharge_summaries_patient_id", "discharge_summaries", ["patient_id"])
    op.create_index("ix_discharge_summaries_doctor_id", "discharge_summaries", ["doctor_id"])


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_table("discharge_summaries")
        op.drop_table("patient_consents")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("discharge_summaries"):
        op.drop_table("discharge_summaries")
    if insp.has_table("patient_consents"):
        op.drop_table("patient_consents")
