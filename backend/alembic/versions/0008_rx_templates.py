"""add_rx_templates_table

Revision ID: 0008_rx_templates
Revises: 0007_opd_broadcasts
Create Date: 2026-12-30 22:40:00.000000

Adds the rx_templates table for doctor-owned reusable prescription templates
and quick macros. Templates are strictly editable drafts before signing.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0008_rx_templates"
down_revision = "0007_opd_broadcasts"
branch_labels = None
depends_on = None


def _create_table_and_indexes() -> None:
    op.create_table(
        "rx_templates",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("doctor_id", sa.Integer(), sa.ForeignKey("doctors.id"), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("diagnosis", sa.String(length=200), nullable=False),
        sa.Column("medicines_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("tests_recommended", sa.String(length=300), nullable=True),
        sa.Column("clinical_notes", sa.Text(), nullable=True),
        sa.Column("follow_up_days", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_rx_templates_id", "rx_templates", ["id"])
    op.create_index("ix_rx_templates_doctor_id", "rx_templates", ["doctor_id"])
    op.create_index("ix_rx_templates_is_active", "rx_templates", ["is_active"])


def upgrade() -> None:
    if context.is_offline_mode():
        _create_table_and_indexes()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("rx_templates"):
        _create_table_and_indexes()


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_rx_templates_is_active", table_name="rx_templates")
        op.drop_index("ix_rx_templates_doctor_id", table_name="rx_templates")
        op.drop_index("ix_rx_templates_id", table_name="rx_templates")
        op.drop_table("rx_templates")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("rx_templates"):
        op.drop_table("rx_templates")
