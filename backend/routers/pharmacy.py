"""In-House Pharmacy Queue & Prescription Pickup endpoints.

Public board (/api/pharmacy/display) strictly returns non-PII token numbers,
counters, and statuses only. Patients can submit only their own prescriptions
(anti-IDOR) and staff counter controls are restricted to Reception/Admin.
"""

from __future__ import annotations

import json
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.auth import get_current_actor, get_current_patient, log_security_audit, require_staff
from backend.config import get_hospital_now, get_hospital_today
from backend.db import get_db
from backend.models import Patient, PharmacyToken, Prescription, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.schemas import (
    PHARMACY_STATUS_LITERAL,
    PharmacyDisplayResponse,
    PharmacyTokenCreate,
    PharmacyTokenResponse,
    PharmacyTokenStatusUpdate,
)
from backend.services.realtime import publish_pharmacy_event

router = APIRouter(prefix="/api/pharmacy", tags=["pharmacy-queue"])

_ALLOWED_TRANSITIONS = {
    "waiting": {"preparing", "ready", "cancelled"},
    "preparing": {"ready", "cancelled"},
    "ready": {"dispensed", "cancelled"},
    "dispensed": set(),
    "cancelled": set(),
}

_PRIORITY_RANK = {"urgent": 0, "senior": 1, "normal": 2}


def _format_public(row: PharmacyToken) -> dict:
    return {
        "token_number": row.token_number,
        "counter_number": row.counter_number,
        "priority": row.priority,
        "status": row.status,
        "items_count": int(row.items_count),
    }


def _format_token(row: PharmacyToken) -> dict:
    return {
        "id": row.id,
        "token_date": row.token_date.isoformat() if row.token_date else "",
        "token_number": row.token_number,
        "patient_id": row.patient_id,
        "patient_name": row.patient.name if row.patient else None,
        "prescription_id": row.prescription_id,
        "prescription_number": row.prescription.prescription_number if row.prescription else None,
        "counter_number": row.counter_number,
        "items_count": int(row.items_count),
        "priority": row.priority,
        "status": row.status,
        "notes": row.notes,
        "ready_at": row.ready_at.isoformat() if row.ready_at else None,
        "dispensed_at": row.dispensed_at.isoformat() if row.dispensed_at else None,
        "updated_by_role": row.updated_by_role or "patient",
        "created_at": row.created_at.isoformat() if row.created_at else "",
        "updated_at": row.updated_at.isoformat() if row.updated_at else "",
    }


def _count_rx_medicines(rx: Optional[Prescription]) -> int:
    if not rx or not rx.medicines:
        return 0
    try:
        meds = json.loads(rx.medicines)
        return len(meds) if isinstance(meds, list) else 0
    except Exception:
        return 0


@router.get("/display", response_model=PharmacyDisplayResponse)
def get_pharmacy_display(response: Response, db: Session = Depends(get_db)):
    """Public non-PII live pharmacy pickup display."""
    response.headers["Cache-Control"] = "no-store, max-age=0"
    today = get_hospital_today()
    rows = (
        db.query(PharmacyToken)
        .filter(PharmacyToken.token_date == today)
        .order_by(PharmacyToken.seq.asc())
        .all()
    )

    ready_now = [_format_public(r) for r in rows if r.status == "ready"]
    preparing = [_format_public(r) for r in rows if r.status == "preparing"]
    waiting_rows = [r for r in rows if r.status == "waiting"]
    waiting_rows.sort(key=lambda r: (_PRIORITY_RANK.get(r.priority, 2), r.seq))
    waiting = [_format_public(r) for r in waiting_rows]

    dispensed_rows = [r for r in rows if r.status == "dispensed"]
    wait_samples = []
    for r in dispensed_rows:
        if r.ready_at and r.created_at and r.ready_at >= r.created_at:
            wait_samples.append((r.ready_at - r.created_at).total_seconds() / 60.0)
    avg_wait = round(sum(wait_samples) / len(wait_samples)) if wait_samples else None

    return {
        "token_date": today.isoformat(),
        "ready_now": ready_now,
        "preparing": preparing,
        "waiting": waiting,
        "waiting_count": len(waiting),
        "preparing_count": len(preparing),
        "ready_count": len(ready_now),
        "dispensed_today_count": len(dispensed_rows),
        "avg_wait_min": avg_wait,
    }


@router.post(
    "/tokens",
    response_model=PharmacyTokenResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="pharmacy_token_create", max_requests=20, window_seconds=60))],
)
def create_pharmacy_token(
    payload: PharmacyTokenCreate,
    request: Request,
    patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Issue a pharmacy queue token for the authenticated patient (optionally linked to own Rx)."""
    rx = None
    if payload.prescription_id is not None:
        rx = db.query(Prescription).filter(Prescription.id == payload.prescription_id).first()
        if not rx:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prescription not found.")
        if rx.patient_id != patient.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Cannot submit another patient's prescription to the pharmacy.",
            )

    today = get_hospital_today()
    if rx is not None:
        dup = (
            db.query(PharmacyToken)
            .filter(
                PharmacyToken.token_date == today,
                PharmacyToken.prescription_id == rx.id,
                PharmacyToken.status.in_(["waiting", "preparing", "ready"]),
            )
            .first()
        )
        if dup:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Prescription is already active in pharmacy queue as {dup.token_number}.",
            )

    now = get_hospital_now()
    items_count = _count_rx_medicines(rx)
    token = None
    for _ in range(5):
        max_seq = (
            db.query(func.max(PharmacyToken.seq))
            .filter(PharmacyToken.token_date == today)
            .scalar()
            or 0
        )
        next_seq = int(max_seq) + 1
        token_num = f"PH-{next_seq:03d}"
        candidate = PharmacyToken(
            token_date=today,
            seq=next_seq,
            token_number=token_num,
            patient_id=patient.id,
            prescription_id=rx.id if rx else None,
            counter_number="Fast Track" if payload.priority in ("urgent", "senior") else "Counter 1",
            items_count=items_count,
            priority=payload.priority,
            status="waiting",
            notes=(payload.notes or "").strip() or None,
            updated_by_role="patient",
            created_at=now,
            updated_at=now,
        )
        db.add(candidate)
        try:
            db.commit()
            db.refresh(candidate)
            token = candidate
            break
        except IntegrityError:
            db.rollback()
            continue

    if token is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Queue busy, please try again.")

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=patient.id,
        action="create_pharmacy_token",
        resource_type="pharmacy_token",
        resource_id=str(token.id),
        detail=token.token_number,
        outcome="success",
        ip_address=get_client_ip(request),
    )
    publish_pharmacy_event(token.token_number, "created")
    return _format_token(token)


@router.get("/tokens/my", response_model=List[PharmacyTokenResponse])
def list_my_pharmacy_tokens(
    patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(PharmacyToken)
        .filter(PharmacyToken.patient_id == patient.id)
        .order_by(PharmacyToken.created_at.desc())
        .limit(30)
        .all()
    )
    return [_format_token(r) for r in rows]


@router.get("/tokens", response_model=List[PharmacyTokenResponse])
def list_all_pharmacy_tokens(
    token_status: Optional[PHARMACY_STATUS_LITERAL] = Query(None, alias="status"),
    token_date: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    target_date = get_hospital_today()
    if token_date:
        try:
            target_date = date.fromisoformat(token_date)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid token_date.")
    q = db.query(PharmacyToken).filter(PharmacyToken.token_date == target_date)
    if token_status is not None:
        q = q.filter(PharmacyToken.status == token_status)
    rows = q.order_by(PharmacyToken.seq.asc()).all()
    return [_format_token(r) for r in rows]


@router.patch("/tokens/{token_id}/status", response_model=PharmacyTokenResponse)
def update_pharmacy_token_status(
    token_id: int,
    payload: PharmacyTokenStatusUpdate,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if current_user.role not in ("receptionist", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Reception or Admin staff may operate the pharmacy counter.",
        )

    row = db.query(PharmacyToken).filter(PharmacyToken.id == token_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy token not found.")

    if payload.status not in _ALLOWED_TRANSITIONS.get(row.status, set()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid status transition from '{row.status}' to '{payload.status}'.",
        )

    now = get_hospital_now()
    row.status = payload.status
    if payload.status == "ready":
        row.ready_at = now
    elif payload.status == "dispensed":
        if not row.ready_at:
            row.ready_at = now
        row.dispensed_at = now
    if payload.counter_number is not None:
        row.counter_number = payload.counter_number
    if payload.notes is not None:
        row.notes = payload.notes.strip() or None
    row.updated_by_role = current_user.role
    row.updated_at = now
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action=f"pharmacy_status_{payload.status}",
        resource_type="pharmacy_token",
        resource_id=str(row.id),
        detail=f"{row.token_number} ({row.counter_number})",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    publish_pharmacy_event(row.token_number, payload.status)
    return _format_token(row)


@router.patch("/tokens/{token_id}/cancel", response_model=PharmacyTokenResponse)
def cancel_pharmacy_token(
    token_id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    row = db.query(PharmacyToken).filter(PharmacyToken.id == token_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pharmacy token not found.")

    if actor["type"] == "patient":
        pat: Patient = actor["patient"]
        if row.patient_id != pat.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot cancel another patient's token.")
        if row.status != "waiting":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only waiting tokens can be cancelled by patients.")
        actor_type, actor_id = "patient", pat.id
    else:
        user: User = actor["user"]
        if user.role not in ("receptionist", "admin"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Reception or Admin may cancel tokens.")
        if "cancelled" not in _ALLOWED_TRANSITIONS.get(row.status, set()):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Token cannot be cancelled.")
        actor_type, actor_id = user.role, user.id

    row.status = "cancelled"
    row.updated_by_role = actor_type
    row.updated_at = get_hospital_now()
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=actor_type,
        actor_id=actor_id,
        action="cancel_pharmacy_token",
        resource_type="pharmacy_token",
        resource_id=str(row.id),
        detail=row.token_number,
        outcome="success",
        ip_address=get_client_ip(request),
    )
    publish_pharmacy_event(row.token_number, "cancelled")
    return _format_token(row)
