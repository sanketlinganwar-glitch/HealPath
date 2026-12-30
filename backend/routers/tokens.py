import hmac
import secrets
from datetime import datetime, date, timedelta
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from backend.config import get_hospital_now, get_hospital_today
from backend.db import get_db
from backend.models import Department, Doctor, Patient, Token, Message, EmergencyAuditLog, User
from backend.schemas import (
    TokenCreate,
    TokenResponse,
    TokenDetailResponse,
    TokenRescheduleRequest,
    MessageResponse,
)
from backend.auth import get_current_actor, get_current_actor_optional, log_security_audit
from backend.rate_limit import rate_limit, get_client_ip
from backend.services.otp_service import mask_phone
from backend.services.queue import (
    allocate_token_with_retry,
    serialize_token,
    trigger_near_turn_notifications,
    dispatch_deferred_notifications,
)
from backend.services.notification import notification_service
from backend.services.realtime import publish_queue_event

router = APIRouter(prefix="/api/tokens", tags=["tokens"])


def _actor_can_view_token_pii(actor: Optional[dict], token: Token) -> bool:
    if not actor:
        return False
    if actor["type"] == "staff":
        return True
    if actor["type"] == "patient":
        return token.patient_id == actor["patient"].id
    return False


def _redact_public_token_payload(
    data: dict,
    token: Token,
    actor: Optional[dict],
    *,
    mask_identity: bool = False,
    keep_secure_hash: bool = False,
) -> dict:
    """Redact phone, clinical complaints, internal emergency metadata, and capability secrets on unauth views."""
    if _actor_can_view_token_pii(actor, token):
        return data
    if isinstance(data.get("patient"), dict):
        if data["patient"].get("phone"):
            data["patient"]["phone"] = mask_phone(data["patient"]["phone"])
        if mask_identity:
            data["patient"]["name"] = "Patient"
            data["patient"]["age"] = 0
            data["patient"]["gender"] = "other"
            data["patient"]["uhid"] = None
            data["patient"]["blood_group"] = None
            data["patient"]["allergies"] = None
            data["patient"]["medical_history"] = None
    if "symptoms" in data:
        data["symptoms"] = None
    if not keep_secure_hash:
        data["secure_hash"] = None
        if "qr_tracking_url" in data:
            data["qr_tracking_url"] = None
    if mask_identity:
        data["emergency_reason"] = None
        data["emergency_flagged_by"] = None
        data["emergency_verified_by"] = None
    return data


@router.post(
    "",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="token_create", max_requests=25, window_seconds=60))],
)
def create_token(
    payload: TokenCreate,
    request: Request,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Generate a new patient token and place into waiting queue with secure QR hash."""
    client_ip = get_client_ip(request)
    is_staff = bool(actor and actor["type"] == "staff")

    # Reject unauthenticated, patient, and non-clinical staff direct emergency priority escalation
    requested_priority = (payload.priority or "normal").lower()
    if requested_priority == "emergency":
        if not is_staff or actor.get("role") not in ("doctor", "admin"):
            log_security_audit(
                db,
                actor_type=actor["role"] if actor else "public",
                actor_id=(
                    actor["user"].id
                    if is_staff and actor.get("user")
                    else (actor["patient"].id if actor and actor.get("type") == "patient" else None)
                ),
                action="create_emergency_token",
                resource_type="token",
                outcome="denied",
                detail="Unauthorized direct emergency priority request blocked",
                ip_address=client_ip,
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only authorized doctors or admins can issue direct emergency priority tokens.",
            )
        if actor.get("role") == "doctor":
            doc_user: User = actor["user"]
            doc_rec = db.query(Doctor).filter(Doctor.id == doc_user.doctor_id).first() if doc_user.doctor_id else None
            if not doc_rec or doc_rec.department_id != payload.department_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Doctors can only issue emergency tokens within their assigned department.",
                )

    # 0. Check idempotency scoped strictly to same phone (never leak unredacted PII on unauth replay)
    if payload.idempotency_key:
        existing_idem = db.query(Token).filter(Token.idempotency_key == payload.idempotency_key).first()
        if existing_idem:
            if not existing_idem.patient or existing_idem.patient.phone != payload.phone:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Idempotency key conflict.",
                )
            data = serialize_token(existing_idem, db)
            can_view_existing = bool(
                is_staff or (actor and actor["type"] == "patient" and actor["patient"].id == existing_idem.patient_id)
            )
            if not can_view_existing:
                return _redact_public_token_payload(
                    data,
                    existing_idem,
                    actor,
                    mask_identity=True,
                    keep_secure_hash=True,
                )
            return data

    # 1. Department must exist
    department = db.query(Department).filter(Department.id == payload.department_id).first()
    if not department:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Department does not exist"
        )

    # 2. Check duplicate active token today for this phone in this department (without leaking phone/token to unauth)
    today = get_hospital_today()
    active_token = db.query(Token).join(Patient).filter(
        Patient.phone == payload.phone,
        Token.department_id == payload.department_id,
        Token.token_date == today,
        Token.status.in_(["waiting", "in_progress"])
    ).first()

    if active_token:
        conflict_detail = (
            f"Patient with phone {payload.phone} already has an active token ({active_token.token_number}) in {department.name}"
            if is_staff or (actor and actor["type"] == "patient" and actor["patient"].id == active_token.patient_id)
            else f"An active OPD token already exists for this mobile number in {department.name}."
        )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=conflict_detail,
        )

    # 3. Find or create patient — block unauthenticated overwrite of stored patient demographics
    patient = db.query(Patient).filter(Patient.phone == payload.phone).first()
    matched_existing_patient = bool(patient)
    can_update_patient = bool(
        is_staff or (actor and actor["type"] == "patient" and patient and actor["patient"].id == patient.id)
    )
    if not patient:
        patient = Patient(
            name=payload.name,
            phone=payload.phone,
            age=payload.age,
            gender=payload.gender,
            created_at=get_hospital_now()
        )
        db.add(patient)
        db.flush()
    elif can_update_patient:
        patient.name = payload.name
        patient.age = payload.age
        patient.gender = payload.gender

    # 4. Generate daily sequence and token number safely with savepoint collision retry
    today = get_hospital_today()
    now = get_hospital_now()
    secure_hash = secrets.token_hex(16)
    effective_source = (payload.source or "online") if is_staff else ("online" if payload.source != "appointment" else "online")

    token = allocate_token_with_retry(
        db,
        department.id,
        department.code,
        today,
        lambda seq, token_num: Token(
            department_id=department.id,
            doctor_id=None,
            patient_id=patient.id,
            token_date=today,
            seq=seq,
            token_number=token_num,
            priority=requested_priority,
            status="waiting",
            source=effective_source,
            symptoms=payload.symptoms,
            sort_time=now,
            created_at=now,
            called_at=None,
            completed_at=None,
            near_notified=False,
            secure_hash=secure_hash,
            emergency_reason=payload.emergency_reason if requested_priority == "emergency" else None,
            emergency_flagged_by=actor["user"].username if requested_priority == "emergency" and is_staff else None,
            emergency_verified_by=(actor["user"].name if requested_priority == "emergency" and is_staff and actor.get("role") == "doctor" else None),
            emergency_flagged_at=now if requested_priority == "emergency" else None,
            idempotency_key=payload.idempotency_key,
        ),
    )
    token_number = token.token_number

    if requested_priority == "emergency" and is_staff:
        staff_user: User = actor["user"]
        db.add(EmergencyAuditLog(
            token_id=token.id,
            action="flagged",
            old_priority="normal",
            new_priority="emergency",
            staff_username=staff_user.username,
            staff_role=staff_user.role,
            reason=payload.emergency_reason or "Emergency flagged by authorized hospital staff",
            created_at=now
        ))

    # Create initial system message
    initial_msg = Message(
        token_id=token.id,
        text=f"Token {token_number} generated for {department.name}. We will notify you when your turn is near.",
        kind="system",
        created_at=now
    )
    db.add(initial_msg)

    # Trigger near turn checks inside tx; dispatch external alerts strictly post-commit
    deferred_near_turn = trigger_near_turn_notifications(db, department.id, defer_dispatch=True)
    db.commit()
    db.refresh(token)
    publish_queue_event(department.id, "token_created")

    dispatch_deferred_notifications(db, deferred_near_turn)

    # Dispatch notification to patient
    try:
        notification_service.notify_token_generated(db, token, patient)
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass

    data = serialize_token(token, db)
    if matched_existing_patient and not can_update_patient:
        return _redact_public_token_payload(
            data,
            token,
            actor,
            mask_identity=True,
            keep_secure_hash=True,
        )
    return data

@router.get(
    "/lookup",
    response_model=List[TokenResponse],
    dependencies=[Depends(rate_limit(scope="token_lookup", max_requests=20, window_seconds=60))],
)
def lookup_tokens_by_phone(
    phone: str = Query(..., min_length=10, max_length=15, description="10-digit patient phone number"),
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Find a patient's active tokens for queue tracking (never exposes secure_hash or unauth PII)."""
    digits = "".join(filter(str.isdigit, phone))
    if len(digits) < 10 or (len(digits) > 10 and not digits.startswith("91") and not digits.startswith("00")):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid 10-digit mobile number.")
    clean_phone = digits if digits.startswith("00") and len(digits) == 12 else digits[-10:]
    today = get_hospital_today()
    tokens = db.query(Token).join(Patient).filter(
        Patient.phone == clean_phone,
        Token.token_date == today,
        Token.status.in_(["waiting", "in_progress"]),
    ).order_by(Token.created_at.desc()).all()

    return [
        _redact_public_token_payload(
            serialize_token(t, db),
            t,
            actor,
            mask_identity=True,
            keep_secure_hash=False,
        )
        for t in tokens
    ]


@router.get(
    "/secure/{secure_hash}",
    response_model=TokenDetailResponse,
    dependencies=[Depends(rate_limit(scope="token_secure_lookup", max_requests=40, window_seconds=60))],
)
def get_token_by_secure_hash(
    secure_hash: str,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """
    Secure QR Token tracking endpoint via unpredictable cryptographic hash.
    Masks sensitive contact info for unauthenticated public scans.
    """
    token = db.query(Token).filter(Token.secure_hash == secure_hash).first()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid or expired QR token",
        )
    detail = format_token_detail(token, db)
    return _redact_public_token_payload(detail, token, actor, mask_identity=True, keep_secure_hash=True)


@router.get(
    "/{id}",
    response_model=TokenDetailResponse,
    dependencies=[Depends(rate_limit(scope="token_track", max_requests=60, window_seconds=60))],
)
def get_token_details(
    id: int,
    secure: Optional[str] = Query(None, description="Optional QR secure_hash proof for tracking access"),
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Track a token live with strict ownership or QR capability proof (prevents sequential IDOR)."""
    token = db.query(Token).filter(Token.id == id).first()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Token not found",
        )

    authorized = _actor_can_view_token_pii(actor, token)
    via_secure_cap = False
    if not authorized:
        if actor and actor["type"] == "patient":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: cannot view another patient's queue token.",
            )
        if secure and token.secure_hash and hmac.compare_digest(token.secure_hash, secure.strip()):
            authorized = True
            via_secure_cap = True
        elif secure:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid QR secure hash.",
            )

    if not authorized:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication or valid QR secure hash required to track token details.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    detail = format_token_detail(token, db)
    return _redact_public_token_payload(
        detail,
        token,
        actor,
        mask_identity=True,
        keep_secure_hash=via_secure_cap,
    )


@router.post(
    "/{id}/reschedule",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit(scope="token_reschedule", max_requests=20, window_seconds=60))],
)
def reschedule_token(
    id: int,
    payload: TokenRescheduleRequest,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Delay consultation turn by 15, 30, or 60 minutes (authenticated owner patient or staff only)."""
    client_ip = get_client_ip(request)
    token = db.query(Token).filter(Token.id == id).first()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Token not found",
        )

    if actor["type"] == "patient":
        if token.patient_id != actor["patient"].id:
            log_security_audit(
                db,
                actor_type="patient",
                actor_id=actor["patient"].id,
                action="reschedule_token",
                resource_type="token",
                resource_id=str(token.id),
                outcome="denied",
                ip_address=client_ip,
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: you can only reschedule your own queue token.",
            )
    else:
        user: User = actor["user"]
        if user.role == "doctor":
            doc = db.query(Doctor).filter(Doctor.id == user.doctor_id).first() if user.doctor_id else None
            if not doc or doc.department_id != token.department_id or (
                token.doctor_id is not None and token.doctor_id != user.doctor_id
            ):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access forbidden: doctor cannot reschedule a token outside their department or another doctor's assignment.",
                )

    if token.token_date != get_hospital_today():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only today's waiting tokens can be rescheduled.",
        )

    if token.status != "waiting":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot reschedule token with status '{token.status}'. Only waiting tokens can be rescheduled.",
        )

    now = get_hospital_now()
    new_sort_time = now + timedelta(minutes=payload.delay_minutes)
    token.sort_time = new_sort_time
    token.near_notified = False

    msg = Message(
        token_id=token.id,
        text=f"Your token has been rescheduled by {payload.delay_minutes} minutes.",
        kind="system",
        created_at=now,
    )
    db.add(msg)
    db.commit()
    db.refresh(token)

    actor_id = actor["patient"].id if actor["type"] == "patient" else actor["user"].id
    log_security_audit(
        db,
        actor_type=actor["role"],
        actor_id=actor_id,
        action="reschedule_token",
        resource_type="token",
        resource_id=str(token.id),
        outcome="success",
        ip_address=client_ip,
    )

    return serialize_token(token, db)


@router.get(
    "/{id}/messages",
    response_model=List[MessageResponse],
    dependencies=[Depends(rate_limit(scope="token_messages", max_requests=60, window_seconds=60))],
)
def get_token_messages(
    id: int,
    request: Request,
    secure: Optional[str] = Query(None, description="Optional QR secure_hash proof for tracking link access"),
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Get system and staff messages for a token (authenticated owner/staff or valid secure QR hash)."""
    token = db.query(Token).filter(Token.id == id).first()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Token not found",
        )

    authorized = False
    if actor:
        if actor["type"] == "staff":
            user: User = actor["user"]
            if user.role in ("admin", "receptionist"):
                authorized = True
            elif user.role == "doctor" and user.doctor_id:
                doc_row = db.query(Doctor).filter(Doctor.id == user.doctor_id).first()
                if token.doctor_id == user.doctor_id or (
                    token.doctor_id is None and doc_row and doc_row.department_id == token.department_id
                ):
                    authorized = True
                else:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access forbidden: doctor cannot read messages for another doctor's token.",
                    )
            else:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
        elif actor["type"] == "patient":
            if token.patient_id == actor["patient"].id:
                authorized = True
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access forbidden: you can only view messages for your own token.",
                )
    elif secure and token.secure_hash:
        if hmac.compare_digest(token.secure_hash, secure.strip()):
            authorized = True
        else:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid QR secure hash")

    if not authorized:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication or valid QR secure hash required to view token messages.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    messages = db.query(Message).filter(Message.token_id == id).order_by(Message.created_at.desc()).all()
    return [
        {
            "id": m.id,
            "token_id": m.token_id,
            "text": m.text,
            "kind": m.kind,
            "created_at": m.created_at.isoformat() if m.created_at else "",
        }
        for m in messages
    ]


def format_token_detail(token: Token, db: Session) -> dict:
    token_data = serialize_token(token, db)
    today = get_hospital_today()

    now_serving_token = db.query(Token).filter(
        Token.department_id == token.department_id,
        Token.token_date == today,
        Token.status == "in_progress"
    ).first()

    waiting_count = db.query(Token).filter(
        Token.department_id == token.department_id,
        Token.token_date == today,
        Token.status == "waiting"
    ).count()

    token_data["now_serving"] = now_serving_token.token_number if now_serving_token else None
    token_data["department_waiting_count"] = waiting_count
    token_data["qr_tracking_url"] = f"#/patient/track/{token.id}?secure={token.secure_hash or ''}"

    return token_data
