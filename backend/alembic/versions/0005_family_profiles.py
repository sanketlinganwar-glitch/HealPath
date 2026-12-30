"""add_family_member_profiles

Revision ID: 0005_family_profiles
Revises: 0004_numeric_money_columns
Create Date: 2026-12-29 22:18:00.000000

Adds the family_members table for dependent profiles under a single patient
account and a nullable appointments.family_member_id foreign key. Non-destructive.
"""
from __future__ import annotations

from alembic import context, op
import sqlalchemy as sa


revision = "0005_family_profiles"
down_revision = "0004_numeric_money_columns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if context.is_offline_mode():
        op.create_table(
            "family_members",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("owner_patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
            sa.Column("name", sa.String(length=100), nullable=False),
            sa.Column("relation", sa.String(length=30), nullable=False),
            sa.Column("age", sa.Integer(), nullable=False),
            sa.Column("gender", sa.String(length=20), nullable=False),
            sa.Column("uhid", sa.String(length=30), nullable=True),
            sa.Column("blood_group", sa.String(length=10), nullable=True),
            sa.Column("allergies", sa.String(length=200), nullable=True),
            sa.Column("medical_history", sa.Text(), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_family_members_id", "family_members", ["id"])
        op.create_index("ix_family_members_owner_patient_id", "family_members", ["owner_patient_id"])
        op.create_index("ix_family_members_uhid", "family_members", ["uhid"], unique=True)
        with op.batch_alter_table("appointments") as batch_op:
            batch_op.add_column(sa.Column("family_member_id", sa.Integer(), nullable=True))
            batch_op.create_index("ix_appointments_family_member_id", ["family_member_id"])
            batch_op.create_foreign_key(
                "fk_appointments_family_member_id",
                "family_members",
                ["family_member_id"],
                ["id"],
            )
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)

    if not insp.has_table("family_members"):
        op.create_table(
            "family_members",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("owner_patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
            sa.Column("name", sa.String(length=100), nullable=False),
            sa.Column("relation", sa.String(length=30), nullable=False),
            sa.Column("age", sa.Integer(), nullable=False),
            sa.Column("gender", sa.String(length=20), nullable=False),
            sa.Column("uhid", sa.String(length=30), nullable=True),
            sa.Column("blood_group", sa.String(length=10), nullable=True),
            sa.Column("allergies", sa.String(length=200), nullable=True),
            sa.Column("medical_history", sa.Text(), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_family_members_id", "family_members", ["id"])
        op.create_index("ix_family_members_owner_patient_id", "family_members", ["owner_patient_id"])
        op.create_index("ix_family_members_uhid", "family_members", ["uhid"], unique=True)

    if insp.has_table("appointments"):
        cols = {c["name"] for c in insp.get_columns("appointments")}
        fk_names = {fk.get("referred_table") for fk in (insp.get_foreign_keys("appointments") or [])}
        idx_names = {i.get("name") for i in (insp.get_indexes("appointments") or [])}
        if "family_member_id" not in cols:
            with op.batch_alter_table("appointments") as batch_op:
                batch_op.add_column(sa.Column("family_member_id", sa.Integer(), nullable=True))
                batch_op.create_index("ix_appointments_family_member_id", ["family_member_id"])
                batch_op.create_foreign_key(
                    "fk_appointments_family_member_id",
                    "family_members",
                    ["family_member_id"],
                    ["id"],
                )
        elif "family_members" not in fk_names or "ix_appointments_family_member_id" not in idx_names:
            with op.batch_alter_table("appointments") as batch_op:
                if "ix_appointments_family_member_id" not in idx_names:
                    batch_op.create_index("ix_appointments_family_member_id", ["family_member_id"])
                if "family_members" not in fk_names:
                    batch_op.create_foreign_key(
                        "fk_appointments_family_member_id",
                        "family_members",
                        ["family_member_id"],
                        ["id"],
                    )


def downgrade() -> None:
    if context.is_offline_mode():
        with op.batch_alter_table("appointments") as batch_op:
            batch_op.drop_constraint("fk_appointments_family_member_id", type_="foreignkey")
            batch_op.drop_index("ix_appointments_family_member_id")
            batch_op.drop_column("family_member_id")
        op.drop_index("ix_family_members_uhid", table_name="family_members")
        op.drop_index("ix_family_members_owner_patient_id", table_name="family_members")
        op.drop_index("ix_family_members_id", table_name="family_members")
        op.drop_table("family_members")
        return

    bind = op.get_bind()
    insp = sa.inspect(bind)
    if insp.has_table("appointments"):
        cols = {c["name"] for c in insp.get_columns("appointments")}
        if "family_member_id" in cols:
            with op.batch_alter_table("appointments") as batch_op:
                fk_names = {fk.get("name") for fk in (insp.get_foreign_keys("appointments") or [])}
                if "fk_appointments_family_member_id" in fk_names:
                    batch_op.drop_constraint("fk_appointments_family_member_id", type_="foreignkey")
                idx_names = {i.get("name") for i in (insp.get_indexes("appointments") or [])}
                if "ix_appointments_family_member_id" in idx_names:
                    batch_op.drop_index("ix_appointments_family_member_id")
                batch_op.drop_column("family_member_id")

    if insp.has_table("family_members"):
        op.drop_table("family_members")
