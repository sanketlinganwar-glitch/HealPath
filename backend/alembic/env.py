"""Alembic migration environment for HealPath / QueueCare (SQLite & PostgreSQL)."""

from __future__ import annotations

import os
import sys
from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, event, pool

# Ensure repository root is importable regardless of cwd
_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from backend.db import Base, normalize_database_url  # noqa: E402
import backend.models  # noqa: E402, F401 - register all 21 ORM models on Base.metadata

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def get_migration_url() -> str:
    """Resolve database URL from -x db_url, ALEMBIC_DATABASE_URL, Config, or DATABASE_URL."""
    x_args = context.get_x_argument(as_dictionary=True)
    cfg_url = (config.get_main_option("sqlalchemy.url") or "").strip()
    raw = (
        x_args.get("db_url")
        or os.getenv("ALEMBIC_DATABASE_URL")
        or cfg_url
        or os.getenv("DATABASE_URL")
    )
    if raw and raw.strip():
        return normalize_database_url(raw)
    return normalize_database_url(None)


def _attach_sqlite_pragmas(eng) -> None:
    if eng.dialect.name != "sqlite":
        return

    @event.listens_for(eng, "connect")
    def _on_connect(dbapi_connection, _connection_record):
        cur = dbapi_connection.cursor()
        try:
            # SQLite requires foreign_keys=OFF during batch table rebuilds on referenced tables.
            # Migrations verify referential integrity explicitly with PRAGMA foreign_key_check.
            cur.execute("PRAGMA foreign_keys=OFF")
            cur.execute("PRAGMA busy_timeout=5000")
        finally:
            cur.close()


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode (SQL generation)."""
    url = get_migration_url()
    is_sqlite = url.startswith("sqlite")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        render_as_batch=is_sqlite,
        output_buffer=config.stdout,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    provided_connection = config.attributes.get("connection")
    if provided_connection is not None:
        is_sqlite = provided_connection.dialect.name == "sqlite"
        context.configure(
            connection=provided_connection,
            target_metadata=target_metadata,
            compare_type=True,
            render_as_batch=is_sqlite,
        )
        with context.begin_transaction():
            context.run_migrations()
        return

    url = get_migration_url()
    is_sqlite = url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    connectable = create_engine(
        url,
        poolclass=pool.NullPool,
        connect_args=connect_args,
    )
    _attach_sqlite_pragmas(connectable)

    try:
        with connectable.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                compare_type=True,
                render_as_batch=is_sqlite,
            )

            with context.begin_transaction():
                context.run_migrations()
    finally:
        connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
