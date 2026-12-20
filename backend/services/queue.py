from datetime import datetime, date
from typing import Optional, List, Tuple, Callable
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from sqlalchemy import func

from backend.config import get_hospital_now, get_hospital_today
from backend.models import Department, Doctor, Patient, Token, Message
from backend.services.notification import notification_service

PRIORITY_MAP = {
    "emergency": 0,
    "senior": 1,
    "normal": 2,
}

def get_priority_rank(priority: str) -> int:
    return PRIORITY_MAP.get(priority.lower() if priority else "normal", 2)

def get_next_token_sequence(db: Session, department_id: int, target_date: date) -> int:
    """Finds maximum sequence for the given department and date, returning next sequence int."""
    max_seq = db.query(func.max(Token.seq)).filter(
        Token.department_id == department_id,
        Token.token_date == target_date
    ).scalar()
    return (max_seq or 0) + 1

def format_token_number(dept_code: str, seq: int) -> str:
    """Format token string e.g. C-012."""
    return f"{dept_code}-{seq:03d}"


def allocate_token_with_retry(
    db: Session,
    department_id: int,
    dept_code: str,
    target_date: date,
    build_token_fn: Callable[[int, str], Token],
    max_attempts: int = 5,
) -> Token:
    """Allocate daily dept sequence and flush Token inside a savepoint retrying uq_dept_date_seq collisions."""
    last_exc: Optional[Exception] = None
    for _ in range(max_attempts):
        seq = get_next_token_sequence(db, department_id, target_date)
        token_number = format_token_number(dept_code, seq)
        token = build_token_fn(seq, token_number)
        try:
            with db.begin_nested():
                db.add(token)
                db.flush()
            return token
        except IntegrityError as exc:
            last_exc = exc
            if token in db:
                db.expunge(token)
    if last_exc:
        raise last_exc
    raise RuntimeError("Failed to allocate unique token sequence")

def get_active_doctors_count(db: Session, department_id: int) -> int:
    """Counts doctors in department whose status in DB is not 'off' and not 'off_duty'."""
    return db.query(Doctor).filter(
        Doctor.department_id == department_id,
        Doctor.status != "off",
        Doctor.duty_status.notin_(["off_duty", "on_break"])
    ).count()

def get_avg_consult_minutes(db: Session, department_id: int) -> int:
    """
    Average duration of the last 10 completed consultations in this department.
    Defaults to department.default_consult_min (typically 8 min).
    """
    completed_tokens = db.query(Token).filter(
        Token.department_id == department_id,
        Token.status == "completed",
        Token.called_at.isnot(None),
        Token.completed_at.isnot(None)
    ).order_by(Token.completed_at.desc()).limit(10).all()

    if not completed_tokens:
        dept = db.query(Department).filter(Department.id == department_id).first()
        return dept.default_consult_min if dept and dept.default_consult_min else 8

    durations = [
        (t.completed_at - t.called_at).total_seconds() / 60.0
        for t in completed_tokens
        if t.completed_at and t.called_at and t.completed_at >= t.called_at
    ]

    if not durations:
        dept = db.query(Department).filter(Department.id == department_id).first()
        return dept.default_consult_min if dept and dept.default_consult_min else 8

    avg_val = sum(durations) / len(durations)
    return max(1, round(avg_val))

def get_waiting_queue_tokens(
    db: Session,
    department_id: int,
    target_date: Optional[date] = None,
) -> List[Token]:
    """
    Returns sorted list of today's waiting tokens for department:
    Order: Priority rank (verified emergency ahead of unverified triage flag, then senior, normal), then sort_time asc.
    """
    queue_date = target_date or get_hospital_today()
    tokens = db.query(Token).filter(
        Token.department_id == department_id,
        Token.token_date == queue_date,
        Token.status == "waiting"
    ).all()

    # Verified emergencies precede unverified triage flags; never promote unverified flag over physician-verified cases
    tokens.sort(
        key=lambda t: (
            get_priority_rank(t.priority),
            0 if (str(t.priority or "").lower() != "emergency" or bool(t.emergency_verified_by)) else 1,
            t.sort_time or t.created_at or datetime.min,
        )
    )
    return tokens

def trigger_near_turn_notifications(
    db: Session,
    department_id: int,
    defer_dispatch: bool = False,
) -> List[Tuple[Token, Patient, int]]:
    """
    Checks today's waiting queue. When a waiting token reaches people_ahead <= 2,
    creates a system message (once), sets near_notified = True, and either defers
    external dispatch for post-commit execution or writes the log inside a savepoint
    without prematurely committing the caller's transaction.
    """
    now = get_hospital_now()
    waiting = get_waiting_queue_tokens(db, department_id)
    deferred: List[Tuple[Token, Patient, int]] = []
    for idx, token in enumerate(waiting):
        people_ahead = idx
        if people_ahead <= 2 and not token.near_notified:
            msg = Message(
                token_id=token.id,
                text=f"Your turn is near ({people_ahead} patients ahead). Please be ready near the consultation room.",
                kind="system",
                created_at=now
            )
            db.add(msg)
            token.near_notified = True

            if token.patient:
                if defer_dispatch:
                    deferred.append((token, token.patient, people_ahead))
                else:
                    try:
                        with db.begin_nested():
                            notification_service.notify_turn_approaching(
                                db,
                                token,
                                token.patient,
                                people_ahead,
                                auto_commit=False,
                            )
                    except Exception:
                        pass
    return deferred


def dispatch_deferred_notifications(
    db: Session,
    deferred: List[Tuple[Token, Patient, int]],
) -> None:
    """Dispatch near-turn alerts strictly after the outer DB transaction has committed."""
    for token, patient, people_ahead in deferred or []:
        try:
            notification_service.notify_turn_approaching(db, token, patient, people_ahead)
        except Exception:
            try:
                db.rollback()
            except Exception:
                pass

def get_token_position_and_wait(db: Session, token: Token) -> Tuple[Optional[int], Optional[int], Optional[int]]:
    """
    Returns (position, people_ahead, est_wait_min) for today's waiting token,
    or (None, None, None) if not waiting or from a prior day.
    """
    today = get_hospital_today()
    if token.status != "waiting" or token.token_date != today:
        return None, None, None

    waiting_list = get_waiting_queue_tokens(db, token.department_id, target_date=today)
    for idx, t in enumerate(waiting_list):
        if t.id == token.id:
            position = idx + 1
            people_ahead = idx
            avg_consult = get_avg_consult_minutes(db, token.department_id)
            active_docs = max(1, get_active_doctors_count(db, token.department_id))
            est_wait = round((people_ahead * avg_consult) / active_docs)
            return position, people_ahead, est_wait

    return None, None, None

def get_doctor_runtime_status(db: Session, doctor: Doctor) -> str:
    """
    Doctor status:
    - 'off' if doctor.status == 'off' or doctor.duty_status == 'off_duty'
    - 'on_break' if doctor.duty_status == 'on_break'
    - 'busy' if doctor currently has an in_progress token today or duty_status == 'busy'
    - 'available' otherwise
    """
    if doctor.status == "off" or getattr(doctor, "duty_status", None) == "off_duty":
        return "off"
    
    if getattr(doctor, "duty_status", None) == "on_break":
        return "off"

    in_progress = db.query(Token).filter(
        Token.doctor_id == doctor.id,
        Token.token_date == get_hospital_today(),
        Token.status == "in_progress"
    ).first()
    if in_progress or getattr(doctor, "duty_status", None) == "busy":
        return "busy"
    return "available"

def serialize_token(
    token: Token,
    db: Session,
    pos_info: Optional[Tuple[Optional[int], Optional[int], Optional[int]]] = None
) -> dict:
    """Converts Token model to dictionary matching TokenResponse schema."""
    if pos_info is not None:
        position, people_ahead, est_wait_min = pos_info
    else:
        position, people_ahead, est_wait_min = get_token_position_and_wait(db, token)

    patient_dict = {
        "id": token.patient.id if token.patient else 0,
        "name": token.patient.name if token.patient else "",
        "phone": token.patient.phone if token.patient else "",
        "age": token.patient.age if token.patient else 0,
        "gender": token.patient.gender if token.patient else "other",
    }

    room = token.doctor.room if token.doctor else None

    # Calculate range & confidence for serialized representation
    range_min = None
    confidence = "MODERATE"
    if token.status == "waiting" and est_wait_min is not None:
        sigma = max(1.5, est_wait_min * 0.20)
        range_min = [max(0, int(round(est_wait_min - sigma))), int(round(est_wait_min + sigma + 2))]
        if people_ahead is not None and people_ahead <= 1:
            confidence = "HIGH"
        elif people_ahead is not None and people_ahead > 5:
            confidence = "LOW"
    elif token.status in ["in_progress", "completed"]:
        range_min = [0, 0]
        confidence = "HIGH"

    return {
        "id": token.id,
        "token_number": token.token_number,
        "department_id": token.department_id,
        "department_name": token.department.name if token.department else "",
        "doctor_id": token.doctor_id,
        "doctor_name": token.doctor.name if token.doctor else None,
        "patient": patient_dict,
        "priority": token.priority,
        "status": token.status,
        "source": token.source,
        "symptoms": token.symptoms,
        "position": position,
        "people_ahead": people_ahead,
        "est_wait_min": est_wait_min,
        "wait_time_range_min": range_min,
        "prediction_mode": "BASELINE",
        "confidence": confidence,
        "created_at": token.created_at.isoformat() if token.created_at else "",
        "called_at": token.called_at.isoformat() if token.called_at else None,
        "completed_at": token.completed_at.isoformat() if token.completed_at else None,
        "room": room,
        "secure_hash": token.secure_hash,
        "emergency_reason": token.emergency_reason,
        "emergency_flagged_by": token.emergency_flagged_by,
        "emergency_verified_by": token.emergency_verified_by,
    }
