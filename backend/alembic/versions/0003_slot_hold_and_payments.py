"""add_slot_hold_and_payment_fields

Revision ID: 0003_slot_hold_and_payments
Revises: 0002_reconcile_legacy_schema
Create Date: 2026-12-21 12:00:00.000000

Adds nullable TTL slot-hold columns (#16) and Razorpay payment metadata (#28)
to appointments, plus nullable consultation_fee on doctors. Non-destructive.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0003_slot_hold_and_payments"
down_revision = "0002_reconcile_legacy_schema"
branch_labels = None
depends_on = None


def _col_exists(insp, table_name: str, col_name: str) -> bool:
    return insp.has_table(table_name) and col_name in {c["name"] for c in insp.get_columns(table_name)}


def _idx_exists(insp, table_name: str, idx_name: str) -> bool:
    return insp.has_table(table_name) and idx_name in {i["name"] for i in insp.get_indexes(table_name)}


def upgrade() -> None:
    if context.is_offline_mode():
        op.add_column("doctors", sa.Column("consultation_fee", sa.Float(), nullable=True, server_default="500.0"))
        op.add_column("appointments", sa.Column("hold_expires_at", sa.DateTime(), nullable=True))
        op.add_column("appointments", sa.Column("hold_token", sa.String(length=64), nullable=True))
        op.add_column("appointments", sa.Column("razorpay_order_id", sa.String(length=80), nullable=True))
        op.add_column("appointments", sa.Column("razorpay_payment_id", sa.String(length=80), nullable=True))
        op.add_column("appointments", sa.Column("payment_amount", sa.Float(), nullable=True))
        op.add_column("appointments", sa.Column("paid_at", sa.DateTime(), nullable=True))
        op.create_index("ix_appointments_hold_expires_at", "appointments", ["hold_expires_at"], unique=False)
        op.create_index("ix_appointments_hold_token", "appointments", ["hold_token"], unique=True)
        op.create_index("ix_appointments_razorpay_order_id", "appointments", ["razorpay_order_id"], unique=False)
        op.create_index("ix_appointments_razorpay_payment_id", "appointments", ["razorpay_payment_id"], unique=False)
        with op.batch_alter_table("appointments") as batch_op:
            batch_op.alter_column("patient_id", existing_type=sa.Integer(), nullable=True)
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)

    if insp.has_table("doctors") and not _col_exists(insp, "doctors", "consultation_fee"):
        op.add_column("doctors", sa.Column("consultation_fee", sa.Float(), nullable=True, server_default="500.0"))

    if insp.has_table("appointments"):
        for col_name, col_type in (
            ("hold_expires_at", sa.DateTime()),
            ("hold_token", sa.String(length=64)),
            ("razorpay_order_id", sa.String(length=80)),
            ("razorpay_payment_id", sa.String(length=80)),
            ("payment_amount", sa.Float()),
            ("paid_at", sa.DateTime()),
        ):
            if not _col_exists(insp, "appointments", col_name):
                op.add_column("appointments", sa.Column(col_name, col_type, nullable=True))

        insp = sa.inspect(bind)
        for idx_name, cols, is_unique in (
            ("ix_appointments_hold_expires_at", ["hold_expires_at"], False),
            ("ix_appointments_hold_token", ["hold_token"], True),
            ("ix_appointments_razorpay_order_id", ["razorpay_order_id"], False),
            ("ix_appointments_razorpay_payment_id", ["razorpay_payment_id"], False),
        ):
            if not _idx_exists(insp, "appointments", idx_name):
                op.create_index(idx_name, "appointments", cols, unique=is_unique)

        cols_map = {c["name"]: c for c in insp.get_columns("appointments")}
        if "patient_id" in cols_map and not cols_map["patient_id"].get("nullable", True):
            with op.batch_alter_table("appointments") as batch_op:
                batch_op.alter_column("patient_id", existing_type=sa.Integer(), nullable=True)


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_appointments_razorpay_payment_id", table_name="appointments")
        op.drop_index("ix_appointments_razorpay_order_id", table_name="appointments")
        op.drop_index("ix_appointments_hold_token", table_name="appointments")
        op.drop_index("ix_appointments_hold_expires_at", table_name="appointments")
        with op.batch_alter_table("appointments") as batch_op:
            for col in ("paid_at", "payment_amount", "razorpay_payment_id", "razorpay_order_id", "hold_token", "hold_expires_at"):
                batch_op.drop_column(col)
        with op.batch_alter_table("doctors") as batch_op:
            batch_op.drop_column("consultation_fee")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("appointments"):
        for idx_name in (
            "ix_appointments_razorpay_payment_id",
            "ix_appointments_razorpay_order_id",
            "ix_appointments_hold_token",
            "ix_appointments_hold_expires_at",
        ):
            if _idx_exists(insp, "appointments", idx_name):
                op.drop_index(idx_name, table_name="appointments")
        with op.batch_alter_table("appointments") as batch_op:
            for col in ("paid_at", "payment_amount", "razorpay_payment_id", "razorpay_order_id", "hold_token", "hold_expires_at"):
                if _col_exists(insp, "appointments", col):
                    batch_op.drop_column(col)
    if insp.has_table("doctors") and _col_exists(insp, "doctors", "consultation_fee"):
        with op.batch_alter_table("doctors") as batch_op:
            batch_op.drop_column("consultation_fee")
