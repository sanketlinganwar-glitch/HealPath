from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.models import User
from backend.schemas import LoginRequest, LoginResponse
from backend.auth import verify_password, create_access_token, log_security_audit
from backend.rate_limit import rate_limit, get_client_ip

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post(
    "/login",
    response_model=LoginResponse,
    dependencies=[Depends(rate_limit(scope="staff_login", max_requests=20, window_seconds=60))],
)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    """Authenticate staff/doctor/admin user and return hardened JWT bearer token."""
    client_ip = get_client_ip(request)
    user = db.query(User).filter(User.username == payload.username).first()
    if not user or not verify_password(payload.password, user.password_hash):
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

    access_token = create_access_token(
        data={
            "sub": user.username,
            "user_id": user.id,
            "role": user.role,
            "name": user.name,
            "doctor_id": user.doctor_id,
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
        "role": user.role,
        "name": user.name,
        "doctor_id": user.doctor_id,
    }
