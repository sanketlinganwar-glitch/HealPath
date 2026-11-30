import os
import secrets
import logging
from typing import List
from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))

logger = logging.getLogger("healpath.security")

ENV = os.getenv("ENV", "development").strip().lower()
IS_PRODUCTION = ENV == "production"


def is_production() -> bool:
    """Return True if running in production mode (supports runtime test overrides)."""
    return bool(IS_PRODUCTION or os.getenv("ENV", "").strip().lower() == "production")

# JWT & Cryptographic Signing Secrets
_raw_jwt_secret = (os.getenv("JWT_SECRET") or os.getenv("JWT_SECRET_KEY") or "").strip()
if _raw_jwt_secret and len(_raw_jwt_secret) >= 16:
    JWT_SECRET = _raw_jwt_secret
elif IS_PRODUCTION:
    # Never fall back to a static predictable string in production
    JWT_SECRET = secrets.token_urlsafe(48)
    logger.critical(
        "[SECURITY] JWT_SECRET missing or too short in ENV=production; generated ephemeral runtime secret."
    )
else:
    JWT_SECRET = "healpath_dev_only_secret_key_not_for_production_2026"
    logger.warning("[SECURITY] Using development-only JWT_SECRET fallback (non-production).")

JWT_ALGORITHM = "HS256"
JWT_ISSUER = os.getenv("JWT_ISSUER", "healpath-api")
JWT_AUDIENCE = os.getenv("JWT_AUDIENCE", "healpath-clients")
ACCESS_TOKEN_EXPIRE_HOURS = int(os.getenv("ACCESS_TOKEN_EXPIRE_HOURS", "12"))

OTP_HASH_SECRET = (os.getenv("OTP_HASH_SECRET") or "").strip() or JWT_SECRET
QR_SECRET = (os.getenv("QR_SECRET") or "").strip() or (
    secrets.token_urlsafe(32) if IS_PRODUCTION else "healpath_qr_checkin_secret_key_2026"
)

# Public Frontend Origin for QR links, PDFs, and Notifications
FRONTEND_BASE_URL = os.getenv(
    "FRONTEND_BASE_URL",
    "https://sanketlinganwar-glitch.github.io/HealPath" if IS_PRODUCTION else "http://localhost:5173",
).rstrip("/")


def _parse_csv_env(env_name: str, defaults: List[str]) -> List[str]:
    raw = (os.getenv(env_name) or "").strip()
    if not raw:
        return defaults
    items = [item.strip() for item in raw.split(",") if item.strip() and item.strip() != "*"]
    return items if items else defaults


CORS_ALLOWED_ORIGINS = _parse_csv_env(
    "CORS_ALLOWED_ORIGINS",
    ["https://sanketlinganwar-glitch.github.io"]
    if IS_PRODUCTION
    else [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "https://sanketlinganwar-glitch.github.io",
    ],
)

TRUSTED_HOSTS = _parse_csv_env(
    "TRUSTED_HOSTS",
    ["healpath-2.onrender.com", "localhost", "127.0.0.1", "testserver"],
)

ENABLE_API_DOCS = os.getenv("ENABLE_API_DOCS", "false" if IS_PRODUCTION else "true").strip().lower() == "true"
MAX_REQUEST_BODY_BYTES = int(os.getenv("MAX_REQUEST_BODY_BYTES", str(2 * 1024 * 1024)))

# PostgreSQL Pool & Redis Distributed Rate Limiting
DB_POOL_SIZE = int(os.getenv("DB_POOL_SIZE", "5"))
DB_MAX_OVERFLOW = int(os.getenv("DB_MAX_OVERFLOW", "10"))
REDIS_URL = (os.getenv("REDIS_URL") or "").strip()
RATE_LIMIT_FAIL_CLOSED = os.getenv("RATE_LIMIT_FAIL_CLOSED", "false").strip().lower() == "true"
