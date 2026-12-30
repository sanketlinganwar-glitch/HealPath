"""add_opd_broadcasts_table

Revision ID: 0007_opd_broadcasts
Revises: 0006_medicine_reminders
Create Date: 2026-12-30 21:20:00.000000

Adds the opd_broadcasts table for real-time doctor delay and OPD status
broadcast banners displayed across patient pages, Queue TV boards, and staff portals.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0007_opd_broadcasts"
down_revision = "0006_medicine_reminders"
branch_labels = None
depends_on = None


def _create_table_and_indexes() -> None:
    op.create_table(
        "opd_broadcasts",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("message", sa.String(length=320), nullable=False),
        sa.Column("severity", sa.String(length=20), nullable=False, server_default="warning"),
        sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id"), nullable=True),
        sa.Column("doctor_id", sa.Integer(), sa.ForeignKey("doctors.id"), nullable=True),
        sa.Column("delay_minutes", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("expires_at", sa.DateTime(), nullable=True),
        sa.Column("created_by_user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_by_username", sa.String(length=60), nullable=False),
        sa.Column("created_by_role", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_opd_broadcasts_id", "opd_broadcasts", ["id"])
    op.create_index("ix_opd_broadcasts_severity", "opd_broadcasts", ["severity"])
    op.create_index("ix_opd_broadcasts_department_id", "opd_broadcasts", ["department_id"])
    op.create_index("ix_opd_broadcasts_doctor_id", "opd_broadcasts", ["doctor_id"])
    op.create_index("ix_opd_broadcasts_is_active", "opd_broadcasts", ["is_active"])
    op.create_index("ix_opd_broadcasts_expires_at", "opd_broadcasts", ["expires_at"])


def upgrade() -> None:
    if context.is_offline_mode():
        _create_table_and_indexes()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("opd_broadcasts"):
        _create_table_and_indexes()


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_opd_broadcasts_expires_at", table_name="opd_broadcasts")
        op.drop_index("ix_opd_broadcasts_is_active", table_name="opd_broadcasts")
        op.drop_index("ix_opd_broadcasts_doctor_id", table_name="opd_broadcasts")
        op.drop_index("ix_opd_broadcasts_department_id", table_name="opd_broadcasts")
        op.drop_index("ix_opd_broadcasts_severity", table_name="opd_broadcasts")
        op.drop_index("ix_opd_broadcasts_id", table_name="opd_broadcasts")
        op.drop_table("opd_broadcasts")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("opd_broadcasts"):
        op.drop_table("opd_broadcasts")
