"""add_smart_ambulance_tables

Revision ID: 0013_smart_ambulance
Revises: 0012_insurance_preauth
Create Date: 2026-12-31 22:08:00.000000

Adds ambulances and ambulance_dispatches tables for Sanjeevan Hospital's
emergency fleet availability and token-protected dispatch tracking.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0013_smart_ambulance"
down_revision = "0012_insurance_preauth"
branch_labels = None
depends_on = None


def _create_tables() -> None:
    op.create_table(
        "ambulances",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("vehicle_code", sa.String(length=20), nullable=False),
        sa.Column("registration_number", sa.String(length=30), nullable=False),
        sa.Column("vehicle_type", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="available"),
        sa.Column("equipment_summary", sa.String(length=160), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("vehicle_code", name="uq_ambulances_vehicle_code"),
    )
    op.create_index("ix_ambulances_id", "ambulances", ["id"])
    op.create_index("ix_ambulances_vehicle_type", "ambulances", ["vehicle_type"])
    op.create_index("ix_ambulances_status", "ambulances", ["status"])
    op.create_index("ix_ambulances_is_active", "ambulances", ["is_active"])

    op.create_table(
        "ambulance_dispatches",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("dispatch_code", sa.String(length=24), nullable=False),
        sa.Column("tracking_token", sa.String(length=64), nullable=False),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=True),
        sa.Column("assigned_ambulance_id", sa.Integer(), sa.ForeignKey("ambulances.id"), nullable=True),
        sa.Column("caller_name", sa.String(length=100), nullable=False),
        sa.Column("caller_phone", sa.String(length=20), nullable=False),
        sa.Column("pickup_address", sa.String(length=240), nullable=False),
        sa.Column("landmark", sa.String(length=120), nullable=True),
        sa.Column("emergency_type", sa.String(length=24), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False, server_default="urgent"),
        sa.Column("ambulance_type_requested", sa.String(length=16), nullable=False, server_default="bls"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="requested"),
        sa.Column("eta_minutes", sa.Integer(), nullable=True),
        sa.Column("desk_notes", sa.String(length=240), nullable=True),
        sa.Column("dispatched_at", sa.DateTime(), nullable=True),
        sa.Column("completed_at", sa.DateTime(), nullable=True),
        sa.Column("updated_by_role", sa.String(length=20), nullable=False, server_default="public"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("dispatch_code", name="uq_ambulance_dispatches_dispatch_code"),
    )
    op.create_index("ix_ambulance_dispatches_id", "ambulance_dispatches", ["id"])
    op.create_index("ix_ambulance_dispatches_patient_id", "ambulance_dispatches", ["patient_id"])
    op.create_index("ix_ambulance_dispatches_assigned_ambulance_id", "ambulance_dispatches", ["assigned_ambulance_id"])
    op.create_index("ix_ambulance_dispatches_status", "ambulance_dispatches", ["status"])


def upgrade() -> None:
    if context.is_offline_mode():
        _create_tables()
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if not insp.has_table("ambulances") or not insp.has_table("ambulance_dispatches"):
        if insp.has_table("ambulances") and not insp.has_table("ambulance_dispatches"):
            op.create_table(
                "ambulance_dispatches",
                sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
                sa.Column("dispatch_code", sa.String(length=24), nullable=False),
                sa.Column("tracking_token", sa.String(length=64), nullable=False),
                sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=True),
                sa.Column("assigned_ambulance_id", sa.Integer(), sa.ForeignKey("ambulances.id"), nullable=True),
                sa.Column("caller_name", sa.String(length=100), nullable=False),
                sa.Column("caller_phone", sa.String(length=20), nullable=False),
                sa.Column("pickup_address", sa.String(length=240), nullable=False),
                sa.Column("landmark", sa.String(length=120), nullable=True),
                sa.Column("emergency_type", sa.String(length=24), nullable=False),
                sa.Column("severity", sa.String(length=16), nullable=False, server_default="urgent"),
                sa.Column("ambulance_type_requested", sa.String(length=16), nullable=False, server_default="bls"),
                sa.Column("status", sa.String(length=24), nullable=False, server_default="requested"),
                sa.Column("eta_minutes", sa.Integer(), nullable=True),
                sa.Column("desk_notes", sa.String(length=240), nullable=True),
                sa.Column("dispatched_at", sa.DateTime(), nullable=True),
                sa.Column("completed_at", sa.DateTime(), nullable=True),
                sa.Column("updated_by_role", sa.String(length=20), nullable=False, server_default="public"),
                sa.Column("created_at", sa.DateTime(), nullable=False),
                sa.Column("updated_at", sa.DateTime(), nullable=False),
                sa.UniqueConstraint("dispatch_code", name="uq_ambulance_dispatches_dispatch_code"),
            )
            op.create_index("ix_ambulance_dispatches_id", "ambulance_dispatches", ["id"])
            op.create_index("ix_ambulance_dispatches_patient_id", "ambulance_dispatches", ["patient_id"])
            op.create_index("ix_ambulance_dispatches_assigned_ambulance_id", "ambulance_dispatches", ["assigned_ambulance_id"])
            op.create_index("ix_ambulance_dispatches_status", "ambulance_dispatches", ["status"])
        else:
            _create_tables()


def downgrade() -> None:
    if context.is_offline_mode():
        op.drop_index("ix_ambulance_dispatches_status", table_name="ambulance_dispatches")
        op.drop_index("ix_ambulance_dispatches_assigned_ambulance_id", table_name="ambulance_dispatches")
        op.drop_index("ix_ambulance_dispatches_patient_id", table_name="ambulance_dispatches")
        op.drop_index("ix_ambulance_dispatches_id", table_name="ambulance_dispatches")
        op.drop_table("ambulance_dispatches")
        op.drop_index("ix_ambulances_is_active", table_name="ambulances")
        op.drop_index("ix_ambulances_status", table_name="ambulances")
        op.drop_index("ix_ambulances_vehicle_type", table_name="ambulances")
        op.drop_index("ix_ambulances_id", table_name="ambulances")
        op.drop_table("ambulances")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("ambulance_dispatches"):
        op.drop_table("ambulance_dispatches")
    if insp.has_table("ambulances"):
        op.drop_table("ambulances")
