from fastapi import APIRouter, Body, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.models import User
from backend.schemas import ChangePasswordRequest, LoginRequest, LoginResponse, LogoutRequest
from backend.auth import (
    create_access_token,
    get_current_user,
    get_raw_token_payload,
    hash_password,
    log_security_audit,
    revoke_token_jti,
    verify_password,
)
from backend.rate_limit import rate_limit, rate_limiter, get_client_ip

router = APIRouter(prefix="/api/auth", tags=["auth"])


_DUMMY_PASSWORD_HASH = hash_password("healpath_constant_time_dummy_secret")


@router.post(
    "/login",
    response_model=LoginResponse,
    dependencies=[Depends(rate_limit(scope="staff_login", max_requests=20, window_seconds=60))],
)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    """Authenticate active staff/doctor/admin user and issue versioned JWT bearer token."""
    client_ip = get_client_ip(request)
    normalized_user = (payload.username or "").strip().lower()
    if normalized_user:
        rate_limiter.check(f"staff_login_acct:{client_ip}:{normalized_user}", max_requests=15, window_seconds=60)
    user = db.query(User).filter(User.username == payload.username).first()
    password_valid = verify_password(payload.password, user.password_hash if user else _DUMMY_PASSWORD_HASH)
    if not user or not password_valid:
        log_security_audit(
            db,
            actor_type="staff",
            actor_id=user.id if user else None,
            action="staff_login",
            resource_type="auth",
            resource_id=payload.username,
            outcome="denied",
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    if not getattr(user, "is_active", True):
        log_security_audit(
            db,
            actor_type=user.role,
            actor_id=user.id,
            action="staff_login",
            resource_type="auth",
            resource_id=str(user.id),
            outcome="denied",
            detail="Deactivated staff account blocked",
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Staff account is deactivated. Contact administrator.",
        )

    access_token = create_access_token(
        data={
            "sub": user.username,
            "user_id": user.id,
            "role": user.role,
            "name": user.name,
            "doctor_id": user.doctor_id,
            "sv": int(getattr(user, "session_version", 1) or 1),
            "token_type": "staff",
        }
    )

    log_security_audit(
        db,
        actor_type=user.role,
        actor_id=user.id,
        action="staff_login",
        resource_type="auth",
        resource_id=str(user.id),
        outcome="success",
        ip_address=client_ip,
    )

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user_id": user.id,
        "role": user.role,
        "name": user.name,
        "doctor_id": user.doctor_id,
    }


@router.post("/logout")
def staff_logout(
    request: Request,
    payload: LogoutRequest = Body(default=LogoutRequest()),
    current_user: User = Depends(get_current_user),
    token_payload: dict = Depends(get_raw_token_payload),
    db: Session = Depends(get_db),
):
    """Revoke current staff JWT (and optionally invalidate all active staff sessions)."""
    if payload.all_sessions:
        current_user.session_version = int(getattr(current_user, "session_version", 1) or 1) + 1
        db.commit()

    revoke_token_jti(
        db,
        jti=token_payload.get("jti"),
        actor_type=current_user.role,
        actor_id=current_user.id,
        exp_claim=token_payload.get("exp"),
        reason="logout_all" if payload.all_sessions else "logout",
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="staff_logout",
        resource_type="auth",
        resource_id=str(current_user.id),
        outcome="success",
        detail=f"all_sessions={payload.all_sessions}",
        ip_address=get_client_ip(request),
    )
    return {"status": "success", "message": "Session revoked cleanly."}


@router.post(
    "/change-password",
    dependencies=[Depends(rate_limit(scope="staff_change_pw", max_requests=10, window_seconds=60))],
)
def change_staff_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    token_payload: dict = Depends(get_raw_token_payload),
    db: Session = Depends(get_db),
):
    """Update authenticated staff password and invalidate all prior JWT sessions."""
    client_ip = get_client_ip(request)
    if not verify_password(payload.current_password, current_user.password_hash):
        log_security_audit(
            db,
            actor_type=current_user.role,
            actor_id=current_user.id,
            action="staff_change_password",
            resource_type="auth",
            resource_id=str(current_user.id),
            outcome="denied",
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect.",
        )

    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="New password must be different from current password.",
        )

    current_user.password_hash = hash_password(payload.new_password)
    current_user.session_version = int(getattr(current_user, "session_version", 1) or 1) + 1
    db.commit()

    revoke_token_jti(
        db,
        jti=token_payload.get("jti"),
        actor_type=current_user.role,
        actor_id=current_user.id,
        exp_claim=token_payload.get("exp"),
        reason="password_change",
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="staff_change_password",
        resource_type="auth",
        resource_id=str(current_user.id),
        outcome="success",
        ip_address=client_ip,
    )
    return {
        "status": "success",
        "message": "Password updated and all prior sessions invalidated.",
        "session_version": current_user.session_version,
    }
