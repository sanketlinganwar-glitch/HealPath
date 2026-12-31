"""Diagnostic Lab Test Catalog & Booking endpoints.

Public catalog exposes indicative non-PII hospital tests & turnaround times only.
All bookings strictly enforce patient ownership (anti-IDOR), family member
ownership, and server-side fee calculation from active catalog rows.
"""

from __future__ import annotations

import json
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
from backend.models import FamilyMember, LabBooking, LabTestCatalog, Patient, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.schemas import (
    LAB_CATEGORY_LITERAL,
    LAB_STATUS_LITERAL,
    LabBookingCreate,
    LabBookingResponse,
    LabBookingStatusUpdate,
    LabTestCatalogResponse,
)

router = APIRouter(prefix="/api/labs", tags=["lab-bookings"])

DEFAULT_LAB_TESTS = [
    {"test_code": "CBC", "name": "Complete Blood Count (CBC)", "category": "pathology", "fee": 350, "fasting_required": False, "turnaround_label": "Same day (4–6 hrs)", "sample_type": "Whole Blood (EDTA)", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "HBA1C", "name": "HbA1c (Glycated Hemoglobin)", "category": "pathology", "fee": 550, "fasting_required": False, "turnaround_label": "Same day (6 hrs)", "sample_type": "Whole Blood (EDTA)", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "FBS", "name": "Fasting Blood Sugar (FBS)", "category": "pathology", "fee": 120, "fasting_required": True, "turnaround_label": "Same day (2 hrs)", "sample_type": "Plasma / Serum", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "LIPID", "name": "Lipid Profile (Complete)", "category": "pathology", "fee": 650, "fasting_required": True, "turnaround_label": "Same day (6 hrs)", "sample_type": "Serum (10–12 hr fasting)", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "LFT", "name": "Liver Function Test (LFT)", "category": "pathology", "fee": 750, "fasting_required": False, "turnaround_label": "Same day (6 hrs)", "sample_type": "Serum", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "KFT", "name": "Kidney Function Test (KFT / RFT)", "category": "pathology", "fee": 700, "fasting_required": False, "turnaround_label": "Same day (6 hrs)", "sample_type": "Serum", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "TSH", "name": "Thyroid Profile (T3, T4, TSH)", "category": "pathology", "fee": 600, "fasting_required": False, "turnaround_label": "Next day", "sample_type": "Serum", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "CRP", "name": "C-Reactive Protein (CRP)", "category": "pathology", "fee": 450, "fasting_required": False, "turnaround_label": "Same day (4 hrs)", "sample_type": "Serum", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "URINE-R", "name": "Urine Routine & Microscopy", "category": "pathology", "fee": 180, "fasting_required": False, "turnaround_label": "Same day (2 hrs)", "sample_type": "Clean-catch Urine", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "DENGUE", "name": "Dengue NS1 + IgG / IgM Panel", "category": "pathology", "fee": 900, "fasting_required": False, "turnaround_label": "Same day (4 hrs)", "sample_type": "Serum", "location_label": "Central Pathology Lab (Ground Floor)"},
    {"test_code": "CXR-PA", "name": "Chest X-Ray (PA View)", "category": "radiology", "fee": 400, "fasting_required": False, "turnaround_label": "Same day (1 hr)", "sample_type": "Imaging (No sample)", "location_label": "Room 6 (Imaging Suite, Ground Floor)"},
    {"test_code": "USG-ABD", "name": "Ultrasound Whole Abdomen", "category": "radiology", "fee": 1200, "fasting_required": True, "turnaround_label": "Same day (2 hrs)", "sample_type": "Imaging (6–8 hr fasting)", "location_label": "Room 6 (Imaging Suite, Ground Floor)"},
    {"test_code": "ECG", "name": "12-Lead Electrocardiogram (ECG)", "category": "cardiac", "fee": 300, "fasting_required": False, "turnaround_label": "Immediate (30 min)", "sample_type": "Cardiac Trace (No sample)", "location_label": "Diagnostics Wing (Ground Floor)"},
]

_ALLOWED_TRANSITIONS = {
    "booked": {"sample_collected", "cancelled"},
    "sample_collected": {"processing", "cancelled"},
    "processing": {"report_ready", "cancelled"},
    "report_ready": set(),
    "cancelled": set(),
}


def seed_default_lab_tests(db: Session) -> int:
    """Idempotently seed Sanjeevan Hospital's indicative diagnostic test catalog."""
    existing_codes = {code for (code,) in db.query(LabTestCatalog.test_code).all()}
    created = 0
    for item in DEFAULT_LAB_TESTS:
        if item["test_code"] in existing_codes:
            continue
        db.add(
            LabTestCatalog(
                test_code=item["test_code"],
                name=item["name"],
                category=item["category"],
                fee=Decimal(str(item["fee"])),
                fasting_required=item["fasting_required"],
                turnaround_label=item["turnaround_label"],
                sample_type=item["sample_type"],
                location_label=item["location_label"],
                is_active=True,
            )
        )
        created += 1
    if created:
        db.commit()
    return created


def _format_catalog(row: LabTestCatalog) -> dict:
    return {
        "id": row.id,
        "test_code": row.test_code,
        "name": row.name,
        "category": row.category,
        "fee": float(row.fee),
        "fasting_required": bool(row.fasting_required),
        "turnaround_label": row.turnaround_label,
        "sample_type": row.sample_type,
        "location_label": row.location_label,
        "is_active": bool(row.is_active),
    }


def _format_booking(row: LabBooking, *, include_staff_fields: bool = True) -> dict:
    try:
        items = json.loads(row.items_json) if row.items_json else []
    except Exception:
        items = []
    if not isinstance(items, list):
        items = []
    return {
        "id": row.id,
        "booking_code": row.booking_code,
        "patient_id": row.patient_id,
        "patient_name": row.patient.name if include_staff_fields and row.patient else (row.patient.name if row.patient else None),
        "patient_phone": row.patient.phone if include_staff_fields and row.patient else None,
        "family_member_id": row.family_member_id,
        "family_member_name": row.family_member.name if row.family_member else None,
        "family_member_relation": row.family_member.relation if row.family_member else None,
        "collection_type": row.collection_type,
        "preferred_date": row.preferred_date.isoformat() if row.preferred_date else "",
        "slot_window": row.slot_window,
        "items": items,
        "total_amount": float(row.total_amount),
        "fasting_required": bool(row.fasting_required),
        "status": row.status,
        "contact_address": row.contact_address,
        "notes": row.notes,
        "sample_collected_at": row.sample_collected_at.isoformat() if row.sample_collected_at else None,
        "report_ready_at": row.report_ready_at.isoformat() if row.report_ready_at else None,
        "updated_by_role": row.updated_by_role or "patient",
        "created_at": row.created_at.isoformat() if row.created_at else "",
        "updated_at": row.updated_at.isoformat() if row.updated_at else "",
    }


def _generate_booking_code(db: Session) -> str:
    year = get_hospital_now().year
    for _ in range(10):
        code = f"LAB-{year}-{secrets.token_hex(3).upper()}"
        exists = db.query(LabBooking.id).filter(LabBooking.booking_code == code).first()
        if not exists:
            return code
    return f"LAB-{year}-{secrets.token_hex(4).upper()}"


@router.get("/tests", response_model=List[LabTestCatalogResponse])
def list_lab_tests(
    category: Optional[LAB_CATEGORY_LITERAL] = Query(None),
    q: Optional[str] = Query(None, max_length=60),
    db: Session = Depends(get_db),
):
    """Public non-PII diagnostic test catalog."""
    query = db.query(LabTestCatalog).filter(LabTestCatalog.is_active.is_(True))
    if category is not None:
        query = query.filter(LabTestCatalog.category == category)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(or_(LabTestCatalog.name.ilike(needle), LabTestCatalog.test_code.ilike(needle)))
    rows = query.order_by(LabTestCatalog.category.asc(), LabTestCatalog.name.asc()).all()
    return [_format_catalog(r) for r in rows]


@router.post(
    "/bookings",
    response_model=LabBookingResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="lab_booking_create", max_requests=20, window_seconds=60))],
)
def create_lab_booking(
    payload: LabBookingCreate,
    request: Request,
    patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Create a lab test booking for the authenticated patient or own family member."""
    try:
        pref_date = date.fromisoformat(payload.preferred_date)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid preferred_date format.")

    today = get_hospital_today()
    if pref_date < today or pref_date > today + timedelta(days=30):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Preferred date must be between today and 30 days from today.",
        )

    clean_codes = list(dict.fromkeys(c.strip().upper() for c in payload.test_codes if c and c.strip()))
    if not clean_codes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one diagnostic test.")

    catalog_rows = (
        db.query(LabTestCatalog)
        .filter(LabTestCatalog.test_code.in_(clean_codes), LabTestCatalog.is_active.is_(True))
        .all()
    )
    by_code = {r.test_code.upper(): r for r in catalog_rows}
    missing = [c for c in clean_codes if c not in by_code]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown or inactive test code(s): {', '.join(missing)}",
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

    if payload.collection_type == "home_sample":
        clean_addr = (payload.contact_address or "").strip()
        if len(clean_addr) < 8:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Home sample collection requires a pickup address (at least 8 characters).",
            )
        # Disallow radiology/cardiac imaging for home sample collection
        non_home = [by_code[c].name for c in clean_codes if by_code[c].category != "pathology"]
        if non_home:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Radiology and ECG tests require a walk-in visit at the hospital.",
            )
    else:
        clean_addr = (payload.contact_address or "").strip() or None

    items = []
    total = Decimal("0.00")
    fasting = False
    for c in clean_codes:
        row = by_code[c]
        fee_dec = Decimal(str(row.fee)).quantize(Decimal("0.01"))
        total += fee_dec
        if row.fasting_required:
            fasting = True
        items.append({
            "test_code": row.test_code,
            "name": row.name,
            "category": row.category,
            "fee": float(fee_dec),
            "fasting_required": bool(row.fasting_required),
        })

    now = get_hospital_now()
    booking = LabBooking(
        booking_code=_generate_booking_code(db),
        patient_id=patient.id,
        family_member_id=payload.family_member_id,
        collection_type=payload.collection_type,
        preferred_date=pref_date,
        slot_window=payload.slot_window,
        items_json=json.dumps(items),
        total_amount=total,
        fasting_required=fasting,
        status="booked",
        contact_address=clean_addr,
        notes=(payload.notes or "").strip() or None,
        updated_by_role="patient",
        created_at=now,
        updated_at=now,
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=patient.id,
        action="create_lab_booking",
        resource_type="lab_booking",
        resource_id=str(booking.id),
        detail=f"{booking.booking_code}: {len(items)} test(s), ₹{total}",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_booking(booking, include_staff_fields=False)


@router.get("/bookings/my", response_model=List[LabBookingResponse])
def list_my_lab_bookings(
    patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """List authenticated patient's own lab bookings."""
    rows = (
        db.query(LabBooking)
        .filter(LabBooking.patient_id == patient.id)
        .order_by(LabBooking.created_at.desc())
        .limit(50)
        .all()
    )
    return [_format_booking(r, include_staff_fields=False) for r in rows]


@router.patch("/bookings/{booking_id}/cancel", response_model=LabBookingResponse)
def cancel_lab_booking(
    booking_id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Cancel a booking (owning patient while 'booked', or Reception/Admin before report_ready)."""
    row = db.query(LabBooking).filter(LabBooking.id == booking_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab booking not found.")

    if actor["type"] == "patient":
        pat: Patient = actor["patient"]
        if row.patient_id != pat.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot cancel another patient's booking.")
        if row.status != "booked":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Only bookings awaiting sample collection can be cancelled online.",
            )
        actor_type, actor_id = "patient", pat.id
        include_staff = False
    else:
        user: User = actor["user"]
        if user.role not in ("receptionist", "admin"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Reception or Admin may cancel bookings.")
        if "cancelled" not in _ALLOWED_TRANSITIONS.get(row.status, set()):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Cannot cancel booking in '{row.status}' state.")
        actor_type, actor_id = user.role, user.id
        include_staff = True

    row.status = "cancelled"
    row.updated_by_role = actor_type
    row.updated_at = get_hospital_now()
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=actor_type,
        actor_id=actor_id,
        action="cancel_lab_booking",
        resource_type="lab_booking",
        resource_id=str(row.id),
        detail=row.booking_code,
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_booking(row, include_staff_fields=include_staff)


@router.get("/bookings", response_model=List[LabBookingResponse])
def list_all_lab_bookings(
    booking_status: Optional[LAB_STATUS_LITERAL] = Query(None, alias="status"),
    preferred_date: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    q: Optional[str] = Query(None, max_length=40),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Staff lab desk queue listing."""
    query = db.query(LabBooking)
    if booking_status is not None:
        query = query.filter(LabBooking.status == booking_status)
    if preferred_date is not None:
        try:
            query = query.filter(LabBooking.preferred_date == date.fromisoformat(preferred_date))
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid preferred_date.")
    if q and q.strip():
        needle = f"%{q.strip()}%"
        query = query.filter(LabBooking.booking_code.ilike(needle))
    rows = query.order_by(LabBooking.preferred_date.desc(), LabBooking.created_at.desc()).limit(100).all()
    return [_format_booking(r, include_staff_fields=True) for r in rows]


@router.patch("/bookings/{booking_id}/status", response_model=LabBookingResponse)
def update_lab_booking_status(
    booking_id: int,
    payload: LabBookingStatusUpdate,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Advance lab booking workflow status (Reception/Admin only)."""
    if current_user.role not in ("receptionist", "admin"):
        log_security_audit(
            db,
            actor_type=current_user.role,
            actor_id=current_user.id,
            action="update_lab_booking_status",
            resource_type="lab_booking",
            resource_id=str(booking_id),
            outcome="denied",
            ip_address=get_client_ip(request),
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Reception or Admin staff may update lab booking status.",
        )

    row = db.query(LabBooking).filter(LabBooking.id == booking_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab booking not found.")

    allowed = _ALLOWED_TRANSITIONS.get(row.status, set())
    if payload.status not in allowed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid status transition from '{row.status}' to '{payload.status}'.",
        )

    now = get_hospital_now()
    row.status = payload.status
    if payload.status == "sample_collected":
        row.sample_collected_at = now
    elif payload.status == "report_ready":
        row.report_ready_at = now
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
        action=f"lab_status_{payload.status}",
        resource_type="lab_booking",
        resource_id=str(row.id),
        detail=row.booking_code,
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_booking(row, include_staff_fields=True)
