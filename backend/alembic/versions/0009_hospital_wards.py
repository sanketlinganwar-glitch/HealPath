"""add_hospital_wards_table

Revision ID: 0009_hospital_wards
Revises: 0008_rx_templates
Create Date: 2026-12-31 16:00:00.000000

Adds hospital_wards table for non-PII IPD bed, ICU, ventilator, and oxygen
capacity tracking aligned with Sanjeevan Multispecialty Hospital's 6 floors.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0009_hospital_wards"
down_revision = "0008_rx_templates"
branch_labels = None
depends_on = None


def _create_table_and_indexes() -> None:
    op.create_table(
        "hospital_wards",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("ward_code", sa.String(length=24), nullable=False),
        sa.Column("ward_name", sa.String(length=100), nullable=False),
        sa.Column("ward_type", sa.String(length=24), nullable=False),
        sa.Column("floor_level", sa.Integer(), nullable=False),
        sa.Column("wing", sa.String(length=60), nullable=False),
        sa.Column("total_beds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("occupied_beds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("reserved_beds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("maintenance_beds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("ventilators_total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("ventilators_available", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("oxygen_beds_total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("oxygen_beds_available", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("note", sa.String(length=200), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("updated_by_username", sa.String(length=60), nullable=False, server_default="system_init"),
        sa.Column("updated_by_role", sa.String(length=20), nullable=False, server_default="system"),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("ward_code", name="uq_hospital_wards_ward_code"),
    )
    op.create_index("ix_hospital_wards_id", "hospital_wards", ["id"])
    op.create_index("ix_hospital_wards_ward_type", "hospital_wards", ["ward_type"])
    op.create_index("ix_hospital_wards_floor_level", "hospital_wards", ["floor_level"])
    op.create_index("ix_hospital_wards_is_active", "hospital_wards", ["is_active"])


def upgrade() -> None:
    if context.is_offline_mode():
        _create_table_and_indexes()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("hospital_wards"):
        _create_table_and_indexes()


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_hospital_wards_is_active", table_name="hospital_wards")
        op.drop_index("ix_hospital_wards_floor_level", table_name="hospital_wards")
        op.drop_index("ix_hospital_wards_ward_type", table_name="hospital_wards")
        op.drop_index("ix_hospital_wards_id", table_name="hospital_wards")
        op.drop_table("hospital_wards")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("hospital_wards"):
        op.drop_table("hospital_wards")
