"""add_abdm_abha_fields_to_patients

Revision ID: 0014_abdm_abha_fields
Revises: 0013_smart_ambulance
Create Date: 2027-01-02 11:05:00.000000

Adds optional, nullable ABHA Number (14-digit XX-XXXX-XXXX-XXXX) and ABHA
Address (@abdm / @sbx) columns to the patients table for ABDM sandbox readiness.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0014_abdm_abha_fields"
down_revision = "0013_smart_ambulance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if context.is_offline_mode():
        op.add_column("patients", sa.Column("abha_number", sa.String(length=20), nullable=True))
        op.add_column("patients", sa.Column("abha_address", sa.String(length=80), nullable=True))
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("patients"):
        return
    cols = {c["name"] for c in insp.get_columns("patients")}
    if "abha_number" not in cols:
        op.add_column("patients", sa.Column("abha_number", sa.String(length=20), nullable=True))
    if "abha_address" not in cols:
        op.add_column("patients", sa.Column("abha_address", sa.String(length=80), nullable=True))


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_column("patients", "abha_address")
        op.drop_column("patients", "abha_number")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("patients"):
        return
    cols = {c["name"] for c in insp.get_columns("patients")}
    with op.batch_alter_table("patients") as batch_op:
        if "abha_address" in cols:
            batch_op.drop_column("abha_address")
        if "abha_number" in cols:
            batch_op.drop_column("abha_number")
