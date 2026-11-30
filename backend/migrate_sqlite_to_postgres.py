"""
Database Migration Utility: SQLite (queuecare.db) -> Cloud PostgreSQL (Neon / Supabase / Render)
Safely migrates all clinical and security tables non-destructively (ON CONFLICT DO NOTHING)
and synchronizes PostgreSQL primary key sequences.
"""
import os
import sys
import sqlite3
from sqlalchemy import text

from backend.db import Base, build_engine, normalize_database_url, migrate_db
import backend.models  # noqa: F401 - Registers all ORM models


def migrate(sqlite_path="backend/queuecare.db", target_url=None):
    raw_url = target_url or os.getenv("DATABASE_URL")
    if not raw_url or not (raw_url.startswith("postgres://") or raw_url.startswith("postgresql")):
        print("[ERROR] TARGET DATABASE_URL must be a valid PostgreSQL connection string.")
        print("Usage: python backend/migrate_sqlite_to_postgres.py <POSTGRES_DATABASE_URL>")
        sys.exit(1)

    normalized_url = normalize_database_url(raw_url)
    print(f"[1/4] Connecting to SQLite source: {sqlite_path}")
    sqlite_conn = sqlite3.connect(sqlite_path)
    sqlite_conn.row_factory = sqlite3.Row
    sqlite_cur = sqlite_conn.cursor()

    print("[2/4] Connecting to Target Cloud PostgreSQL...")
    pg_engine = build_engine(normalized_url)

    print("[3/4] Creating schema tables and additive columns in PostgreSQL...")
    Base.metadata.create_all(bind=pg_engine)
    migrate_db(pg_engine)

    # Table migration order respecting foreign key constraints
    tables_order = [
        "departments",
        "doctors",
        "patients",
        "users",
        "appointments",
        "tokens",
        "ot_schedule",
        "prescriptions",
        "messages",
        "emergency_audit_logs",
        "notification_logs",
        "patient_feedbacks",
        "prescription_verification_logs",
        "hardware_devices",
        "patient_otps",
        "security_audit_logs",
        "revoked_tokens",
    ]

    print("[4/4] Transferring records and syncing PostgreSQL sequences...")
    try:
        with pg_engine.connect() as pg_conn:
            for tbl in tables_order:
                exists_row = sqlite_cur.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                    (tbl,),
                ).fetchone()
                if not exists_row:
                    continue

                rows = sqlite_cur.execute(f"SELECT * FROM {tbl}").fetchall()
                if not rows:
                    print(f"  - {tbl}: 0 records (skipped)")
                    continue

                cols = rows[0].keys()
                col_names = ", ".join(cols)
                placeholders = ", ".join([f":{col}" for col in cols])
                insert_stmt = text(
                    f"INSERT INTO {tbl} ({col_names}) VALUES ({placeholders}) ON CONFLICT DO NOTHING"
                )

                records = [dict(row) for row in rows]
                pg_conn.execute(insert_stmt, records)

                if "id" in cols:
                    pg_conn.execute(
                        text(
                            f"SELECT setval(pg_get_serial_sequence('{tbl}', 'id'), "
                            f"COALESCE((SELECT MAX(id) FROM {tbl}), 1), true)"
                        )
                    )
                pg_conn.commit()
                print(f"  - {tbl}: {len(records)} records migrated cleanly.")
    finally:
        sqlite_conn.close()

    print("\n[SUCCESS] All records safely migrated from SQLite to PostgreSQL!")


if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else None
    migrate(target_url=url)
