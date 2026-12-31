"""Insurance / TPA Pre-Authorization Cashless Desk endpoints.

Internal tracker for PM-JAY, MJPJAY, Private TPA & Corporate pre-authorization
requests. Enforces strict anti-IDOR patient ownership, Reception/Admin-only desk
review (doctors blocked), and policy number masking in logs.
"""

from __future__ import annotations

import secrets
from datetime import date, timedelta
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.auth import get_current_actor, get_current_patient, log_security_audit, require_staff
from backend.config import get_hospital_now, get_hospital_today
from backend.db import get_db
from backend.models import FamilyMember, InsurancePreAuthRequest, Patient, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.schemas import (
    INSURANCE_STATUS_LITERAL,
    InsurancePreAuthCreate,
    InsurancePreAuthResponse,
    InsurancePreAuthReview,
)

router = APIRouter(prefix="/api/insurance", tags=["insurance-tpa"])

_ALLOWED_TRANSITIONS = {
    "submitted": {"under_review", "query_raised", "approved", "rejected", "cancelled"},
    "under_review": {"query_raised", "approved", "rejected", "cancelled"},
    "query_raised": {"under_review", "approved", "rejected", "cancelled"},
    "approved": set(),
    "rejected": set(),
    "cancelled": set(),
}


def _mask_policy(raw: str) -> str:
    s = (raw or "").strip()
    if len(s) <= 4:
        return "*" * len(s)
    return f"{'X' * (len(s) - 4)}{s[-4:]}"


def _format_req(row: InsurancePreAuthRequest, *, include_policy_full: bool = False) -> dict:
    return {
        "id": row.id,
        "request_code": row.request_code,
        "patient_id": row.patient_id,
        "patient_name": row.patient.name if row.patient else None,
        "family_member_id": row.family_member_id,
        "family_member_name": row.family_member.name if row.family_member else None,
        "family_member_relation": row.family_member.relation if row.family_member else None,
        "scheme_type": row.scheme_type,
        "insurer_name": row.insurer_name,
        "policy_number_masked": _mask_policy(row.policy_number),
        "policy_number": row.policy_number if include_policy_full else None,
        "tpa_member_id": row.tpa_member_id,
        "planned_procedure": row.planned_procedure,
        "estimated_amount": float(row.estimated_amount),
        "approved_amount": float(row.approved_amount) if row.approved_amount is not None else None,
        "preferred_admission_date": row.preferred_admission_date.isoformat() if row.preferred_admission_date else "",
        "status": row.status,
        "desk_remarks": row.desk_remarks,
        "updated_by_role": row.updated_by_role or "patient",
        "created_at": row.created_at.isoformat() if row.created_at else "",
        "updated_at": row.updated_at.isoformat() if row.updated_at else "",
    }


def _generate_request_code(db: Session) -> str:
    year = get_hospital_now().year
    for _ in range(10):
        code = f"TPA-{year}-{secrets.token_hex(3).upper()}"
        if not db.query(InsurancePreAuthRequest.id).filter(InsurancePreAuthRequest.request_code == code).first():
            return code
    return f"TPA-{year}-{secrets.token_hex(4).upper()}"


@router.post(
    "/preauth",
    response_model=InsurancePreAuthResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="insurance_create", max_requests=15, window_seconds=60))],
)
def submit_preauth_request(
    payload: InsurancePreAuthCreate,
    request: Request,
    patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    try:
        pref_date = date.fromisoformat(payload.preferred_admission_date)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid preferred_admission_date.")

    today = get_hospital_today()
    if pref_date < today or pref_date > today + timedelta(days=90):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Preferred admission date must be between today and 90 days ahead.",
        )

    if payload.family_member_id is not None:
        fm = (
            db.query(FamilyMember)
            .filter(
                FamilyMember.id == payload.family_member_id,
                FamilyMember.owner_patient_id == patient.id,
                FamilyMember.is_active.is_(True),
            )
            .first()
        )
        if not fm:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Selected family member does not belong to your account.",
            )

    now = get_hospital_now()
    row = InsurancePreAuthRequest(
        request_code=_generate_request_code(db),
        patient_id=patient.id,
        family_member_id=payload.family_member_id,
        scheme_type=payload.scheme_type,
        insurer_name=payload.insurer_name.strip(),
        policy_number=payload.policy_number.strip(),
        tpa_member_id=payload.tpa_member_id.strip() if payload.tpa_member_id else None,
        planned_procedure=payload.planned_procedure.strip(),
        estimated_amount=Decimal(str(round(payload.estimated_amount, 2))),
        approved_amount=None,
        preferred_admission_date=pref_date,
        status="submitted",
        desk_remarks=None,
        updated_by_role="patient",
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=patient.id,
        action="submit_insurance_preauth",
        resource_type="insurance_preauth",
        resource_id=str(row.id),
        detail=f"{row.request_code}: {row.scheme_type} ({_mask_policy(row.policy_number)})",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_req(row, include_policy_full=False)


@router.get("/preauth/my", response_model=List[InsurancePreAuthResponse])
def list_my_preauth_requests(
    patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(InsurancePreAuthRequest)
        .filter(InsurancePreAuthRequest.patient_id == patient.id)
        .order_by(InsurancePreAuthRequest.created_at.desc())
        .limit(30)
        .all()
    )
    return [_format_req(r, include_policy_full=False) for r in rows]


@router.get("/preauth", response_model=List[InsurancePreAuthResponse])
def list_all_preauth_requests(
    req_status: Optional[INSURANCE_STATUS_LITERAL] = Query(None, alias="status"),
    q: Optional[str] = Query(None, max_length=60),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if current_user.role not in ("receptionist", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Reception/TPA Desk or Admin staff may access insurance pre-authorizations.",
        )

    query = db.query(InsurancePreAuthRequest)
    if req_status is not None:
        query = query.filter(InsurancePreAuthRequest.status == req_status)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(
            or_(
                InsurancePreAuthRequest.request_code.ilike(needle),
                InsurancePreAuthRequest.insurer_name.ilike(needle),
            )
        )
    rows = query.order_by(InsurancePreAuthRequest.created_at.desc()).limit(100).all()
    return [_format_req(r, include_policy_full=True) for r in rows]


@router.patch("/preauth/{req_id}/review", response_model=InsurancePreAuthResponse)
def review_preauth_request(
    req_id: int,
    payload: InsurancePreAuthReview,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    if current_user.role not in ("receptionist", "admin"):
        log_security_audit(
            db,
            actor_type=current_user.role,
            actor_id=current_user.id,
            action="review_insurance_preauth",
            resource_type="insurance_preauth",
            resource_id=str(req_id),
            outcome="denied",
            ip_address=get_client_ip(request),
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Reception/TPA Desk or Admin staff may review pre-authorizations.",
        )

    row = db.query(InsurancePreAuthRequest).filter(InsurancePreAuthRequest.id == req_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pre-authorization request not found.")

    if payload.status not in _ALLOWED_TRANSITIONS.get(row.status, set()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid transition from '{row.status}' to '{payload.status}'.",
        )

    if payload.status == "approved":
        if payload.approved_amount is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="approved_amount is required when approving a pre-authorization.",
            )
        if Decimal(str(payload.approved_amount)) > Decimal(str(row.estimated_amount)):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Approved amount cannot exceed estimated amount.",
            )
        row.approved_amount = Decimal(str(round(payload.approved_amount, 2)))
    elif payload.approved_amount is not None:
        row.approved_amount = Decimal(str(round(payload.approved_amount, 2)))

    if payload.desk_remarks is not None:
        row.desk_remarks = payload.desk_remarks.strip() or None
    row.status = payload.status
    row.updated_by_role = current_user.role
    row.updated_at = get_hospital_now()
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action=f"insurance_status_{payload.status}",
        resource_type="insurance_preauth",
        resource_id=str(row.id),
        detail=f"{row.request_code} ({_mask_policy(row.policy_number)})",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_req(row, include_policy_full=True)


@router.patch("/preauth/{req_id}/cancel", response_model=InsurancePreAuthResponse)
def cancel_preauth_request(
    req_id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    row = db.query(InsurancePreAuthRequest).filter(InsurancePreAuthRequest.id == req_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pre-authorization request not found.")

    if actor["type"] == "patient":
        pat: Patient = actor["patient"]
        if row.patient_id != pat.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot cancel another patient's request.")
        if row.status not in ("submitted", "query_raised"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only submitted or queried requests can be cancelled.")
        actor_type, actor_id, full_pol = "patient", pat.id, False
    else:
        user: User = actor["user"]
        if user.role not in ("receptionist", "admin"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Reception/TPA Desk or Admin may cancel.")
        if "cancelled" not in _ALLOWED_TRANSITIONS.get(row.status, set()):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Request cannot be cancelled in current state.")
        actor_type, actor_id, full_pol = user.role, user.id, True

    row.status = "cancelled"
    row.updated_by_role = actor_type
    row.updated_at = get_hospital_now()
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=actor_type,
        actor_id=actor_id,
        action="cancel_insurance_preauth",
        resource_type="insurance_preauth",
        resource_id=str(row.id),
        detail=f"{row.request_code} ({_mask_policy(row.policy_number)})",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_req(row, include_policy_full=full_pol)
