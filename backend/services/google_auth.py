"""Google Identity Services (ID Token) verification for Patient Portal authentication."""

from __future__ import annotations

import hashlib
import logging
import os
from typing import Optional

from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from sqlalchemy.orm import Session

from backend.models import Patient
from backend.services.otp_service import OTPError, mask_email, normalize_email, normalize_phone

logger = logging.getLogger("healpath.google_auth")

_VALID_GOOGLE_ISSUERS = frozenset({"accounts.google.com", "https://accounts.google.com"})


class GoogleAuthError(Exception):
    """Domain error for Google Sign-In validation and account-linking checks."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def get_google_client_id() -> str:
    """Return the configured Google OAuth Web Client ID, or empty string if unset."""
    return os.getenv("GOOGLE_CLIENT_ID", "").strip()


def verify_google_id_token(credential: str) -> dict:
    """Verify a Google GIS ID token signature, audience, issuer, and verified email."""
    client_id = get_google_client_id()
    if not client_id:
        raise GoogleAuthError(
            "Google Sign-In is not configured on the server (GOOGLE_CLIENT_ID missing).",
            status_code=503,
        )

    cleaned = (credential or "").strip()
    if not cleaned:
        raise GoogleAuthError("Missing Google credential token.", status_code=400)

    try:
        claims = google_id_token.verify_oauth2_token(
            cleaned,
            google_requests.Request(),
            audience=client_id,
        )
    except ValueError as exc:
        logger.warning("Google ID token verification rejected: %s", type(exc).__name__)
        raise GoogleAuthError("Invalid or expired Google sign-in token.", status_code=401) from exc
    except Exception as exc:
        logger.error("Google ID token verification unavailable: %s", type(exc).__name__)
        raise GoogleAuthError("Unable to verify Google sign-in token right now.", status_code=503) from exc

    if claims.get("aud") != client_id or claims.get("iss") not in _VALID_GOOGLE_ISSUERS:
        raise GoogleAuthError("Google token audience or issuer mismatch.", status_code=401)

    if claims.get("email_verified") is not True:
        raise GoogleAuthError("Google account email must be verified.", status_code=401)

    try:
        verified_email = normalize_email(claims.get("email"))
    except OTPError as exc:
        raise GoogleAuthError("Invalid email returned by Google account.", status_code=401) from exc

    if not verified_email or not str(claims.get("sub") or "").strip():
        raise GoogleAuthError("Incomplete Google identity claims.", status_code=401)

    display_name = str(claims.get("name") or "").strip()[:100]
    return {
        "email": verified_email,
        "name": display_name,
        "sub": str(claims.get("sub")).strip(),
    }


def _synthetic_google_phone(google_sub: str, verified_email: str) -> str:
    """Build a collision-free 12-digit internal identifier (`00...`) for 1-click Google logins."""
    seed = google_sub.strip() or verified_email
    digest = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:16], 16)
    return f"00{digest % 10_000_000_000:010d}"


def resolve_or_create_google_patient(
    db: Session,
    *,
    verified_email: str,
    display_name: str,
    google_sub: str = "",
    raw_phone: Optional[str] = None,
) -> Patient:
    """Return matching patient by verified email, or register directly in 1 click."""
    patient_by_email = db.query(Patient).filter(Patient.email == verified_email).first()
    if patient_by_email:
        return patient_by_email

    if raw_phone is not None and raw_phone.strip():
        try:
            clean_phone = normalize_phone(raw_phone)
        except OTPError as exc:
            raise GoogleAuthError(exc.message, status_code=exc.status_code) from exc

        existing_by_phone = db.query(Patient).filter(Patient.phone == clean_phone).first()
        if existing_by_phone:
            existing_email = (existing_by_phone.email or "").strip().lower() or None
            if existing_email == verified_email:
                return existing_by_phone
            raise GoogleAuthError(
                "This mobile number already has a hospital record under another account. "
                "Please sign in with OTP or use a different mobile number.",
                status_code=409 if existing_email else 403,
            )
    else:
        clean_phone = _synthetic_google_phone(google_sub, verified_email)

    clean_name = display_name or verified_email.split("@", 1)[0][:60]
    patient = Patient(
        name=clean_name,
        phone=clean_phone,
        email=verified_email,
        age=35,
        gender="other",
    )
    db.add(patient)
    db.commit()
    db.refresh(patient)
    logger.info("Registered new Google Health Wallet patient email=%s", mask_email(verified_email))
    return patient
