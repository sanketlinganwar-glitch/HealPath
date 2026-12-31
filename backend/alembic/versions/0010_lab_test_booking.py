"""add_lab_test_booking_tables

Revision ID: 0010_lab_test_booking
Revises: 0009_hospital_wards
Create Date: 2026-12-31 16:20:00.000000

Adds lab_test_catalog and lab_bookings tables for Pathology, Radiology & Cardiac
test booking with strict server-side pricing and anti-IDOR patient ownership.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0010_lab_test_booking"
down_revision = "0009_hospital_wards"
branch_labels = None
depends_on = None


def _create_catalog() -> None:
    op.create_table(
        "lab_test_catalog",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("test_code", sa.String(length=24), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=24), nullable=False),
        sa.Column("fee", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("fasting_required", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("turnaround_label", sa.String(length=60), nullable=False),
        sa.Column("sample_type", sa.String(length=60), nullable=False),
        sa.Column("location_label", sa.String(length=80), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.UniqueConstraint("test_code", name="uq_lab_test_catalog_test_code"),
    )
    op.create_index("ix_lab_test_catalog_id", "lab_test_catalog", ["id"])
    op.create_index("ix_lab_test_catalog_category", "lab_test_catalog", ["category"])
    op.create_index("ix_lab_test_catalog_is_active", "lab_test_catalog", ["is_active"])


def _create_bookings() -> None:
    op.create_table(
        "lab_bookings",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("booking_code", sa.String(length=24), nullable=False),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("family_member_id", sa.Integer(), sa.ForeignKey("family_members.id"), nullable=True),
        sa.Column("collection_type", sa.String(length=20), nullable=False, server_default="walk_in"),
        sa.Column("preferred_date", sa.Date(), nullable=False),
        sa.Column("slot_window", sa.String(length=20), nullable=False),
        sa.Column("items_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("total_amount", sa.Numeric(precision=12, scale=2), nullable=False, server_default="0"),
        sa.Column("fasting_required", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="booked"),
        sa.Column("contact_address", sa.String(length=240), nullable=True),
        sa.Column("notes", sa.String(length=240), nullable=True),
        sa.Column("sample_collected_at", sa.DateTime(), nullable=True),
        sa.Column("report_ready_at", sa.DateTime(), nullable=True),
        sa.Column("updated_by_role", sa.String(length=20), nullable=False, server_default="patient"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("booking_code", name="uq_lab_bookings_booking_code"),
    )
    op.create_index("ix_lab_bookings_id", "lab_bookings", ["id"])
    op.create_index("ix_lab_bookings_patient_id", "lab_bookings", ["patient_id"])
    op.create_index("ix_lab_bookings_family_member_id", "lab_bookings", ["family_member_id"])
    op.create_index("ix_lab_bookings_preferred_date", "lab_bookings", ["preferred_date"])
    op.create_index("ix_lab_bookings_status", "lab_bookings", ["status"])


def upgrade() -> None:
    if context.is_offline_mode():
        _create_catalog()
        _create_bookings()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("lab_test_catalog"):
        _create_catalog()
    if not insp.has_table("lab_bookings"):
        _create_bookings()


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_lab_bookings_status", table_name="lab_bookings")
        op.drop_index("ix_lab_bookings_preferred_date", table_name="lab_bookings")
        op.drop_index("ix_lab_bookings_family_member_id", table_name="lab_bookings")
        op.drop_index("ix_lab_bookings_patient_id", table_name="lab_bookings")
        op.drop_index("ix_lab_bookings_id", table_name="lab_bookings")
        op.drop_table("lab_bookings")
        op.drop_index("ix_lab_test_catalog_is_active", table_name="lab_test_catalog")
        op.drop_index("ix_lab_test_catalog_category", table_name="lab_test_catalog")
        op.drop_index("ix_lab_test_catalog_id", table_name="lab_test_catalog")
        op.drop_table("lab_test_catalog")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("lab_bookings"):
        op.drop_table("lab_bookings")
    if insp.has_table("lab_test_catalog"):
        op.drop_table("lab_test_catalog")
