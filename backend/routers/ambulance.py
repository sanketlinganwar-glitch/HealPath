"""Smart Ambulance Dispatch endpoints.

Public fleet endpoint exposes non-PII unit types & availability only.
Emergency dispatch creation is rate-limited and returns a 128-bit tracking_token
so status lookups never expose caller phones or pickup addresses publicly.
Zero fake GPS coordinates or fabricated ETAs are returned.
"""

from __future__ import annotations

import hmac
import re
import secrets
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session

from backend.auth import log_security_audit, require_staff
from backend.config import get_hospital_now
from backend.db import get_db
from backend.models import Ambulance, AmbulanceDispatch, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.schemas import (
    AMBULANCE_DISPATCH_STATUS_LITERAL,
    AmbulanceDispatchCreate,
    AmbulanceDispatchCreatedResponse,
    AmbulanceDispatchStaffResponse,
    AmbulanceDispatchUpdate,
    AmbulanceFleetResponse,
    AmbulanceFleetStatusUpdate,
    AmbulanceTrackResponse,
)
from backend.services.realtime import publish_ambulance_event

router = APIRouter(prefix="/api/ambulance", tags=["ambulance-dispatch"])

DEFAULT_AMBULANCES = [
    {
        "vehicle_code": "AMB-01",
        "registration_number": "MH-29-A-1081",
        "vehicle_type": "bls",
        "equipment_summary": "Oxygen cylinders, stretcher, spine board, first-aid trauma kit",
    },
    {
        "vehicle_code": "AMB-02",
        "registration_number": "MH-29-A-1082",
        "vehicle_type": "als",
        "equipment_summary": "Defibrillator, cardiac monitor, suction, O2 manifold, IV kit",
    },
    {
        "vehicle_code": "AMB-03",
        "registration_number": "MH-29-A-1083",
        "vehicle_type": "icu",
        "equipment_summary": "Transport ventilator, multipara monitor, infusion pumps, full ACLS",
    },
]

_ALLOWED_TRANSITIONS = {
    "requested": {"dispatched", "cancelled"},
    "dispatched": {"arrived_pickup", "en_route_hospital", "completed", "cancelled"},
    "arrived_pickup": {"en_route_hospital", "completed", "cancelled"},
    "en_route_hospital": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}


def seed_default_ambulances(db: Session) -> int:
    """Idempotently configure Sanjeevan Hospital's baseline ambulance fleet."""
    existing = {c for (c,) in db.query(Ambulance.vehicle_code).all()}
    now = get_hospital_now()
    created = 0
    for spec in DEFAULT_AMBULANCES:
        if spec["vehicle_code"] in existing:
            continue
        db.add(
            Ambulance(
                vehicle_code=spec["vehicle_code"],
                registration_number=spec["registration_number"],
                vehicle_type=spec["vehicle_type"],
                status="available",
                equipment_summary=spec["equipment_summary"],
                is_active=True,
                updated_at=now,
            )
        )
        created += 1
    if created:
        db.commit()
    return created


def _mask_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) <= 4:
        return "****"
    return f"******{digits[-4:]}"


def _format_fleet(row: Ambulance) -> dict:
    return {
        "id": row.id,
        "vehicle_code": row.vehicle_code,
        "registration_number": row.registration_number,
        "vehicle_type": row.vehicle_type,
        "status": row.status,
        "equipment_summary": row.equipment_summary,
        "is_active": bool(row.is_active),
        "updated_at": row.updated_at.isoformat() if row.updated_at else "",
    }


def _format_track(row: AmbulanceDispatch) -> dict:
    return {
        "dispatch_code": row.dispatch_code,
        "status": row.status,
        "emergency_type": row.emergency_type,
        "severity": row.severity,
        "ambulance_type_requested": row.ambulance_type_requested,
        "assigned_vehicle_code": row.assigned_ambulance.vehicle_code if row.assigned_ambulance else None,
        "assigned_vehicle_type": row.assigned_ambulance.vehicle_type if row.assigned_ambulance else None,
        "eta_minutes": row.eta_minutes,
        "desk_notes": row.desk_notes,
        "created_at": row.created_at.isoformat() if row.created_at else "",
        "updated_at": row.updated_at.isoformat() if row.updated_at else "",
    }


def _format_staff(row: AmbulanceDispatch) -> dict:
    base = _format_track(row)
    base.update({
        "id": row.id,
        "caller_name": row.caller_name,
        "caller_phone": row.caller_phone,
        "pickup_address": row.pickup_address,
        "landmark": row.landmark,
        "assigned_ambulance_id": row.assigned_ambulance_id,
        "updated_by_role": row.updated_by_role or "public",
    })
    return base


def _generate_dispatch_code(db: Session) -> str:
    year = get_hospital_now().year
    for _ in range(10):
        code = f"AMB-{year}-{secrets.token_hex(3).upper()}"
        if not db.query(AmbulanceDispatch.id).filter(AmbulanceDispatch.dispatch_code == code).first():
            return code
    return f"AMB-{year}-{secrets.token_hex(4).upper()}"


@router.get("/fleet", response_model=List[AmbulanceFleetResponse])
def list_ambulance_fleet(response: Response, db: Session = Depends(get_db)):
    """Public non-PII ambulance fleet availability."""
    response.headers["Cache-Control"] = "no-store, max-age=0"
    rows = db.query(Ambulance).filter(Ambulance.is_active.is_(True)).order_by(Ambulance.vehicle_code.asc()).all()
    return [_format_fleet(r) for r in rows]


@router.patch("/fleet/{ambulance_id}", response_model=AmbulanceFleetResponse)
def update_ambulance_status(
    ambulance_id: int,
    payload: AmbulanceFleetStatusUpdate,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if current_user.role not in ("receptionist", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Reception or Admin staff may update ambulance unit status.",
        )
    unit = db.query(Ambulance).filter(Ambulance.id == ambulance_id, Ambulance.is_active.is_(True)).first()
    if not unit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ambulance unit not found.")
    unit.status = payload.status
    unit.updated_at = get_hospital_now()
    db.commit()
    db.refresh(unit)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="update_ambulance_status",
        resource_type="ambulance",
        resource_id=str(unit.id),
        detail=f"{unit.vehicle_code} -> {unit.status}",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    publish_ambulance_event(unit.vehicle_code, "fleet_update")
    return _format_fleet(unit)


@router.post(
    "/requests",
    response_model=AmbulanceDispatchCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="ambulance_request", max_requests=10, window_seconds=300))],
)
def create_dispatch_request(
    payload: AmbulanceDispatchCreate,
    request: Request,
    db: Session = Depends(get_db),
):
    """Public emergency ambulance request (rate-limited, returns private tracking token)."""
    clean_digits = re.sub(r"\D", "", payload.caller_phone or "")
    if len(clean_digits) < 10 or len(clean_digits) > 15:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide a valid 10–15 digit contact phone number.",
        )

    now = get_hospital_now()
    tracking_token = secrets.token_hex(16)
    row = AmbulanceDispatch(
        dispatch_code=_generate_dispatch_code(db),
        tracking_token=tracking_token,
        patient_id=None,
        assigned_ambulance_id=None,
        caller_name=payload.caller_name.strip(),
        caller_phone=payload.caller_phone.strip(),
        pickup_address=payload.pickup_address.strip(),
        landmark=payload.landmark.strip() if payload.landmark else None,
        emergency_type=payload.emergency_type,
        severity=payload.severity,
        ambulance_type_requested=payload.ambulance_type_requested,
        status="requested",
        eta_minutes=None,
        desk_notes=payload.desk_notes.strip() if payload.desk_notes else None,
        updated_by_role="public",
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type="public",
        actor_id=None,
        action="request_ambulance",
        resource_type="ambulance_dispatch",
        resource_id=str(row.id),
        detail=f"{row.dispatch_code}: {row.emergency_type}/{row.severity} ({_mask_phone(row.caller_phone)})",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    publish_ambulance_event(row.dispatch_code, "requested")
    out = _format_track(row)
    out["tracking_token"] = tracking_token
    return out


@router.get("/track/{dispatch_code}", response_model=AmbulanceTrackResponse)
def track_dispatch_request(
    dispatch_code: str,
    response: Response,
    token: str = Query(..., min_length=16, max_length=64),
    db: Session = Depends(get_db),
):
    """Constant-time token-verified dispatch tracker (zero caller phone/address exposed)."""
    response.headers["Cache-Control"] = "no-store, max-age=0"
    code = (dispatch_code or "").strip().upper()
    row = db.query(AmbulanceDispatch).filter(AmbulanceDispatch.dispatch_code == code).first()
    if not row or not hmac.compare_digest(row.tracking_token, token.strip()):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dispatch request not found or invalid tracking token.",
        )
    return _format_track(row)


@router.get("/requests", response_model=List[AmbulanceDispatchStaffResponse])
def list_dispatch_requests(
    dispatch_status: Optional[AMBULANCE_DISPATCH_STATUS_LITERAL] = Query(None, alias="status"),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if current_user.role not in ("receptionist", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Reception or Admin staff may view ambulance caller details.",
        )
    q = db.query(AmbulanceDispatch)
    if dispatch_status is not None:
        q = q.filter(AmbulanceDispatch.status == dispatch_status)
    rows = q.order_by(AmbulanceDispatch.created_at.desc()).limit(100).all()
    return [_format_staff(r) for r in rows]


@router.patch("/requests/{dispatch_id}/dispatch", response_model=AmbulanceDispatchStaffResponse)
def update_dispatch_request(
    dispatch_id: int,
    payload: AmbulanceDispatchUpdate,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if current_user.role not in ("receptionist", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Reception or Admin staff may dispatch ambulances.",
        )

    row = db.query(AmbulanceDispatch).filter(AmbulanceDispatch.id == dispatch_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dispatch request not found.")

    if payload.status != row.status and payload.status not in _ALLOWED_TRANSITIONS.get(row.status, set()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid transition from '{row.status}' to '{payload.status}'.",
        )

    now = get_hospital_now()
    # Unit assignment / reassignment logic
    if payload.assigned_ambulance_id is not None and payload.assigned_ambulance_id != row.assigned_ambulance_id:
        new_unit = db.query(Ambulance).filter(
            Ambulance.id == payload.assigned_ambulance_id,
            Ambulance.is_active.is_(True),
        ).first()
        if not new_unit:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected ambulance unit not found.")
        if new_unit.status != "available":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"{new_unit.vehicle_code} is currently {new_unit.status} and cannot be dispatched.",
            )
        if row.assigned_ambulance_id:
            prev_unit = db.query(Ambulance).filter(Ambulance.id == row.assigned_ambulance_id).first()
            if prev_unit and prev_unit.status == "on_duty":
                prev_unit.status = "available"
                prev_unit.updated_at = now
        row.assigned_ambulance_id = new_unit.id
        if payload.status not in ("completed", "cancelled"):
            new_unit.status = "on_duty"
            new_unit.updated_at = now

    if payload.status == "dispatched" and not row.assigned_ambulance_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assign an available ambulance unit before marking dispatched.",
        )

    row.status = payload.status
    if payload.status == "dispatched" and not row.dispatched_at:
        row.dispatched_at = now
    if payload.status in ("completed", "cancelled"):
        row.completed_at = now
        if row.assigned_ambulance_id:
            unit = db.query(Ambulance).filter(Ambulance.id == row.assigned_ambulance_id).first()
            if unit and unit.status == "on_duty":
                unit.status = "available"
                unit.updated_at = now

    if payload.eta_minutes is not None:
        row.eta_minutes = int(payload.eta_minutes)
    if payload.desk_notes is not None:
        row.desk_notes = payload.desk_notes.strip() or None

    row.updated_by_role = current_user.role
    row.updated_at = now
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action=f"ambulance_status_{payload.status}",
        resource_type="ambulance_dispatch",
        resource_id=str(row.id),
        detail=f"{row.dispatch_code}: {row.status} ({_mask_phone(row.caller_phone)})",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    publish_ambulance_event(row.dispatch_code, payload.status)
    return _format_staff(row)
