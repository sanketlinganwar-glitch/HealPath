"""OTP lifecycle and SMS provider abstraction for patient authentication.

Implements cryptographically random OTP generation, HMAC-SHA256 salted
storage, short TTL, resend cooldowns, attempt limits, single-use invalidation,
and strict production fail-closed behavior when no SMS gateway is configured.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime, timedelta
import hashlib
import hmac
import logging
import os
import re
import secrets
from threading import Lock
from typing import Optional

import httpx
from sqlalchemy.orm import Session

import backend.config as app_config
from backend.models import PatientOTP

logger = logging.getLogger("healpath.otp")

OTP_LENGTH = 6
OTP_TTL_SECONDS = 300
OTP_RESEND_COOLDOWN_SECONDS = 30
OTP_MAX_ATTEMPTS = 5
OTP_MAX_REQUESTS_PER_WINDOW = 5
OTP_WINDOW_SECONDS = 900  # 15 minutes


class OTPError(Exception):
    """Base error for OTP workflow failures with HTTP status metadata."""

    def __init__(self, message: str, status_code: int = 400, retry_after: Optional[int] = None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.retry_after = retry_after


class OTPProviderUnavailableError(OTPError):
    """Raised when production SMS OTP delivery is unconfigured or unavailable."""

    def __init__(self, message: str = "OTP delivery service is not configured for production."):
        super().__init__(message=message, status_code=503)


def normalize_phone(raw_phone: str) -> str:
    """Normalize a phone input into a canonical 10-digit string."""
    digits = re.sub(r"\D+", "", raw_phone or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 10:
        raise OTPError("Please provide a valid 10-digit mobile number.", status_code=422)
    return digits


def mask_phone(phone: str) -> str:
    """Return a privacy-safe masked phone string for audit records."""
    if not phone or len(phone) < 4:
        return "****"
    return f"{'*' * max(0, len(phone) - 4)}{phone[-4:]}"


def _hash_otp(phone: str, otp_code: str) -> str:
    """Compute a keyed HMAC-SHA256 digest of phone + OTP code."""
    payload = f"{phone}:{otp_code}".encode("utf-8")
    return hmac.new(app_config.OTP_HASH_SECRET.encode("utf-8"), payload, hashlib.sha256).hexdigest()


class OTPProvider(ABC):
    """Abstract SMS OTP delivery backend."""

    name: str = "base"

    @abstractmethod
    def send_otp(self, phone: str, otp_code: str) -> None:
        """Deliver the OTP code to the user's phone."""


class TwilioOTPProvider(OTPProvider):
    """Twilio REST API SMS delivery provider."""

    name = "twilio"

    def __init__(self, account_sid: str, auth_token: str, from_number: str):
        self.account_sid = account_sid
        self.auth_token = auth_token
        self.from_number = from_number

    def send_otp(self, phone: str, otp_code: str) -> None:
        to_number = f"+91{phone}" if not phone.startswith("+") else phone
        url = f"https://api.twilio.com/2010-04-01/Accounts/{self.account_sid}/Messages.json"
        body = (
            f"Your HealPath SanjeevanCare verification code is {otp_code}. "
            "Valid for 5 minutes. Do not share this code."
        )
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(
                    url,
                    data={"To": to_number, "From": self.from_number, "Body": body},
                    auth=(self.account_sid, self.auth_token),
                )
            if resp.status_code >= 400:
                logger.error("Twilio OTP delivery failed with status %s", resp.status_code)
                raise OTPProviderUnavailableError("Unable to deliver OTP via SMS gateway.")
        except httpx.HTTPError as exc:
            logger.error("Twilio HTTP error during OTP dispatch: %s", type(exc).__name__)
            raise OTPProviderUnavailableError("Unable to reach SMS OTP gateway.") from exc


class Fast2SMSOTPProvider(OTPProvider):
    """Fast2SMS REST API OTP delivery provider for Indian mobile numbers."""

    name = "fast2sms"

    def __init__(self, api_key: str):
        self.api_key = api_key

    def send_otp(self, phone: str, otp_code: str) -> None:
        url = "https://www.fast2sms.com/dev/bulkV2"
        payload = {
            "route": "otp",
            "variables_values": otp_code,
            "numbers": phone,
        }
        headers = {
            "authorization": self.api_key,
            "Content-Type": "application/json",
        }
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(url, json=payload, headers=headers)
            if resp.status_code >= 400:
                logger.error("Fast2SMS OTP delivery failed with status %s", resp.status_code)
                raise OTPProviderUnavailableError("Unable to deliver OTP via SMS gateway.")
        except httpx.HTTPError as exc:
            logger.error("Fast2SMS HTTP error during OTP dispatch: %s", type(exc).__name__)
            raise OTPProviderUnavailableError("Unable to reach SMS OTP gateway.") from exc


class DevMockOTPProvider(OTPProvider):
    """Development/testing OTP sink that NEVER operates in production."""

    name = "dev_mock"
    _lock = Lock()
    _store: dict[str, str] = {}

    def send_otp(self, phone: str, otp_code: str) -> None:
        if app_config.is_production():
            raise OTPProviderUnavailableError("Mock OTP provider is permanently disabled in production.")
        with self._lock:
            self._store[phone] = otp_code
        # Never log plaintext OTPs or full phone numbers.
        logger.info("DevMockOTPProvider queued verification code for phone=%s", mask_phone(phone))

    @classmethod
    def get_last_otp_for_test(cls, raw_phone: str) -> Optional[str]:
        if app_config.is_production():
            raise RuntimeError("Mock OTP inspection is forbidden in production.")
        phone = normalize_phone(raw_phone)
        with cls._lock:
            return cls._store.get(phone)

    @classmethod
    def clear(cls) -> None:
        with cls._lock:
            cls._store.clear()


def get_otp_provider() -> OTPProvider:
    """Resolve the active OTP SMS provider, failing closed in production."""
    twilio_sid = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
    twilio_token = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
    twilio_from = os.getenv("TWILIO_FROM_NUMBER", "").strip()
    if twilio_sid and twilio_token and twilio_from:
        return TwilioOTPProvider(twilio_sid, twilio_token, twilio_from)

    fast2sms_key = os.getenv("FAST2SMS_API_KEY", "").strip()
    if fast2sms_key:
        return Fast2SMSOTPProvider(fast2sms_key)

    if app_config.is_production():
        raise OTPProviderUnavailableError(
            "SMS OTP gateway is not configured in production. Configure TWILIO_* or FAST2SMS_API_KEY."
        )

    return DevMockOTPProvider()


def get_dev_otp_for_testing(raw_phone: str) -> Optional[str]:
    """Retrieve the latest mocked OTP during automated non-production testing."""
    return DevMockOTPProvider.get_last_otp_for_test(raw_phone)


def clear_dev_otps() -> None:
    """Clear in-memory mocked OTPs during tests."""
    DevMockOTPProvider.clear()


def request_patient_otp(
    db: Session,
    raw_phone: str,
    request_ip: Optional[str] = None,
    purpose: str = "patient_login",
) -> dict:
    """Generate, hash-store, and dispatch a single-use short-lived patient OTP."""
    phone = normalize_phone(raw_phone)
    provider = get_otp_provider()

    now = datetime.now()
    window_start = now - timedelta(seconds=OTP_WINDOW_SECONDS)

    recent_otps = (
        db.query(PatientOTP)
        .filter(
            PatientOTP.phone == phone,
            PatientOTP.purpose == purpose,
            PatientOTP.created_at >= window_start,
        )
        .order_by(PatientOTP.created_at.desc(), PatientOTP.id.desc())
        .all()
    )

    if len(recent_otps) >= OTP_MAX_REQUESTS_PER_WINDOW:
        oldest_in_window = recent_otps[-1].created_at
        retry_after = max(1, int(OTP_WINDOW_SECONDS - (now - oldest_in_window).total_seconds()))
        raise OTPError(
            "Too many OTP requests for this phone number. Please try again later.",
            status_code=429,
            retry_after=retry_after,
        )

    if recent_otps:
        elapsed = (now - recent_otps[0].created_at).total_seconds()
        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            retry_after = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))
            raise OTPError(
                f"Please wait {retry_after}s before requesting another OTP.",
                status_code=429,
                retry_after=retry_after,
            )

    # Invalidate previously unused OTPs before issuing a new code.
    (
        db.query(PatientOTP)
        .filter(
            PatientOTP.phone == phone,
            PatientOTP.purpose == purpose,
            PatientOTP.is_used.is_(False),
        )
        .update({"is_used": True, "used_at": now}, synchronize_session=False)
    )

    otp_code = f"{secrets.randbelow(10 ** OTP_LENGTH):0{OTP_LENGTH}d}"
    otp_record = PatientOTP(
        phone=phone,
        otp_hash=_hash_otp(phone, otp_code),
        purpose=purpose,
        expires_at=now + timedelta(seconds=OTP_TTL_SECONDS),
        attempts=0,
        max_attempts=OTP_MAX_ATTEMPTS,
        is_used=False,
        created_at=now,
        request_ip=request_ip,
    )
    db.add(otp_record)
    db.flush()

    try:
        provider.send_otp(phone, otp_code)
    except Exception:
        db.rollback()
        raise

    db.commit()

    return {
        "status": "otp_sent",
        "message": "Verification code sent to your registered mobile number.",
        "expires_in_seconds": OTP_TTL_SECONDS,
        "resend_cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
        "delivery_channel": "sms" if provider.name != "dev_mock" else "dev_mock",
    }


def verify_patient_otp(
    db: Session,
    raw_phone: str,
    otp_code: str,
    purpose: str = "patient_login",
) -> None:
    """Verify a submitted OTP, enforcing attempt limits, expiration, and single-use."""
    phone = normalize_phone(raw_phone)
    cleaned_otp = (otp_code or "").strip()
    if not cleaned_otp or not cleaned_otp.isdigit() or len(cleaned_otp) != OTP_LENGTH:
        raise OTPError("Invalid OTP format.", status_code=401)

    now = datetime.now()
    latest = (
        db.query(PatientOTP)
        .filter(PatientOTP.phone == phone, PatientOTP.purpose == purpose)
        .order_by(PatientOTP.created_at.desc(), PatientOTP.id.desc())
        .first()
    )

    if not latest:
        raise OTPError("No active OTP found. Please request a new code.", status_code=401)

    if latest.is_used:
        raise OTPError("OTP has already been used or invalidated. Please request a new code.", status_code=401)

    if latest.expires_at < now:
        latest.is_used = True
        db.commit()
        raise OTPError("OTP has expired. Please request a new code.", status_code=401)

    if latest.attempts >= latest.max_attempts:
        latest.is_used = True
        db.commit()
        raise OTPError("Maximum OTP verification attempts exceeded. Please request a new code.", status_code=429)

    submitted_hash = _hash_otp(phone, cleaned_otp)
    if not hmac.compare_digest(latest.otp_hash, submitted_hash):
        latest.attempts += 1
        if latest.attempts >= latest.max_attempts:
            latest.is_used = True
            db.commit()
            raise OTPError(
                "Maximum OTP verification attempts exceeded. Please request a new code.",
                status_code=429,
            )
        remaining = latest.max_attempts - latest.attempts
        db.commit()
        raise OTPError(f"Invalid OTP code. {remaining} attempt(s) remaining.", status_code=401)

    # Mark used atomically to eliminate replay / double-verify races.
    updated_rows = (
        db.query(PatientOTP)
        .filter(PatientOTP.id == latest.id, PatientOTP.is_used.is_(False))
        .update({"is_used": True, "used_at": now}, synchronize_session=False)
    )
    db.commit()
    if updated_rows != 1:
        raise OTPError("OTP has already been used.", status_code=401)
