import hmac
from datetime import datetime
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy import func

from backend.config import get_hospital_now
from backend.db import get_db
from backend.models import Feedback, Token, Patient, Department, Doctor, User
from backend.schemas import FeedbackCreate, FeedbackResponse, FeedbackSummaryResponse
from backend.auth import get_current_actor_optional, log_security_audit
from backend.rate_limit import get_client_ip, rate_limit

router = APIRouter(prefix="/api/feedback", tags=["feedback"])

@router.post(
    "",
    response_model=FeedbackResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="feedback_submit", max_requests=20, window_seconds=60))],
)
def submit_patient_feedback(
    payload: FeedbackCreate,
    request: Request,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """
    Patient submits feedback following a consultation.
    Requires authenticated owning Patient JWT, authorized Admin/Receptionist, or valid capability secure_hash.
    """
    client_ip = get_client_ip(request)
    token = db.query(Token).filter(Token.id == payload.token_id).first()
    if not token:
        raise HTTPException(status_code=404, detail="Token not found")

    # Enforce strict ownership or capability proof before status checks / submission
    is_authorized = False
    if actor:
        if actor["type"] == "patient":
            if token.patient_id == actor["patient"].id:
                is_authorized = True
            else:
                log_security_audit(
                    db,
                    actor_type="patient",
                    actor_id=actor["patient"].id,
                    action="submit_feedback",
                    resource_type="token",
                    resource_id=str(token.id),
                    outcome="denied",
                    ip_address=client_ip,
                )
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access forbidden: you can only submit feedback for your own consultation.",
                )
        elif actor["role"] in ("admin", "receptionist"):
            is_authorized = True
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: clinicians cannot submit patient feedback.",
            )
    elif payload.secure_hash and token.secure_hash:
        if hmac.compare_digest(token.secure_hash, payload.secure_hash.strip()):
            is_authorized = True
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid QR secure hash for feedback submission.",
            )

    if not is_authorized:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication or valid QR secure hash required to submit feedback.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if token.status != "completed":
        raise HTTPException(
            status_code=400,
            detail="Feedback can only be submitted for completed consultations."
        )

    # Check for duplicate submission
    existing = db.query(Feedback).filter(Feedback.token_id == token.id).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail="Feedback has already been submitted for this consultation turn."
        )

    feedback = Feedback(
        token_id=token.id,
        patient_id=token.patient_id,
        department_id=token.department_id,
        doctor_id=token.doctor_id,
        rating=payload.rating,
        wait_time_rating=payload.wait_time_rating,
        staff_rating=payload.staff_rating,
        comments=payload.comments.strip() if payload.comments else None,
        is_anonymous=payload.is_anonymous or False,
        is_moderated=True,
        created_at=get_hospital_now()
    )
    db.add(feedback)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Feedback has already been submitted for this consultation turn.",
        )
    db.refresh(feedback)

    can_view_patient = bool(
        actor
        and (
            actor.get("role") == "admin"
            or (actor.get("type") == "patient" and actor.get("patient") and actor["patient"].id == token.patient_id)
        )
    )
    hide_token_id = bool(actor and actor.get("type") == "staff" and actor.get("role") != "admin")
    return format_feedback_response(
        feedback,
        mask_patient=not can_view_patient,
        include_token_id=not hide_token_id,
    )

@router.get(
    "/summary",
    response_model=FeedbackSummaryResponse,
    dependencies=[Depends(rate_limit(scope="feedback_summary", max_requests=60, window_seconds=60))],
)
def get_feedback_summary(
    response: Response,
    department_id: Optional[int] = Query(None),
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """
    Calculates aggregated patient ratings and department summaries.
    Withholds patient-linked recent reviews/comments unless requested by authenticated staff.
    """
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
    response.headers["Vary"] = "Authorization"
    is_staff_caller = bool(actor and actor.get("type") == "staff")
    query = db.query(Feedback).filter(Feedback.is_moderated == True)
    if department_id:
        query = query.filter(Feedback.department_id == department_id)

    feedbacks = query.order_by(Feedback.created_at.desc()).all()
    total = len(feedbacks)
    if total == 0:
        return {
            "average_rating": 5.0,
            "total_reviews": 0,
            "rating_breakdown": {"5": 0, "4": 0, "3": 0, "2": 0, "1": 0},
            "department_ratings": [],
            "recent_feedback": []
        }

    avg_rating = round(sum(f.rating for f in feedbacks) / total, 1)

    breakdown = {"5": 0, "4": 0, "3": 0, "2": 0, "1": 0}
    for f in feedbacks:
        key = str(f.rating)
        if key in breakdown:
            breakdown[key] += 1

    # Department wise breakdown
    dept_ratings = []
    departments = db.query(Department).all()
    for d in departments:
        dept_fb = [f for f in feedbacks if f.department_id == d.id]
        if dept_fb:
            d_avg = round(sum(f.rating for f in dept_fb) / len(dept_fb), 1)
            dept_ratings.append({
                "department_id": d.id,
                "department_name": d.name,
                "average_rating": d_avg,
                "review_count": len(dept_fb)
            })

    recent = []
    if is_staff_caller:
        staff_user = actor.get("user")
        staff_role = staff_user.role if staff_user else actor.get("role")
        recent_source = feedbacks
        if staff_role == "doctor":
            if staff_user and staff_user.doctor_id:
                recent_source = [f for f in feedbacks if f.doctor_id == staff_user.doctor_id]
            else:
                recent_source = []
        is_admin_caller = staff_role == "admin"
        recent = [
            format_feedback_response(
                f,
                mask_patient=not is_admin_caller,
                include_token_id=is_admin_caller,
            )
            for f in recent_source[:10]
        ]

    return {
        "average_rating": avg_rating,
        "total_reviews": total,
        "rating_breakdown": breakdown,
        "department_ratings": dept_ratings,
        "recent_feedback": recent
    }


def format_feedback_response(
    fb: Feedback,
    *,
    mask_patient: bool = False,
    include_token_id: bool = True,
) -> dict:
    if fb.is_anonymous or not fb.patient:
        pat_name = "Anonymous Patient"
    elif mask_patient:
        pat_name = "Verified Patient"
    else:
        # Privacy-conscious masking
        name_parts = fb.patient.name.split()
        pat_name = f"{name_parts[0]} {name_parts[-1][0]}." if len(name_parts) > 1 else name_parts[0]

    return {
        "id": fb.id,
        "token_id": fb.token_id if include_token_id else None,
        "patient_name": pat_name,
        "department_name": fb.department.name if fb.department else "General",
        "doctor_name": fb.doctor.name if fb.doctor else None,
        "rating": fb.rating,
        "wait_time_rating": fb.wait_time_rating,
        "staff_rating": fb.staff_rating,
        "comments": fb.comments,
        "is_anonymous": fb.is_anonymous,
        "created_at": fb.created_at.strftime("%d %b %Y, %I:%M %p") if fb.created_at else "",
    }
