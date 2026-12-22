"""convert_money_columns_to_numeric

Revision ID: 0004_numeric_money_columns
Revises: 0003_slot_hold_and_payments
Create Date: 2026-12-22 14:30:00.000000

Converts 8 floating-point currency columns to exact NUMERIC(12, 2) for
deterministic accounting across SQLite and PostgreSQL. Non-destructive.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0004_numeric_money_columns"
down_revision = "0003_slot_hold_and_payments"
branch_labels = None
depends_on = None

MONEY_SPECS = [
    ("doctors", "consultation_fee", True, "500.0"),
    ("appointments", "payment_amount", True, None),
    ("billing_invoices", "subtotal", False, "0.0"),
    ("billing_invoices", "discount_amount", False, "0.0"),
    ("billing_invoices", "tax_amount", False, "0.0"),
    ("billing_invoices", "total_amount", False, "0.0"),
    ("billing_invoices", "paid_amount", False, "0.0"),
    ("hospital_expenses", "amount", False, None),
]


def _alter_type(target_type, existing_type) -> None:
    if context.is_offline_mode():
        for table_name, col_name, is_nullable, _default in MONEY_SPECS:
            with op.batch_alter_table(table_name) as batch_op:
                batch_op.alter_column(
                    col_name,
                    existing_type=existing_type,
                    type_=target_type,
                    existing_nullable=is_nullable,
                )
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    by_table: dict[str, list[tuple[str, bool]]] = {}
    for table_name, col_name, is_nullable, _default in MONEY_SPECS:
        if insp.has_table(table_name):
            cols = {c["name"] for c in insp.get_columns(table_name)}
            if col_name in cols:
                by_table.setdefault(table_name, []).append((col_name, is_nullable))

    for table_name, col_list in by_table.items():
        with op.batch_alter_table(table_name) as batch_op:
            for col_name, is_nullable in col_list:
                batch_op.alter_column(
                    col_name,
                    existing_type=existing_type,
                    type_=target_type,
                    existing_nullable=is_nullable,
                )


def upgrade() -> None:
    _alter_type(sa.Numeric(12, 2), sa.Float())


def downgrade() -> None:
    _alter_type(sa.Float(), sa.Numeric(12, 2))
