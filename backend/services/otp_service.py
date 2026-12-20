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
from backend.models import Patient, PatientOTP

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


def is_synthetic_google_phone(raw_phone: Optional[str]) -> bool:
    """Return True when value matches the 12-digit `00...` synthetic Google patient identifier."""
    digits = re.sub(r"\D+", "", raw_phone or "")
    return len(digits) == 12 and digits.startswith("00")


def normalize_patient_phone_or_key(raw_phone: str) -> str:
    """Normalize either a canonical 10-digit phone or a 12-digit `00...` synthetic Google key."""
    digits = re.sub(r"\D+", "", raw_phone or "")
    if len(digits) == 12 and digits.startswith("00"):
        return digits
    return normalize_phone(raw_phone)


def mask_phone(phone: str) -> str:
    """Return a privacy-safe masked phone string for audit records."""
    if not phone or len(phone) < 4:
        return "****"
    return f"{'*' * max(0, len(phone) - 4)}{phone[-4:]}"


def normalize_email(raw_email: Optional[str]) -> Optional[str]:
    """Normalize and validate an optional email address for Email OTP fallback."""
    cleaned = (raw_email or "").strip().lower()
    if not cleaned:
        return None
    if len(cleaned) > 120 or not re.match(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$", cleaned):
        raise OTPError("Please provide a valid email address.", status_code=422)
    return cleaned


def mask_email(email: str) -> str:
    """Return a privacy-safe masked email address for logs and user status notices."""
    if "@" not in (email or ""):
        return "***"
    local, domain = email.split("@", 1)
    prefix = local[0] if local else "*"
    return f"{prefix}***@{domain}"


def _hash_otp(phone: str, otp_code: str) -> str:
    """Compute a keyed HMAC-SHA256 digest of phone + OTP code."""
    payload = f"{phone}:{otp_code}".encode("utf-8")
    return hmac.new(app_config.OTP_HASH_SECRET.encode("utf-8"), payload, hashlib.sha256).hexdigest()


class OTPProvider(ABC):
    """Abstract OTP delivery backend."""

    name: str = "base"

    @abstractmethod
    def send_otp(self, target: str, otp_code: str) -> None:
        """Deliver the OTP code to the user's target phone or email."""


class TwilioOTPProvider(OTPProvider):
    """Twilio REST API SMS delivery provider."""

    name = "twilio"

    def __init__(self, account_sid: str, auth_token: str, from_number: str):
        self.account_sid = account_sid
        self.auth_token = auth_token
        self.from_number = from_number

    def send_otp(self, target: str, otp_code: str) -> None:
        to_number = f"+91{target}" if not target.startswith("+") else target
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

    def send_otp(self, target: str, otp_code: str) -> None:
        url = "https://www.fast2sms.com/dev/bulkV2"
        payload = {
            "route": "otp",
            "variables_values": otp_code,
            "numbers": target,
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
            try:
                body = resp.json()
                if isinstance(body, dict) and body.get("return") is False:
                    logger.error("Fast2SMS rejected OTP dispatch cleanly (return=false).")
                    raise OTPProviderUnavailableError("Unable to deliver OTP via SMS gateway.")
            except ValueError:
                pass
        except httpx.HTTPError as exc:
            logger.error("Fast2SMS HTTP error during OTP dispatch: %s", type(exc).__name__)
            raise OTPProviderUnavailableError("Unable to reach SMS OTP gateway.") from exc


class EmailOTPProvider(OTPProvider):
    """HTTPS REST API email OTP delivery (Brevo or Resend, Port 443 Render-free compatible)."""

    def __init__(self, backend: str, api_key: str, from_email: str):
        self.name = backend
        self.api_key = api_key
        self.from_email = from_email

    def _build_request(self, recipient_email: str, otp_code: str) -> tuple[str, dict, dict]:
        subject = "HealPath SanjeevanCare Verification OTP"
        text_body = (
            f"Your HealPath SanjeevanCare verification code is {otp_code}. "
            "Valid for 5 minutes. Do not share this code."
        )
        html_body = (
            "<div style='font-family:sans-serif;max-width:480px;margin:auto;padding:24px;"
            "border:1px solid #d5e7ed;border-radius:16px'>"
            "<h2 style='color:#003B4D;margin-top:0'>HealPath SanjeevanCare OTP</h2>"
            "<p style='color:#334155'>Use this 6-digit verification code to sign in to your Patient Health Wallet:</p>"
            f"<div style='font-size:28px;font-weight:800;letter-spacing:6px;color:#007C9E;"
            f"background:#f4fafc;padding:14px;text-align:center;border-radius:12px'>{otp_code}</div>"
            "<p style='color:#64748b;font-size:12px;margin-bottom:0'>Valid for 5 minutes. Do not share this code with anyone.</p>"
            "</div>"
        )
        if self.name == "brevo":
            return (
                "https://api.brevo.com/v3/smtp/email",
                {
                    "api-key": self.api_key,
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                },
                {
                    "sender": {"name": "HealPath SanjeevanCare", "email": self.from_email},
                    "to": [{"email": recipient_email}],
                    "subject": subject,
                    "textContent": text_body,
                    "htmlContent": html_body,
                },
            )
        return (
            "https://api.resend.com/emails",
            {
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            },
            {
                "from": self.from_email,
                "to": [recipient_email],
                "subject": subject,
                "text": text_body,
                "html": html_body,
            },
        )

    def send_otp(self, target: str, otp_code: str) -> None:
        url, headers, payload = self._build_request(target, otp_code)
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(url, json=payload, headers=headers)
            if resp.status_code >= 400:
                logger.error("%s Email OTP delivery failed with status %s", self.name, resp.status_code)
                raise OTPProviderUnavailableError("Unable to deliver OTP via email gateway.")
        except httpx.HTTPError as exc:
            logger.error("%s HTTP error during Email OTP dispatch: %s", self.name, type(exc).__name__)
            raise OTPProviderUnavailableError("Unable to reach email OTP gateway.") from exc


class DevMockOTPProvider(OTPProvider):
    """Development/testing OTP sink that NEVER operates in production."""

    name = "dev_mock"
    _lock = Lock()
    _store: dict[str, str] = {}

    def send_otp(self, target: str, otp_code: str) -> None:
        if app_config.is_production():
            raise OTPProviderUnavailableError("Mock OTP provider is permanently disabled in production.")
        with self._lock:
            self._store[target] = otp_code
        # Never log plaintext OTPs or full phone numbers.
        logger.info("DevMockOTPProvider queued verification code for phone=%s", mask_phone(target))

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
    """Resolve the active OTP SMS or HTTPS email provider, failing closed in production."""
    twilio_sid = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
    twilio_token = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
    twilio_from = os.getenv("TWILIO_FROM_NUMBER", "").strip()
    if twilio_sid and twilio_token and twilio_from:
        return TwilioOTPProvider(twilio_sid, twilio_token, twilio_from)

    fast2sms_key = os.getenv("FAST2SMS_API_KEY", "").strip()
    if fast2sms_key:
        return Fast2SMSOTPProvider(fast2sms_key)

    brevo_key = os.getenv("BREVO_API_KEY", "").strip()
    from_email = (os.getenv("OTP_FROM_EMAIL") or os.getenv("BREVO_SENDER_EMAIL") or "").strip()
    if brevo_key:
        if not from_email:
            raise OTPProviderUnavailableError(
                "Brevo Email OTP requires OTP_FROM_EMAIL (verified sender email) to be configured."
            )
        return EmailOTPProvider("brevo", brevo_key, from_email)

    resend_key = os.getenv("RESEND_API_KEY", "").strip()
    if resend_key:
        return EmailOTPProvider("resend", resend_key, from_email or "HealPath <onboarding@resend.dev>")

    if app_config.is_production():
        raise OTPProviderUnavailableError(
            "OTP gateway is not configured in production. Configure TWILIO_*, FAST2SMS_API_KEY, BREVO_API_KEY, or RESEND_API_KEY."
        )

    return DevMockOTPProvider()


def get_dev_otp_for_testing(raw_phone: str) -> Optional[str]:
    """Retrieve the latest mocked OTP during automated non-production testing."""
    return DevMockOTPProvider.get_last_otp_for_test(raw_phone)


def clear_dev_otps() -> None:
    """Clear in-memory mocked OTPs during tests."""
    DevMockOTPProvider.clear()


def _resolve_email_otp_target(db: Session, phone: str, submitted_email: Optional[str]) -> str:
    """Resolve and validate the email recipient without allowing cross-account hijacking."""
    existing_patient = db.query(Patient).filter(Patient.phone == phone).first()
    if existing_patient:
        stored_email = (existing_patient.email or "").strip().lower() or None
        if not stored_email:
            raise OTPError(
                "This mobile number already has a record without an email on file. "
                "Please use SMS OTP or ask hospital reception to add your email.",
                status_code=403,
            )
        if submitted_email and submitted_email != stored_email:
            raise OTPError(
                "Entered email does not match the email registered for this mobile number.",
                status_code=403,
            )
        return stored_email

    if not submitted_email:
        raise OTPError(
            "Please enter your email address to receive your verification OTP.",
            status_code=422,
        )
    email_owner = db.query(Patient).filter(Patient.email == submitted_email).first()
    if email_owner and email_owner.phone != phone:
        raise OTPError(
            "This email address is already linked to another mobile number.",
            status_code=409,
        )
    return submitted_email


def request_patient_otp(
    db: Session,
    raw_phone: str,
    request_ip: Optional[str] = None,
    purpose: str = "patient_login",
    raw_email: Optional[str] = None,
) -> dict:
    """Generate, hash-store, and dispatch a single-use short-lived patient OTP."""
    phone = normalize_phone(raw_phone)
    submitted_email = normalize_email(raw_email)
    provider = get_otp_provider()
    is_email_provider = isinstance(provider, EmailOTPProvider)

    delivery_target = (
        _resolve_email_otp_target(db, phone, submitted_email)
        if is_email_provider
        else phone
    )

    now = app_config.get_hospital_now()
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
        email=delivery_target if is_email_provider else None,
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
        provider.send_otp(delivery_target, otp_code)
    except Exception:
        db.rollback()
        raise

    db.commit()

    if is_email_provider:
        masked_target = mask_email(delivery_target)
        return {
            "status": "otp_sent",
            "message": f"Verification code sent to {masked_target}. Check your inbox and spam folder.",
            "expires_in_seconds": OTP_TTL_SECONDS,
            "resend_cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
            "delivery_channel": "email",
            "masked_target": masked_target,
        }

    if provider.name == "dev_mock":
        return {
            "status": "otp_sent",
            "message": "Server running in dev_mock mode without SMS/Email credentials; no live OTP was sent.",
            "expires_in_seconds": OTP_TTL_SECONDS,
            "resend_cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
            "delivery_channel": "dev_mock",
        }

    return {
        "status": "otp_sent",
        "message": "Verification code sent to your registered mobile number.",
        "expires_in_seconds": OTP_TTL_SECONDS,
        "resend_cooldown_seconds": OTP_RESEND_COOLDOWN_SECONDS,
        "delivery_channel": "sms",
    }


def verify_patient_otp(
    db: Session,
    raw_phone: str,
    otp_code: str,
    purpose: str = "patient_login",
) -> Optional[str]:
    """Verify a submitted OTP, enforcing attempt limits, expiration, and single-use."""
    phone = normalize_phone(raw_phone)
    cleaned_otp = (otp_code or "").strip()
    if not cleaned_otp or not cleaned_otp.isdigit() or len(cleaned_otp) != OTP_LENGTH:
        raise OTPError("Invalid OTP format.", status_code=401)

    now = app_config.get_hospital_now()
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
        db.query(PatientOTP).filter(
            PatientOTP.id == latest.id,
            PatientOTP.is_used.is_(False),
            PatientOTP.attempts < PatientOTP.max_attempts,
        ).update({"attempts": PatientOTP.attempts + 1}, synchronize_session=False)
        db.commit()
        db.refresh(latest)
        if latest.attempts >= latest.max_attempts:
            db.query(PatientOTP).filter(PatientOTP.id == latest.id).update(
                {"is_used": True}, synchronize_session=False
            )
            db.commit()
            raise OTPError(
                "Maximum OTP verification attempts exceeded. Please request a new code.",
                status_code=429,
            )
        remaining = max(0, latest.max_attempts - latest.attempts)
        raise OTPError(f"Invalid OTP code. {remaining} attempt(s) remaining.", status_code=401)

    # Mark used atomically (including attempts cap) to eliminate replay / 5th-attempt TOCTOU races.
    updated_rows = (
        db.query(PatientOTP)
        .filter(
            PatientOTP.id == latest.id,
            PatientOTP.is_used.is_(False),
            PatientOTP.attempts < PatientOTP.max_attempts,
        )
        .update({"is_used": True, "used_at": now}, synchronize_session=False)
    )
    db.commit()
    if updated_rows != 1:
        raise OTPError("OTP has already been used.", status_code=401)
    return latest.email
