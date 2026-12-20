import os
import hashlib
import hmac
import secrets
import jwt
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

import backend.config as app_config
from backend.db import get_db
from backend.models import User, Patient, RevokedToken, SecurityAuditLog

ALGORITHM = app_config.JWT_ALGORITHM
ACCESS_TOKEN_EXPIRE_HOURS = app_config.ACCESS_TOKEN_EXPIRE_HOURS

security = HTTPBearer(auto_error=False)

PBKDF2_ITERATIONS = 600_000


def hash_password(password: str) -> str:
    """Generate OWASP-compliant PBKDF2 HMAC SHA-256 hash (600,000 iterations)."""
    salt = os.urandom(16)
    pwd_hash = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${pwd_hash.hex()}"


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify PBKDF2 HMAC SHA-256 hashes (supports upgraded 600k and legacy 100k format)."""
    try:
        if hashed_password.startswith("pbkdf2_sha256$"):
            _, iter_str, salt_hex, hash_hex = hashed_password.split("$", 3)
            iterations = int(iter_str)
            salt = bytes.fromhex(salt_hex)
            expected_hash = hashlib.pbkdf2_hmac("sha256", plain_password.encode("utf-8"), salt, iterations)
            return hmac.compare_digest(expected_hash.hex(), hash_hex)
        salt_hex, hash_hex = hashed_password.split(":")
        salt = bytes.fromhex(salt_hex)
        expected_hash = hashlib.pbkdf2_hmac("sha256", plain_password.encode("utf-8"), salt, 100000)
        return hmac.compare_digest(expected_hash.hex(), hash_hex)
    except Exception:
        return False


def _decode_jwt(token: str) -> dict:
    """Decode and strictly verify algorithm, signature, expiration, issuer, and audience."""
    header = jwt.get_unverified_header(token)
    if header.get("alg") != app_config.JWT_ALGORITHM or app_config.JWT_ALGORITHM not in {"HS256", "HS384", "HS512"}:
        raise jwt.InvalidAlgorithmError("Disallowed JWT signing algorithm")
    return jwt.decode(
        token,
        app_config.JWT_SECRET,
        algorithms=[app_config.JWT_ALGORITHM],
        issuer=app_config.JWT_ISSUER,
        audience=app_config.JWT_AUDIENCE,
        options={"require": ["exp", "sub", "iss", "aud", "token_type"]},
    )


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Generate hardened JWT access token with issuer, audience, jti, and token_type."""
    to_encode = data.copy()
    now_utc = datetime.now(timezone.utc)
    if expires_delta:
        expire = now_utc + expires_delta
    else:
        expire = now_utc + timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)

    token_type = to_encode.get("token_type")
    if not token_type:
        token_type = "patient" if to_encode.get("role") == "patient" else "staff"

    to_encode.update({
        "token_type": token_type,
        "iss": app_config.JWT_ISSUER,
        "aud": app_config.JWT_AUDIENCE,
        "iat": now_utc,
        "exp": expire,
        "jti": secrets.token_urlsafe(12),
    })
    return jwt.encode(to_encode, app_config.JWT_SECRET, algorithm=app_config.JWT_ALGORITHM)


def is_jti_revoked(db: Session, jti: Optional[str]) -> bool:
    """Return True if a token identifier (jti) has been revoked."""
    if not jti:
        return False
    row = db.query(RevokedToken.id).filter(RevokedToken.jti == jti).first()
    return row is not None


def revoke_token_jti(
    db: Session,
    *,
    jti: Optional[str],
    actor_type: str,
    actor_id: Optional[int],
    exp_claim=None,
    reason: str = "logout",
) -> None:
    """Persist token JTI in the revocation table and prune expired revocations."""
    if not jti:
        return
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    # Clean up expired revocation records using UTC consistently with JWT exp
    db.query(RevokedToken).filter(RevokedToken.expires_at < now_utc).delete(synchronize_session=False)

    if is_jti_revoked(db, jti):
        db.commit()
        return

    expires_at = None
    if isinstance(exp_claim, (int, float)):
        expires_at = datetime.fromtimestamp(exp_claim, tz=timezone.utc).replace(tzinfo=None)

    db.add(
        RevokedToken(
            jti=jti,
            actor_type=actor_type,
            actor_id=actor_id,
            expires_at=expires_at,
            revoked_at=now_utc,
            reason=reason[:80],
        )
    )
    db.commit()


def _validate_session_claims(db: Session, payload: dict, actor) -> None:
    """Enforce active account status, JTI revocation blocklist, and session_version match."""
    if not getattr(actor, "is_active", True):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is deactivated",
            headers={"WWW-Authenticate": "Bearer"},
        )

    jti = payload.get("jti")
    if "jti" in payload and (not isinstance(jti, str) or not jti.strip()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token identifier",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if jti and is_jti_revoked(db, jti):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked",
            headers={"WWW-Authenticate": "Bearer"},
        )

    actor_sv = int(getattr(actor, "session_version", 1) or 1)
    token_sv = payload.get("sv")
    if token_sv is not None:
        try:
            if isinstance(token_sv, bool):
                raise ValueError("bool invalid")
            parsed_sv = int(token_sv)
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid session version claim",
                headers={"WWW-Authenticate": "Bearer"},
            )
        if parsed_sv != actor_sv:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has been invalidated; please sign in again",
                headers={"WWW-Authenticate": "Bearer"},
            )
    elif actor_sv > 1:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session version outdated; please sign in again",
            headers={"WWW-Authenticate": "Bearer"},
        )


def get_raw_token_payload(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> dict:
    """Extract and verify JWT payload dictionary (for logout revocation endpoints)."""
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        return _decode_jwt(credentials.credentials)
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )


def log_security_audit(
    db: Session,
    *,
    actor_type: str,
    actor_id: Optional[int],
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    outcome: str = "success",
    detail: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> None:
    """Persist a non-PII security audit record safely without breaking the caller transaction."""
    try:
        entry = SecurityAuditLog(
            actor_type=actor_type,
            actor_id=actor_id,
            action=action,
            resource_type=resource_type,
            resource_id=str(resource_id) if resource_id is not None else None,
            outcome=outcome,
            detail=detail[:250] if detail else None,
            ip_address=ip_address,
        )
        db.add(entry)
        db.commit()
    except Exception:
        db.rollback()


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    """Verify Bearer JWT token and return active staff User object."""
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = credentials.credentials
    try:
        payload = _decode_jwt(token)
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_type = payload.get("token_type")
    if token_type != "staff":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: staff authentication required",
        )

    username: Optional[str] = payload.get("sub")
    if not username:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = db.query(User).filter(User.username == username).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
            headers={"WWW-Authenticate": "Bearer"},
        )
    _validate_session_claims(db, payload, user)
    if user.role not in ("admin", "receptionist", "doctor"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: invalid staff role",
        )
    return user


def require_staff(current_user: User = Depends(get_current_user)) -> User:
    """Require role to be admin, receptionist, or doctor."""
    if current_user.role not in ["admin", "receptionist", "doctor"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: staff role required",
        )
    return current_user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    """Require admin role."""
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: admin role required",
        )
    return current_user


def require_doctor(current_user: User = Depends(get_current_user)) -> User:
    """Require licensed doctor role."""
    if current_user.role != "doctor":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: licensed doctor role required",
        )
    return current_user


def require_clinical_staff(current_user: User = Depends(get_current_user)) -> User:
    """Require clinical/medical role (doctor or admin), blocking receptionist access."""
    if current_user.role not in ["doctor", "admin"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: clinical staff role required",
        )
    return current_user


def get_current_user_optional(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """Optionally verify Bearer staff JWT token; returns User if valid, None otherwise."""
    if not credentials or not credentials.credentials:
        return None
    try:
        payload = _decode_jwt(credentials.credentials)
        if payload.get("token_type") != "staff":
            return None
        username: Optional[str] = payload.get("sub")
        if not username:
            return None
        user = db.query(User).filter(User.username == username).first()
        if user and user.role in ["admin", "receptionist", "doctor"]:
            _validate_session_claims(db, payload, user)
            return user
        return None
    except Exception:
        return None


def get_current_patient(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> Patient:
    """Verify Bearer patient JWT token strictly by patient_id and return Patient."""
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing patient authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = credentials.credentials
    try:
        payload = _decode_jwt(token)
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Patient session token has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate patient credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_type = payload.get("token_type")
    role = payload.get("role")
    if token_type != "patient" or role != "patient":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: patient authentication required",
        )

    patient_id = payload.get("patient_id")
    expected_sub = f"patient:{patient_id}" if patient_id is not None else None
    if not isinstance(patient_id, int) or payload.get("sub") != expected_sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid patient token subject",
            headers={"WWW-Authenticate": "Bearer"},
        )

    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Patient record not found",
            headers={"WWW-Authenticate": "Bearer"},
        )
    _validate_session_claims(db, payload, patient)
    return patient


def get_current_actor(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> dict:
    """Return verified actor dict for either staff User or patient Patient."""
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = credentials.credentials
    try:
        payload = _decode_jwt(token)
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_type = payload.get("token_type")
    role = payload.get("role")

    if token_type == "patient" and role == "patient":
        patient_id = payload.get("patient_id")
        if not isinstance(patient_id, int) or payload.get("sub") != f"patient:{patient_id}":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid patient token identity",
                headers={"WWW-Authenticate": "Bearer"},
            )
        patient = db.query(Patient).filter(Patient.id == patient_id).first()
        if not patient:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Patient record not found",
                headers={"WWW-Authenticate": "Bearer"},
            )
        _validate_session_claims(db, payload, patient)
        return {"type": "patient", "patient": patient, "role": "patient"}

    if token_type == "staff":
        username = payload.get("sub")
        user = db.query(User).filter(User.username == username).first()
        if not user or user.role not in ["admin", "receptionist", "doctor"]:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Staff record not found",
                headers={"WWW-Authenticate": "Bearer"},
            )
        _validate_session_claims(db, payload, user)
        return {"type": "staff", "user": user, "role": user.role}

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Access forbidden: invalid actor role",
    )


def get_current_actor_optional(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> Optional[dict]:
    """Optionally resolve verified actor dict; returns None when absent or invalid."""
    if not credentials or not credentials.credentials:
        return None
    try:
        return get_current_actor(credentials=credentials, db=db)
    except HTTPException:
        return None


def sign_qr_value(value: str) -> str:
    """Compute keyed HMAC-SHA256 signature for self-check-in QR identifiers using QR_SECRET."""
    cleaned = (value or "").strip()
    return hmac.new(
        app_config.QR_SECRET.encode("utf-8"),
        cleaned.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_qr_signature(value: str, sig: str) -> bool:
    """Constant-time verification of a QR HMAC-SHA256 signature."""
    if not value or not sig:
        return False
    expected = sign_qr_value(value)
    return hmac.compare_digest(expected, sig.strip())


def build_signed_uhid_checkin_path(uhid: Optional[str]) -> Optional[str]:
    """Return signed relative check-in path (?uhid=...&sig=...) for Patient Health Card QR codes."""
    if not uhid or not str(uhid).strip():
        return None
    from urllib.parse import urlencode
    cleaned = str(uhid).strip()
    sig = sign_qr_value(cleaned)
    return f"/checkin?{urlencode({'uhid': cleaned, 'sig': sig})}"


