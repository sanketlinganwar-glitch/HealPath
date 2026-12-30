"""Live Doctor Delay & OPD Status Broadcast Banner endpoints."""

from __future__ import annotations

from datetime import timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import and_, case, or_
from sqlalchemy.orm import Session

from backend.auth import log_security_audit, require_admin, require_staff
from backend.config import get_hospital_now
from backend.db import get_db
from backend.models import Department, Doctor, OPDBroadcast, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.schemas import OPDBroadcastCreate, OPDBroadcastResponse
from backend.services.realtime import publish_broadcast_event

router = APIRouter(prefix="/api/broadcasts", tags=["broadcasts"])

MAX_ACTIVE_BROADCASTS = 10


def _format_broadcast(row: OPDBroadcast) -> dict:
    return {
        "id": row.id,
        "title": row.title,
        "message": row.message,
        "severity": row.severity,
        "department_id": row.department_id,
        "department_name": row.department.name if row.department else None,
        "doctor_id": row.doctor_id,
        "doctor_name": row.doctor.name if row.doctor else None,
        "delay_minutes": row.delay_minutes,
        "is_active": bool(row.is_active),
        "expires_at": row.expires_at.isoformat() if row.expires_at else None,
        "created_by_username": row.created_by_username,
        "created_by_role": row.created_by_role,
        "created_at": row.created_at.isoformat() if row.created_at else "",
    }


def _active_filter(now):
    return and_(
        OPDBroadcast.is_active.is_(True),
        or_(OPDBroadcast.expires_at.is_(None), OPDBroadcast.expires_at > now),
    )


@router.get("/active", response_model=List[OPDBroadcastResponse])
def get_active_broadcasts(
    department_id: Optional[int] = Query(None, ge=1),
    doctor_id: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
):
    """Public read-only list of live, unexpired OPD status & doctor delay broadcasts."""
    now = get_hospital_now()
    q = db.query(OPDBroadcast).filter(_active_filter(now))

    if doctor_id is not None:
        doc = db.query(Doctor).filter(Doctor.id == doctor_id).first()
        dept_scope = doc.department_id if doc else department_id
        if dept_scope is not None:
            q = q.filter(
                or_(
                    OPDBroadcast.doctor_id == doctor_id,
                    and_(OPDBroadcast.doctor_id.is_(None), OPDBroadcast.department_id == dept_scope),
                    and_(OPDBroadcast.doctor_id.is_(None), OPDBroadcast.department_id.is_(None)),
                )
            )
        else:
            q = q.filter(
                or_(
                    OPDBroadcast.doctor_id == doctor_id,
                    and_(OPDBroadcast.doctor_id.is_(None), OPDBroadcast.department_id.is_(None)),
                )
            )
    elif department_id is not None:
        q = q.filter(
            or_(
                OPDBroadcast.department_id == department_id,
                and_(OPDBroadcast.department_id.is_(None), OPDBroadcast.doctor_id.is_(None)),
            )
        )

    severity_rank = case(
        (OPDBroadcast.severity == "urgent", 0),
        (OPDBroadcast.severity == "warning", 1),
        else_=2,
    )
    rows = (
        q.order_by(severity_rank.asc(), OPDBroadcast.created_at.desc())
        .limit(MAX_ACTIVE_BROADCASTS)
        .all()
    )
    return [_format_broadcast(r) for r in rows]


@router.get("", response_model=List[OPDBroadcastResponse])
def list_all_broadcasts(
    active_only: bool = Query(False),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Staff listing of live and recent historical OPD status broadcasts."""
    now = get_hospital_now()
    q = db.query(OPDBroadcast)
    if active_only:
        q = q.filter(_active_filter(now))
    if current_user.role == "doctor" and current_user.doctor_id:
        doc = db.query(Doctor).filter(Doctor.id == current_user.doctor_id).first()
        dept_id = doc.department_id if doc else None
        q = q.filter(
            or_(
                OPDBroadcast.doctor_id == current_user.doctor_id,
                OPDBroadcast.created_by_user_id == current_user.id,
                and_(OPDBroadcast.doctor_id.is_(None), OPDBroadcast.department_id == dept_id) if dept_id else False,
                and_(OPDBroadcast.doctor_id.is_(None), OPDBroadcast.department_id.is_(None)),
            )
        )
    rows = q.order_by(OPDBroadcast.is_active.desc(), OPDBroadcast.created_at.desc()).limit(50).all()
    return [_format_broadcast(r) for r in rows]


@router.post(
    "",
    response_model=OPDBroadcastResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="broadcast_create", max_requests=20, window_seconds=60))],
)
def create_broadcast(
    payload: OPDBroadcastCreate,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Create a live OPD delay or status broadcast banner (strict RBAC scoped for doctors)."""
    now = get_hospital_now()
    active_count = db.query(OPDBroadcast).filter(_active_filter(now)).count()
    if active_count >= MAX_ACTIVE_BROADCASTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximum {MAX_ACTIVE_BROADCASTS} active broadcasts allowed. Clear an old notice first.",
        )

    dept_id = payload.department_id
    doc_id = payload.doctor_id

    if current_user.role == "doctor":
        if not current_user.doctor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctor account is not linked to a clinician profile.",
            )
        own_doc = db.query(Doctor).filter(Doctor.id == current_user.doctor_id).first()
        if not own_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked doctor profile not found.")
        if doc_id is not None and doc_id != own_doc.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctors may only publish delay notices for their own OPD.",
            )
        if dept_id is not None and dept_id != own_doc.department_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctors may only publish notices within their assigned department.",
            )
        # Auto-scope doctor broadcasts strictly to self
        doc_id = own_doc.id
        dept_id = own_doc.department_id
    else:
        if doc_id is not None:
            doc = db.query(Doctor).filter(Doctor.id == doc_id).first()
            if not doc:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Doctor not found.")
            dept_id = doc.department_id
        elif dept_id is not None:
            dept = db.query(Department).filter(Department.id == dept_id).first()
            if not dept:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found.")

    row = OPDBroadcast(
        title=payload.title.strip(),
        message=payload.message.strip(),
        severity=payload.severity,
        department_id=dept_id,
        doctor_id=doc_id,
        delay_minutes=payload.delay_minutes,
        is_active=True,
        expires_at=now + timedelta(minutes=int(payload.duration_minutes)),
        created_by_user_id=current_user.id,
        created_by_username=current_user.username,
        created_by_role=current_user.role,
        created_at=now,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    publish_broadcast_event("created")

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="create_opd_broadcast",
        resource_type="opd_broadcast",
        resource_id=str(row.id),
        outcome="success",
        detail=f"severity={row.severity} dept={row.department_id} doc={row.doctor_id} delay={row.delay_minutes}",
        ip_address=get_client_ip(request),
    )
    return _format_broadcast(row)


@router.patch("/{broadcast_id}/clear", response_model=OPDBroadcastResponse)
def clear_broadcast(
    broadcast_id: int,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Deactivate a live OPD broadcast banner cleanly."""
    row = db.query(OPDBroadcast).filter(OPDBroadcast.id == broadcast_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Broadcast not found.")

    if current_user.role == "doctor":
        if row.doctor_id != current_user.doctor_id and row.created_by_user_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctors may only clear their own OPD notices.",
            )

    row.is_active = False
    db.commit()
    db.refresh(row)
    publish_broadcast_event("cleared")

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="clear_opd_broadcast",
        resource_type="opd_broadcast",
        resource_id=str(row.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_broadcast(row)


@router.delete("/{broadcast_id}")
def delete_broadcast(
    broadcast_id: int,
    request: Request,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only permanent removal of an OPD broadcast record."""
    row = db.query(OPDBroadcast).filter(OPDBroadcast.id == broadcast_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Broadcast not found.")
    db.delete(row)
    db.commit()
    publish_broadcast_event("deleted")
    log_security_audit(
        db,
        actor_type="admin",
        actor_id=current_user.id,
        action="delete_opd_broadcast",
        resource_type="opd_broadcast",
        resource_id=str(broadcast_id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"status": "deleted", "id": broadcast_id}
