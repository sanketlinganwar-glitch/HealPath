"""IPD Bed & ICU Availability Tracker endpoints.

Public read endpoints strictly expose non-PII ward-level capacity counts only.
Updates require authenticated Reception or Admin staff and enforce atomic
bed/ventilator/oxygen invariants with full security audit logging and SSE push.
"""

from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session

from backend.auth import log_security_audit, require_staff
from backend.config import get_hospital_now
from backend.db import get_db
from backend.models import HospitalWard, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.schemas import (
    HospitalBedsSummaryResponse,
    HospitalWardActionRequest,
    HospitalWardResponse,
    HospitalWardUpdate,
    WARD_TYPE_LITERAL,
)
from backend.services.realtime import publish_beds_event

router = APIRouter(prefix="/api/beds", tags=["beds"])

# Baseline ward configuration aligned with Sanjeevan Multispecialty Hospital's 6-floor schematic.
# Initialized with 0 occupied/reserved/maintenance so zero fabricated occupancy is ever shown.
DEFAULT_WARDS = [
    {
        "ward_code": "EMR-BAY",
        "ward_name": "Emergency & Trauma Bay",
        "ward_type": "emergency",
        "floor_level": 0,
        "wing": "Casualty Wing (Room 001)",
        "total_beds": 8,
        "ventilators_total": 2,
        "oxygen_beds_total": 6,
    },
    {
        "ward_code": "GEN-MED-1",
        "ward_name": "General Medicine Ward",
        "ward_type": "general",
        "floor_level": 1,
        "wing": "Medicine Wing",
        "total_beds": 20,
        "ventilators_total": 0,
        "oxygen_beds_total": 8,
    },
    {
        "ward_code": "SURG-1",
        "ward_name": "Post-Op Surgical Ward",
        "ward_type": "general",
        "floor_level": 1,
        "wing": "Surgical Wing",
        "total_beds": 16,
        "ventilators_total": 0,
        "oxygen_beds_total": 8,
    },
    {
        "ward_code": "ICU-2",
        "ward_name": "Adult Intensive Care Unit (ICU)",
        "ward_type": "icu",
        "floor_level": 2,
        "wing": "ICU Wing",
        "total_beds": 12,
        "ventilators_total": 8,
        "oxygen_beds_total": 12,
    },
    {
        "ward_code": "CCU-2",
        "ward_name": "Cardiac Care Unit (CCU)",
        "ward_type": "ccu",
        "floor_level": 2,
        "wing": "Heart & Cath Wing",
        "total_beds": 8,
        "ventilators_total": 4,
        "oxygen_beds_total": 8,
    },
    {
        "ward_code": "ORTHO-3",
        "ward_name": "Orthopedics & Trauma Rooms",
        "ward_type": "private",
        "floor_level": 3,
        "wing": "Ortho Wing",
        "total_beds": 14,
        "ventilators_total": 0,
        "oxygen_beds_total": 4,
    },
    {
        "ward_code": "NICU-4",
        "ward_name": "Neonatal & Pediatric ICU (NICU)",
        "ward_type": "nicu",
        "floor_level": 4,
        "wing": "Pediatric Wing",
        "total_beds": 8,
        "ventilators_total": 4,
        "oxygen_beds_total": 8,
    },
    {
        "ward_code": "MAT-4",
        "ward_name": "Maternity & Semi-Private Ward",
        "ward_type": "semi_private",
        "floor_level": 4,
        "wing": "Women Clinic Wing",
        "total_beds": 12,
        "ventilators_total": 0,
        "oxygen_beds_total": 4,
    },
]

_WARD_TYPE_ORDER = {
    "emergency": 0,
    "icu": 1,
    "ccu": 2,
    "nicu": 3,
    "semi_private": 4,
    "private": 5,
    "general": 6,
}


def seed_default_wards(db: Session) -> int:
    """Idempotently ensure baseline hospital wards exist with zero fabricated occupancy."""
    existing_codes = {code for (code,) in db.query(HospitalWard.ward_code).all()}
    now = get_hospital_now()
    created = 0
    for spec in DEFAULT_WARDS:
        if spec["ward_code"] in existing_codes:
            continue
        db.add(
            HospitalWard(
                ward_code=spec["ward_code"],
                ward_name=spec["ward_name"],
                ward_type=spec["ward_type"],
                floor_level=spec["floor_level"],
                wing=spec["wing"],
                total_beds=spec["total_beds"],
                occupied_beds=0,
                reserved_beds=0,
                maintenance_beds=0,
                ventilators_total=spec["ventilators_total"],
                ventilators_available=spec["ventilators_total"],
                oxygen_beds_total=spec["oxygen_beds_total"],
                oxygen_beds_available=spec["oxygen_beds_total"],
                note=None,
                is_active=True,
                updated_by_username="system_init",
                updated_by_role="system",
                updated_at=now,
            )
        )
        created += 1
    if created:
        db.commit()
    return created


def _available_beds(row: HospitalWard) -> int:
    return max(0, int(row.total_beds) - int(row.occupied_beds) - int(row.reserved_beds) - int(row.maintenance_beds))


def _format_ward(row: HospitalWard) -> dict:
    return {
        "id": row.id,
        "ward_code": row.ward_code,
        "ward_name": row.ward_name,
        "ward_type": row.ward_type,
        "floor_level": int(row.floor_level),
        "wing": row.wing,
        "total_beds": int(row.total_beds),
        "available_beds": _available_beds(row),
        "occupied_beds": int(row.occupied_beds),
        "reserved_beds": int(row.reserved_beds),
        "maintenance_beds": int(row.maintenance_beds),
        "ventilators_total": int(row.ventilators_total),
        "ventilators_available": int(row.ventilators_available),
        "oxygen_beds_total": int(row.oxygen_beds_total),
        "oxygen_beds_available": int(row.oxygen_beds_available),
        "note": row.note,
        "is_active": bool(row.is_active),
        "updated_by_role": row.updated_by_role or "system",
        "is_baseline": (row.updated_by_username or "system_init") == "system_init",
        "updated_at": row.updated_at.isoformat() if row.updated_at else "",
    }


def _require_desk_role(current_user: User, db: Session, request: Request, action: str, ward_id: int) -> None:
    if current_user.role not in ("receptionist", "admin"):
        log_security_audit(
            db,
            actor_type=current_user.role,
            actor_id=current_user.id,
            action=action,
            resource_type="hospital_ward",
            resource_id=str(ward_id),
            outcome="denied",
            ip_address=get_client_ip(request),
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Reception or Admin staff may update bed availability.",
        )


def _validate_invariants(
    *,
    total: int,
    occupied: int,
    reserved: int,
    maintenance: int,
    vents_total: int,
    vents_avail: int,
    o2_total: int,
    o2_avail: int,
) -> None:
    if min(total, occupied, reserved, maintenance, vents_total, vents_avail, o2_total, o2_avail) < 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bed counts cannot be negative.")
    if occupied + reserved + maintenance > total:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Occupied + Reserved + Maintenance beds cannot exceed Total beds.",
        )
    if vents_total > total:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Total ventilators cannot exceed total beds in the ward.",
        )
    if vents_avail > vents_total:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Available ventilators cannot exceed total ventilators.",
        )
    if o2_total > total:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Total oxygen beds cannot exceed total beds in the ward.",
        )
    if o2_avail > o2_total:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Available oxygen beds cannot exceed total oxygen beds.",
        )


@router.get("", response_model=HospitalBedsSummaryResponse)
def list_hospital_beds(
    response: Response,
    ward_type: Optional[WARD_TYPE_LITERAL] = Query(None),
    floor_level: Optional[int] = Query(None, ge=0, le=5),
    db: Session = Depends(get_db),
):
    """Public read-only, non-PII IPD bed & ICU availability summary."""
    response.headers["Cache-Control"] = "no-store, max-age=0"

    q = db.query(HospitalWard).filter(HospitalWard.is_active.is_(True))
    if ward_type is not None:
        q = q.filter(HospitalWard.ward_type == ward_type)
    if floor_level is not None:
        q = q.filter(HospitalWard.floor_level == floor_level)

    rows: List[HospitalWard] = q.all()
    rows.sort(key=lambda r: (_WARD_TYPE_ORDER.get(r.ward_type, 99), r.floor_level, r.ward_code))

    # Compute hospital-wide summary across all active wards regardless of filter
    all_active = db.query(HospitalWard).filter(HospitalWard.is_active.is_(True)).all()
    last_updated_dt = None
    has_desk_update = False
    summary = {
        "total_beds": 0,
        "available_beds": 0,
        "occupied_beds": 0,
        "reserved_beds": 0,
        "maintenance_beds": 0,
        "icu_total": 0,
        "icu_available": 0,
        "emergency_total": 0,
        "emergency_available": 0,
        "ventilators_total": 0,
        "ventilators_available": 0,
        "oxygen_beds_total": 0,
        "oxygen_beds_available": 0,
        "active_wards": len(all_active),
    }

    for r in all_active:
        avail = _available_beds(r)
        summary["total_beds"] += int(r.total_beds)
        summary["available_beds"] += avail
        summary["occupied_beds"] += int(r.occupied_beds)
        summary["reserved_beds"] += int(r.reserved_beds)
        summary["maintenance_beds"] += int(r.maintenance_beds)
        summary["ventilators_total"] += int(r.ventilators_total)
        summary["ventilators_available"] += int(r.ventilators_available)
        summary["oxygen_beds_total"] += int(r.oxygen_beds_total)
        summary["oxygen_beds_available"] += int(r.oxygen_beds_available)
        if r.ward_type in ("icu", "ccu", "nicu"):
            summary["icu_total"] += int(r.total_beds)
            summary["icu_available"] += avail
        if r.ward_type == "emergency":
            summary["emergency_total"] += int(r.total_beds)
            summary["emergency_available"] += avail
        if (r.updated_by_username or "system_init") != "system_init":
            has_desk_update = True
        if r.updated_at and (last_updated_dt is None or r.updated_at > last_updated_dt):
            last_updated_dt = r.updated_at

    return {
        "summary": summary,
        "wards": [_format_ward(r) for r in rows],
        "last_updated": last_updated_dt.isoformat() if last_updated_dt else None,
        "has_desk_update": has_desk_update,
    }


@router.patch(
    "/{ward_id}",
    response_model=HospitalWardResponse,
    dependencies=[Depends(rate_limit(scope="beds_update", max_requests=60, window_seconds=60))],
)
def update_ward_beds(
    ward_id: int,
    payload: HospitalWardUpdate,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Update ward bed, ventilator, or oxygen counts directly (Reception/Admin only)."""
    _require_desk_role(current_user, db, request, "update_ward_beds", ward_id)

    q = db.query(HospitalWard).filter(HospitalWard.id == ward_id)
    if db.bind and db.bind.dialect.name != "sqlite":
        q = q.with_for_update()
    row = q.first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hospital ward not found.")

    total = row.total_beds if payload.total_beds is None else int(payload.total_beds)
    occupied = row.occupied_beds if payload.occupied_beds is None else int(payload.occupied_beds)
    reserved = row.reserved_beds if payload.reserved_beds is None else int(payload.reserved_beds)
    maintenance = row.maintenance_beds if payload.maintenance_beds is None else int(payload.maintenance_beds)
    vents_total = row.ventilators_total if payload.ventilators_total is None else int(payload.ventilators_total)
    vents_avail = row.ventilators_available if payload.ventilators_available is None else int(payload.ventilators_available)
    o2_total = row.oxygen_beds_total if payload.oxygen_beds_total is None else int(payload.oxygen_beds_total)
    o2_avail = row.oxygen_beds_available if payload.oxygen_beds_available is None else int(payload.oxygen_beds_available)

    # Clamp dependent available counts smoothly ONLY when total itself is shrunk and avail wasn't explicitly set
    if payload.ventilators_total is not None and payload.ventilators_available is None and vents_avail > vents_total:
        vents_avail = vents_total
    if payload.oxygen_beds_total is not None and payload.oxygen_beds_available is None and o2_avail > o2_total:
        o2_avail = o2_total

    _validate_invariants(
        total=total,
        occupied=occupied,
        reserved=reserved,
        maintenance=maintenance,
        vents_total=vents_total,
        vents_avail=vents_avail,
        o2_total=o2_total,
        o2_avail=o2_avail,
    )

    row.total_beds = total
    row.occupied_beds = occupied
    row.reserved_beds = reserved
    row.maintenance_beds = maintenance
    row.ventilators_total = vents_total
    row.ventilators_available = vents_avail
    row.oxygen_beds_total = o2_total
    row.oxygen_beds_available = o2_avail
    if "note" in payload.model_fields_set:
        clean_note = (payload.note or "").strip()
        row.note = clean_note or None
    if payload.is_active is not None:
        row.is_active = bool(payload.is_active)

    row.updated_by_username = current_user.username
    row.updated_by_role = current_user.role
    row.updated_at = get_hospital_now()

    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="update_ward_beds",
        resource_type="hospital_ward",
        resource_id=str(row.id),
        detail=f"{row.ward_code}: occ={row.occupied_beds} res={row.reserved_beds} mnt={row.maintenance_beds} tot={row.total_beds}",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    publish_beds_event(row.id, "update")
    return _format_ward(row)


@router.post(
    "/{ward_id}/action",
    response_model=HospitalWardResponse,
    dependencies=[Depends(rate_limit(scope="beds_action", max_requests=120, window_seconds=60))],
)
def perform_ward_bed_action(
    ward_id: int,
    payload: HospitalWardActionRequest,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Atomic 1-click bed transition (admit, discharge, reserve, maintenance) for Reception/Admin."""
    _require_desk_role(current_user, db, request, f"bed_action_{payload.action}", ward_id)

    q = db.query(HospitalWard).filter(HospitalWard.id == ward_id, HospitalWard.is_active.is_(True))
    if db.bind and db.bind.dialect.name != "sqlite":
        q = q.with_for_update()
    row = q.first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active hospital ward not found.")

    avail = _available_beds(row)
    act = payload.action

    if act == "admit":
        if avail <= 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No available beds in this ward.")
        row.occupied_beds += 1
    elif act == "discharge":
        if row.occupied_beds <= 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No occupied beds to discharge.")
        row.occupied_beds -= 1
    elif act == "reserve":
        if avail <= 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No available beds to reserve.")
        row.reserved_beds += 1
    elif act == "release_reserved":
        if row.reserved_beds <= 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No reserved beds to release.")
        row.reserved_beds -= 1
    elif act == "occupy_reserved":
        if row.reserved_beds <= 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No reserved beds to admit.")
        row.reserved_beds -= 1
        row.occupied_beds += 1
    elif act == "mark_maintenance":
        if avail <= 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No free beds available for maintenance.")
        row.maintenance_beds += 1
    elif act == "clear_maintenance":
        if row.maintenance_beds <= 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No beds currently marked for maintenance.")
        row.maintenance_beds -= 1

    if payload.note is not None:
        clean_note = payload.note.strip()
        row.note = clean_note or None

    row.updated_by_username = current_user.username
    row.updated_by_role = current_user.role
    row.updated_at = get_hospital_now()

    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action=f"bed_action_{act}",
        resource_type="hospital_ward",
        resource_id=str(row.id),
        detail=f"{row.ward_code}: occ={row.occupied_beds} res={row.reserved_beds} mnt={row.maintenance_beds} tot={row.total_beds}",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    publish_beds_event(row.id, act)
    return _format_ward(row)
