"""
Database Migration Utility: SQLite (queuecare.db) -> Cloud PostgreSQL (Neon / Supabase / Render)
Safely migrates all clinical and security tables non-destructively (ON CONFLICT DO NOTHING)
and synchronizes PostgreSQL primary key sequences.
"""
import os
import sys
import sqlite3
from datetime import date, datetime, timezone
from sqlalchemy import Boolean, Date, DateTime, Float, Integer, text
from sqlalchemy.engine import make_url

import backend.config as app_config
from backend.db import Base, build_engine, normalize_database_url, migrate_db
import backend.models  # noqa: F401 - Registers all ORM models


TABLES_MIGRATION_ORDER = [
    "departments",
    "doctors",
    "hospital_wards",
    "ambulances",
    "lab_test_catalog",
    "patients",
    "family_members",
    "ambulance_dispatches",
    "insurance_preauth_requests",
    "lab_bookings",
    "users",
    "patient_consents",
    "discharge_summaries",
    "opd_broadcasts",
    "appointments",
    "tokens",
    "ot_schedule",
    "prescriptions",
    "pharmacy_tokens",
    "rx_templates",
    "medicine_reminders",
    "messages",
    "emergency_audit_logs",
    "notification_logs",
    "patient_feedbacks",
    "prescription_verification_logs",
    "hardware_devices",
    "patient_otps",
    "lab_reports",
    "billing_invoices",
    "hospital_expenses",
    "command_alert_states",
    "security_audit_logs",
    "revoked_tokens",
]


def _coerce_iso_datetime(raw: str) -> datetime:
    cleaned = raw.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is not None:
        dt = dt.astimezone(app_config.get_app_timezone()).replace(tzinfo=None)
    return dt


def coerce_sqlite_row_for_table(table_name: str, row_dict: dict) -> dict:
    """Coerce SQLite dynamic values (0/1 bools, ISO date/datetime text) into strict PostgreSQL types."""
    table = Base.metadata.tables.get(table_name)
    if table is None:
        return dict(row_dict)

    converted = dict(row_dict)
    for col in table.columns:
        if col.name not in converted:
            continue
        val = converted[col.name]
        if val is None:
            continue
        if isinstance(col.type, Boolean):
            if isinstance(val, str):
                converted[col.name] = val.strip().lower() in ("1", "true", "yes", "t")
            else:
                converted[col.name] = bool(val)
        elif isinstance(col.type, DateTime) and isinstance(val, str):
            s = val.strip()
            if not s and col.nullable:
                converted[col.name] = None
                continue
            try:
                converted[col.name] = _coerce_iso_datetime(s)
            except ValueError:
                pass
        elif isinstance(col.type, Date) and not isinstance(col.type, DateTime) and isinstance(val, str):
            s = val.strip()
            if not s and col.nullable:
                converted[col.name] = None
                continue
            try:
                converted[col.name] = date.fromisoformat(s[:10])
            except ValueError:
                pass
        elif isinstance(col.type, Integer) and isinstance(val, str):
            s = val.strip()
            if not s and col.nullable:
                converted[col.name] = None
            elif s:
                try:
                    converted[col.name] = int(s)
                except ValueError:
                    pass
        elif isinstance(col.type, Float) and isinstance(val, str):
            s = val.strip()
            if not s and col.nullable:
                converted[col.name] = None
            elif s:
                try:
                    converted[col.name] = float(s)
                except ValueError:
                    pass
    return converted


def verify_migration_parity(sqlite_conn: sqlite3.Connection, pg_engine) -> list[tuple[str, int, int]]:
    """Compare row counts across all 21 migrated tables and return any (table, sqlite_count, pg_count) mismatches."""
    sqlite_cur = sqlite_conn.cursor()
    mismatches: list[tuple[str, int, int]] = []
    with pg_engine.connect() as pg_conn:
        for tbl in TABLES_MIGRATION_ORDER:
            exists_row = sqlite_cur.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                (tbl,),
            ).fetchone()
            src_cnt = sqlite_cur.execute(f'SELECT COUNT(*) FROM "{tbl}"').fetchone()[0] if exists_row else 0
            dst_cnt = int(pg_conn.execute(text(f"SELECT COUNT(*) FROM {tbl}")).scalar() or 0)
            if src_cnt != dst_cnt:
                mismatches.append((tbl, src_cnt, dst_cnt))
    return mismatches


def migrate(sqlite_path="backend/queuecare.db", target_url=None, batch_size: int = 500):
    raw_url = target_url or os.getenv("DATABASE_URL")
    if not raw_url or not (raw_url.startswith("postgres://") or raw_url.startswith("postgresql")):
        print("[ERROR] TARGET DATABASE_URL must be a valid PostgreSQL connection string.")
        print("Usage: python backend/migrate_sqlite_to_postgres.py <POSTGRES_DATABASE_URL>")
        sys.exit(1)

    normalized_url = normalize_database_url(raw_url)
    masked_target = make_url(normalized_url).render_as_string(hide_password=True)
    print(f"[1/5] Connecting to SQLite source (read-only): {sqlite_path}")
    sqlite_conn = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True) if os.path.exists(sqlite_path) else sqlite3.connect(sqlite_path)
    sqlite_conn.row_factory = sqlite3.Row
    sqlite_cur = sqlite_conn.cursor()

    print(f"[2/5] Connecting to Target Cloud PostgreSQL: {masked_target}")
    pg_engine = build_engine(normalized_url)

    print("[3/5] Creating schema tables and additive columns/indexes in PostgreSQL...")
    Base.metadata.create_all(bind=pg_engine)
    migrate_db(pg_engine)

    print("[4/5] Transferring records in batches and syncing PostgreSQL sequences...")
    try:
        with pg_engine.connect() as pg_conn:
            for tbl in TABLES_MIGRATION_ORDER:
                exists_row = sqlite_cur.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                    (tbl,),
                ).fetchone()
                if not exists_row:
                    continue

                rows = sqlite_cur.execute(f'SELECT * FROM "{tbl}"').fetchall()
                if not rows:
                    print(f"  - {tbl}: 0 records (skipped)")
                    continue

                cols = rows[0].keys()
                col_names = ", ".join(cols)
                placeholders = ", ".join([f":{col}" for col in cols])
                insert_stmt = text(
                    f"INSERT INTO {tbl} ({col_names}) VALUES ({placeholders}) ON CONFLICT DO NOTHING"
                )

                try:
                    for idx in range(0, len(rows), batch_size):
                        chunk = [coerce_sqlite_row_for_table(tbl, dict(row)) for row in rows[idx : idx + batch_size]]
                        pg_conn.execute(insert_stmt, chunk)

                    if "id" in cols:
                        pg_conn.execute(
                            text(
                                f"SELECT CASE WHEN pg_get_serial_sequence('{tbl}', 'id') IS NOT NULL THEN "
                                f"setval(pg_get_serial_sequence('{tbl}', 'id'), "
                                f"COALESCE((SELECT MAX(id) FROM {tbl}), 1), true) END"
                            )
                        )
                    pg_conn.commit()
                except Exception as exc:
                    pg_conn.rollback()
                    raise RuntimeError(f"Failed migrating table '{tbl}': {type(exc).__name__}") from exc
                print(f"  - {tbl}: {len(rows)} records migrated cleanly.")

        print("[5/5] Verifying post-migration row-count parity across all 21 tables...")
        mismatches = verify_migration_parity(sqlite_conn, pg_engine)
        if mismatches:
            raise RuntimeError(f"Row count mismatches after migration: {mismatches}")
    finally:
        sqlite_conn.close()
        pg_engine.dispose()

    print("\n[SUCCESS] All 21 tables safely migrated & parity-verified in PostgreSQL!")


if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else None
    migrate(target_url=url)
