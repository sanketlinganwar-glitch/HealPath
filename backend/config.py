import os
import secrets
import logging
from datetime import datetime, date, timedelta, timezone as dt_timezone
from typing import List
from dotenv import load_dotenv

try:
    from zoneinfo import ZoneInfo
except ImportError:
    ZoneInfo = None  # pragma: no cover

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))

logger = logging.getLogger("healpath.security")

ENV = os.getenv("ENV", "development").strip().lower()
IS_PRODUCTION = ENV == "production"

APP_TIMEZONE = (os.getenv("APP_TIMEZONE") or "Asia/Kolkata").strip() or "Asia/Kolkata"
_IST_FALLBACK = dt_timezone(timedelta(hours=5, minutes=30), name="IST")


def get_app_timezone():
    """Resolve the hospital's configured application timezone (default Asia/Kolkata, IST +05:30)."""
    tz_name = (os.getenv("APP_TIMEZONE") or APP_TIMEZONE or "Asia/Kolkata").strip() or "Asia/Kolkata"
    if ZoneInfo is not None:
        try:
            return ZoneInfo(tz_name)
        except Exception:
            pass
    if tz_name.upper() == "UTC":
        return dt_timezone.utc
    return _IST_FALLBACK


def get_hospital_now() -> datetime:
    """Return current naive wall-clock datetime in the configured hospital timezone."""
    return datetime.now(get_app_timezone()).replace(tzinfo=None)


def get_hospital_today() -> date:
    """Return current calendar date in the configured hospital timezone."""
    return get_hospital_now().date()


def is_production() -> bool:
    """Return True if running in production mode (supports runtime test overrides)."""
    return bool(IS_PRODUCTION or os.getenv("ENV", "").strip().lower() == "production")

# JWT & Cryptographic Signing Secrets (RFC 7518 HS256 >= 32 bytes in production)
def resolve_hmac_secret(
    raw_value: str,
    *,
    label: str,
    dev_fallback: str,
    production_mode: bool | None = None,
    inherited_fallback: str | None = None,
) -> str:
    """Resolve an HMAC secret with >=32-byte production enforcement and safe dev fallback."""
    in_prod = IS_PRODUCTION if production_mode is None else bool(production_mode)
    candidate = (raw_value or "").strip()
    if in_prod:
        if len(candidate) >= 32:
            return candidate
        if inherited_fallback and len(inherited_fallback) >= 32:
            logger.warning(
                "[SECURITY] %s unset or under 32 bytes in ENV=production; set an independent >=32-char secret.",
                label,
            )
            return inherited_fallback
        logger.critical(
            "[SECURITY] %s missing or under 32 bytes in ENV=production; generated ephemeral runtime secret.",
            label,
        )
        return secrets.token_urlsafe(48)

    if len(candidate) >= 32:
        return candidate
    if len(candidate) >= 16:
        logger.warning(
            "[SECURITY] %s is under 32 bytes; rotate to >= 32 random characters for RFC 7518 HS256 compliance.",
            label,
        )
        return candidate
    if candidate:
        logger.warning(
            "[SECURITY] %s is under 16 bytes in non-production; using development fallback.",
            label,
        )
    else:
        logger.warning("[SECURITY] Using development-only %s fallback (non-production).", label)
    return dev_fallback


_raw_jwt_secret = os.getenv("JWT_SECRET") or os.getenv("JWT_SECRET_KEY") or ""
JWT_SECRET = resolve_hmac_secret(
    _raw_jwt_secret,
    label="JWT_SECRET",
    dev_fallback="healpath_dev_only_secret_key_not_for_production_2026",
)

JWT_ALGORITHM = "HS256"
JWT_ISSUER = os.getenv("JWT_ISSUER", "healpath-api")
JWT_AUDIENCE = os.getenv("JWT_AUDIENCE", "healpath-clients")
ACCESS_TOKEN_EXPIRE_HOURS = int(os.getenv("ACCESS_TOKEN_EXPIRE_HOURS", "12"))

_raw_otp_secret = os.getenv("OTP_HASH_SECRET") or ""
OTP_HASH_SECRET = resolve_hmac_secret(
    _raw_otp_secret,
    label="OTP_HASH_SECRET",
    dev_fallback=JWT_SECRET,
    inherited_fallback=JWT_SECRET if _raw_otp_secret == "" else None,
)

_raw_qr_secret = os.getenv("QR_SECRET") or ""
QR_SECRET = resolve_hmac_secret(
    _raw_qr_secret,
    label="QR_SECRET",
    dev_fallback="healpath_qr_checkin_secret_key_2026",
)

_DEV_SECRET_PLACEHOLDERS = {
    "healpath_dev_only_secret_key_not_for_production_2026",
    "healpath_qr_checkin_secret_key_2026",
}


def assert_production_secrets() -> None:
    """Fail fast on application startup if ENV=production lacks independent >=32-byte secrets."""
    if not is_production():
        return
    jwt_val = (os.getenv("JWT_SECRET") or os.getenv("JWT_SECRET_KEY") or "").strip()
    otp_val = (os.getenv("OTP_HASH_SECRET") or "").strip()
    qr_val = (os.getenv("QR_SECRET") or "").strip()
    invalid: List[str] = []
    for label, val in (("JWT_SECRET", jwt_val), ("OTP_HASH_SECRET", otp_val), ("QR_SECRET", qr_val)):
        if len(val) < 32 or val in _DEV_SECRET_PLACEHOLDERS:
            invalid.append(label)
    if invalid:
        raise RuntimeError(
            f"Fatal startup security error: {', '.join(invalid)} must each be set to a unique >=32-byte secret when ENV=production."
        )
    if len({jwt_val, otp_val, qr_val}) < 3:
        raise RuntimeError(
            "Fatal startup security error: JWT_SECRET, OTP_HASH_SECRET, and QR_SECRET must be distinct values when ENV=production."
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
TRUSTED_PROXY_CIDRS = _parse_csv_env(
    "TRUSTED_PROXY_CIDRS",
    ["127.0.0.1/32", "::1/128", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10"],
)

ENABLE_API_DOCS = os.getenv("ENABLE_API_DOCS", "false" if IS_PRODUCTION else "true").strip().lower() == "true"
MAX_REQUEST_BODY_BYTES = int(os.getenv("MAX_REQUEST_BODY_BYTES", str(2 * 1024 * 1024)))

# PostgreSQL Pool & Redis Distributed Rate Limiting
DB_POOL_SIZE = int(os.getenv("DB_POOL_SIZE", "5"))
DB_MAX_OVERFLOW = int(os.getenv("DB_MAX_OVERFLOW", "10"))
REDIS_URL = (os.getenv("REDIS_URL") or "").strip()
RATE_LIMIT_FAIL_CLOSED = os.getenv("RATE_LIMIT_FAIL_CLOSED", "false").strip().lower() == "true"
