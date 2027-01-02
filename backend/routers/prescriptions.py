import json
import hmac
import re
import secrets
import hashlib
from datetime import date, datetime
from typing import Any, Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query, status, Response, Request
from sqlalchemy.orm import Session

import backend.config as app_config
from backend.config import get_hospital_now
from backend.db import get_db
from backend.models import Prescription, Doctor, Patient, Token, Appointment, User, PrescriptionVerificationLog, RxTemplate
from backend.schemas import (
    PrescriptionCreate,
    PrescriptionResponse,
    PrescriptionVerificationResponse,
    RxTemplateCreate,
    RxTemplateResponse,
)
from backend.auth import require_staff, require_clinical_staff, get_current_actor, log_security_audit
from backend.rate_limit import rate_limit, get_client_ip
from backend.services.otp_service import OTPError, normalize_patient_phone_or_key
from backend.services.prescription_pdf import generate_prescription_pdf
from backend.services.abdm_fhir import build_fhir_prescription_bundle

router = APIRouter(prefix="/api/prescriptions", tags=["prescriptions"])


def _normalize_medicines_canonical(medicines: Any) -> str:
    """Serialize prescription medicines deterministically for HMAC signing & verification."""
    if medicines is None:
        items = []
    elif isinstance(medicines, str):
        try:
            items = json.loads(medicines) if medicines.strip() else []
        except Exception:
            return medicines.strip()
    else:
        items = medicines
    if not isinstance(items, list):
        items = []
    return json.dumps(items, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def compute_prescription_signature_hash(
    rx_number: str,
    doctor_name: str,
    doc_reg: str,
    patient_id: int,
    signed_at: datetime,
    verification_token: str,
    *,
    doctor_id: Optional[int] = None,
    diagnosis: Optional[str] = "",
    medicines: Any = None,
    clinical_notes: Optional[str] = "",
    tests_recommended: Optional[str] = "",
    follow_up_date: Optional[Any] = None,
) -> str:
    """Compute server-keyed HMAC-SHA256 verification digest covering all immutable prescription fields."""
    if isinstance(follow_up_date, date) and not isinstance(follow_up_date, datetime):
        follow_up_str = follow_up_date.isoformat()
    elif isinstance(follow_up_date, datetime):
        follow_up_str = follow_up_date.date().isoformat()
    else:
        follow_up_str = (str(follow_up_date).strip() if follow_up_date else "")

    canonical_payload = json.dumps(
        {
            "v": 2,
            "rx_number": rx_number or "",
            "verification_token": verification_token or "",
            "doctor_id": int(doctor_id) if doctor_id is not None else 0,
            "doctor_name": doctor_name or "",
            "doc_reg": doc_reg or "",
            "patient_id": int(patient_id),
            "diagnosis": (diagnosis or "").strip(),
            "medicines": _normalize_medicines_canonical(medicines),
            "clinical_notes": (clinical_notes or "").strip(),
            "tests_recommended": (tests_recommended or "").strip(),
            "follow_up_date": follow_up_str,
            "signed_at": signed_at.replace(microsecond=0).isoformat() if signed_at else "",
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    key = (app_config.QR_SECRET or app_config.JWT_SECRET).encode("utf-8")
    return hmac.new(key, canonical_payload.encode("utf-8"), hashlib.sha256).hexdigest()


def generate_prescription_number(db: Session) -> str:
    year = get_hospital_now().year
    count = db.query(Prescription).count() + 1
    rand_suffix = secrets.token_hex(2).upper()
    return f"RX-{year}-{count:04d}-{rand_suffix}"


def _doctor_is_authorized_for_patient(db: Session, doctor_id: Optional[int], patient_id: int) -> bool:
    """Verify a clinician has treated or has a scheduled encounter with the patient."""
    if not doctor_id:
        return False
    has_rx = (
        db.query(Prescription.id)
        .filter(Prescription.patient_id == patient_id, Prescription.doctor_id == doctor_id)
        .first()
    )
    if has_rx:
        return True
    has_token = (
        db.query(Token.id)
        .filter(Token.patient_id == patient_id, Token.doctor_id == doctor_id)
        .first()
    )
    if has_token:
        return True
    has_appt = (
        db.query(Appointment.id)
        .filter(Appointment.patient_id == patient_id, Appointment.doctor_id == doctor_id)
        .first()
    )
    return bool(has_appt)


def _authorize_prescription_read(db: Session, actor: dict, rx: Prescription) -> None:
    """Enforce strict ownership & clinical RBAC on single-prescription reads/PDF downloads."""
    role = actor.get("role")
    if actor["type"] == "patient":
        if rx.patient_id != actor["patient"].id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: you may only access your own prescriptions.",
            )
        return

    user: User = actor["user"]
    if role == "admin":
        return
    if role == "doctor":
        if rx.doctor_id == user.doctor_id or _doctor_is_authorized_for_patient(db, user.doctor_id, rx.patient_id):
            return
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: doctor is not authorized for this patient's prescription.",
        )

    # Receptionists and unknown roles do not get unapproved clinical prescription contents.
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Access forbidden: insufficient clinical privileges for prescription access.",
    )


def _audit_actor(db: Session, actor: dict, action: str, resource_type: str, resource_id: str, ip: str, outcome: str = "success") -> None:
    if actor["type"] == "patient":
        actor_type = "patient"
        actor_id = actor["patient"].id
    else:
        actor_type = actor["role"]
        actor_id = actor["user"].id
    log_security_audit(
        db,
        actor_type=actor_type,
        actor_id=actor_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        outcome=outcome,
        ip_address=ip,
    )


@router.post(
    "",
    response_model=PrescriptionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="prescription_create", max_requests=30, window_seconds=60))],
)
def create_digital_prescription(
    payload: PrescriptionCreate,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """
    Clinician action: Issue an official digital prescription (doctor or admin only).
    """
    client_ip = get_client_ip(request)
    if current_user.role not in ["doctor", "admin"]:
        log_security_audit(
            db,
            actor_type=current_user.role,
            actor_id=current_user.id,
            action="create_prescription",
            resource_type="prescription",
            outcome="denied",
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: only doctors or admins can issue prescriptions.",
        )

    if current_user.role == "doctor" and (not current_user.doctor_id or current_user.doctor_id != payload.doctor_id):
        log_security_audit(
            db,
            actor_type="doctor",
            actor_id=current_user.id,
            action="create_prescription",
            resource_type="prescription",
            outcome="denied",
            detail="Doctor attempted to issue prescription for another clinician",
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: doctors can only issue prescriptions under their own clinical profile.",
        )

    doctor = db.query(Doctor).filter(Doctor.id == payload.doctor_id).first()
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found")

    patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    if not patient.uhid:
        patient.uhid = f"SH-445001-{patient.id:04d}"

    meds_data = [m.model_dump() for m in payload.medicines]

    follow_up = None
    if payload.follow_up_date:
        try:
            follow_up = datetime.strptime(payload.follow_up_date, "%Y-%m-%d").date()
        except ValueError:
            pass

    now = get_hospital_now().replace(microsecond=0)
    rx_num = generate_prescription_number(db)
    v_token = secrets.token_hex(16)

    doc_reg = doctor.registration_number or "MMC 74218"
    sig_hash = compute_prescription_signature_hash(
        rx_number=rx_num,
        doctor_name=doctor.name,
        doc_reg=doc_reg,
        patient_id=patient.id,
        signed_at=now,
        verification_token=v_token,
        doctor_id=doctor.id,
        diagnosis=payload.diagnosis,
        medicines=meds_data,
        clinical_notes=payload.clinical_notes,
        tests_recommended=payload.tests_recommended,
        follow_up_date=follow_up,
    )

    rx = Prescription(
        prescription_number=rx_num,
        verification_token=v_token,
        token_id=payload.token_id,
        appointment_id=payload.appointment_id,
        doctor_id=doctor.id,
        patient_id=patient.id,
        diagnosis=payload.diagnosis,
        medicines=json.dumps(meds_data),
        clinical_notes=payload.clinical_notes,
        tests_recommended=payload.tests_recommended,
        follow_up_date=follow_up,
        is_signed=True,
        signed_at=now,
        signature_hash=sig_hash,
        status="active",
        created_at=now,
    )
    db.add(rx)
    db.commit()
    db.refresh(rx)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="create_prescription",
        resource_type="prescription",
        resource_id=str(rx.id),
        outcome="success",
        ip_address=client_ip,
    )

    return format_prescription_response(rx)


@router.get("/patient/my", response_model=List[PrescriptionResponse])
def get_my_prescriptions(
    request: Request,
    phone: Optional[str] = Query(None, description="Optional phone filter (admin/authorized doctor lookup or own check)"),
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """
    Retrieve authenticated patient's own prescriptions, or authorized clinician/admin patient lookup.
    Unauthenticated and global cross-patient dumps are strictly rejected.
    """
    client_ip = get_client_ip(request)

    if actor["type"] == "patient":
        patient: Patient = actor["patient"]
        if phone and phone.strip():
            try:
                clean_phone = normalize_patient_phone_or_key(phone)
            except OTPError:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
            if clean_phone != patient.phone:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access forbidden: cannot view another patient's prescriptions.",
                )
        prescriptions = (
            db.query(Prescription)
            .filter(Prescription.patient_id == patient.id)
            .order_by(Prescription.created_at.desc())
            .all()
        )
        _audit_actor(db, actor, "list_patient_prescriptions", "prescription", str(patient.id), client_ip)
        return [format_prescription_response(rx) for rx in prescriptions]

    user: User = actor["user"]
    role = actor["role"]
    if role == "receptionist":
        _audit_actor(db, actor, "list_patient_prescriptions", "prescription", "denied", client_ip, outcome="denied")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: receptionists cannot access clinical prescriptions.",
        )

    if not phone or not phone.strip():
        if role == "doctor" and user.doctor_id:
            prescriptions = (
                db.query(Prescription)
                .filter(Prescription.doctor_id == user.doctor_id)
                .order_by(Prescription.created_at.desc())
                .limit(50)
                .all()
            )
            _audit_actor(db, actor, "list_doctor_prescriptions", "prescription", f"doctor:{user.doctor_id}", client_ip)
            return [format_prescription_response(rx) for rx in prescriptions]
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit patient phone filter is required for administrative prescription lookup.",
        )

    try:
        clean_phone = normalize_patient_phone_or_key(phone)
    except OTPError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)

    target_patient = db.query(Patient).filter(Patient.phone == clean_phone).first()
    if not target_patient:
        return []

    if role == "doctor" and not _doctor_is_authorized_for_patient(db, user.doctor_id, target_patient.id):
        _audit_actor(db, actor, "list_patient_prescriptions", "prescription", str(target_patient.id), client_ip, outcome="denied")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: doctor has no clinical care relationship with this patient.",
        )

    prescriptions = (
        db.query(Prescription)
        .filter(Prescription.patient_id == target_patient.id)
        .order_by(Prescription.created_at.desc())
        .all()
    )
    _audit_actor(db, actor, "list_patient_prescriptions", "prescription", str(target_patient.id), client_ip)
    return [format_prescription_response(rx) for rx in prescriptions]


@router.get("/token/{token_id}", response_model=Optional[PrescriptionResponse])
def get_prescription_for_token(
    token_id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Fetch digital prescription associated with a consultation token (authorized actor only)."""
    client_ip = get_client_ip(request)
    rx = (
        db.query(Prescription)
        .filter(Prescription.token_id == token_id)
        .order_by(Prescription.created_at.desc())
        .first()
    )
    if not rx:
        token = db.query(Token).filter(Token.id == token_id).first()
        if actor["type"] == "patient":
            if token and token.patient_id != actor["patient"].id:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
        elif actor["type"] == "staff":
            if actor["role"] not in ["admin", "doctor"]:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
            if (
                actor["role"] == "doctor"
                and token
                and not _doctor_is_authorized_for_patient(db, actor["user"].doctor_id, token.patient_id)
            ):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
        return None

    _authorize_prescription_read(db, actor, rx)
    _audit_actor(db, actor, "read_token_prescription", "prescription", str(rx.id), client_ip)
    return format_prescription_response(rx)


@router.get("/verify/{verification_token}", response_model=PrescriptionVerificationResponse, dependencies=[Depends(rate_limit(scope="verify_rx", max_requests=40, window_seconds=60))])
def verify_prescription_qr(
    verification_token: str,
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Public QR Verification Endpoint:
    Validates cryptographic authenticity of an issued prescription without exposing patient PII or medicines.
    """
    clean_token = (verification_token or "").strip()
    if not clean_token or len(clean_token) > 64 or not re.fullmatch(r"[A-Za-z0-9_-]{8,64}", clean_token):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Prescription not found or verification token is invalid.",
        )

    rx = db.query(Prescription).filter(Prescription.verification_token == clean_token).first()
    if not rx:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Prescription not found or verification token is invalid.",
        )

    # Strictly require signed active status and constant-time HMAC-SHA256 match over all clinical fields
    integrity_ok = False
    if (
        rx.signature_hash
        and rx.status == "active"
        and rx.is_signed is True
        and rx.doctor
        and rx.prescription_number
        and rx.verification_token
        and rx.signed_at
    ):
        doc_reg = rx.doctor.registration_number or "MMC 74218"
        expected_sig = compute_prescription_signature_hash(
            rx_number=rx.prescription_number,
            doctor_name=rx.doctor.name,
            doc_reg=doc_reg,
            patient_id=rx.patient_id,
            signed_at=rx.signed_at,
            verification_token=rx.verification_token,
            doctor_id=rx.doctor_id,
            diagnosis=rx.diagnosis,
            medicines=rx.medicines,
            clinical_notes=rx.clinical_notes,
            tests_recommended=rx.tests_recommended,
            follow_up_date=rx.follow_up_date,
        )
        integrity_ok = hmac.compare_digest(str(rx.signature_hash).strip(), expected_sig)

    client_ip = get_client_ip(request)
    user_agent = request.headers.get("user-agent", "unknown")[:200]
    log_entry = PrescriptionVerificationLog(
        prescription_id=rx.id,
        verification_token=clean_token,
        ip_address=client_ip,
        user_agent=user_agent,
        status="valid" if integrity_ok else "invalid_or_revoked",
        verified_at=get_hospital_now(),
    )
    db.add(log_entry)
    db.commit()

    displayed_sig = "UNVERIFIED"
    if integrity_ok and rx.signature_hash:
        displayed_sig = (
            rx.signature_hash
            if rx.signature_hash.startswith("HMAC-SHA256:")
            else f"HMAC-SHA256:{rx.signature_hash}"
        )

    return {
        "valid": integrity_ok,
        "status": "verified" if integrity_ok else ("revoked" if rx.status != "active" else "tampered"),
        "prescription_number": rx.prescription_number or f"RX-2026-{rx.id:04d}",
        "hospital_name": "Sanjeevan Multispecialty Hospital & Research Institute",
        "hospital_address": "Mahadev Mandir Road, Ratanlal Plots, Yavatmal, Maharashtra 445001",
        "doctor_name": rx.doctor.name if rx.doctor else "Hospital Consultant",
        "doctor_qualification": rx.doctor.qualification if rx.doctor else "MBBS, MD",
        "doctor_registration": rx.doctor.registration_number if rx.doctor else "MMC 74218",
        "department_name": rx.doctor.department.name if rx.doctor and rx.doctor.department else "Outpatient Care",
        "issued_date": rx.created_at.strftime("%d-%b-%Y") if rx.created_at else "",
        "is_signed": bool(rx.is_signed),
        "signed_at": rx.signed_at.isoformat() if rx.signed_at else (rx.created_at.isoformat() if rx.created_at else None),
        "signature_hash": displayed_sig,
        "integrity_status": "Clinically verified & cryptographically authentic" if integrity_ok else "Signature mismatch or revoked prescription",
    }


MAX_RX_TEMPLATES_PER_DOCTOR = 30


def _format_rx_template(row: RxTemplate) -> dict:
    try:
        meds = json.loads(row.medicines_json) if row.medicines_json else []
    except Exception:
        meds = []
    if not isinstance(meds, list):
        meds = []
    return {
        "id": row.id,
        "doctor_id": row.doctor_id,
        "name": row.name,
        "diagnosis": row.diagnosis,
        "medicines": meds,
        "tests_recommended": row.tests_recommended,
        "clinical_notes": row.clinical_notes,
        "follow_up_days": row.follow_up_days,
        "is_active": bool(row.is_active),
        "created_at": row.created_at.isoformat() if row.created_at else "",
    }


@router.get("/templates", response_model=List[RxTemplateResponse])
def list_rx_templates(
    doctor_id: Optional[int] = Query(None, ge=1),
    current_user: User = Depends(require_clinical_staff),
    db: Session = Depends(get_db),
):
    """List reusable prescription templates scoped strictly to the doctor (admin may inspect any)."""
    if current_user.role == "doctor":
        if not current_user.doctor_id:
            return []
        if doctor_id is not None and doctor_id != current_user.doctor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctors may only view their own prescription templates.",
            )
        target_doctor_id = current_user.doctor_id
    else:
        target_doctor_id = doctor_id

    q = db.query(RxTemplate).filter(RxTemplate.is_active.is_(True))
    if target_doctor_id is not None:
        q = q.filter(RxTemplate.doctor_id == target_doctor_id)
    rows = q.order_by(RxTemplate.created_at.desc()).limit(MAX_RX_TEMPLATES_PER_DOCTOR * 2).all()
    return [_format_rx_template(r) for r in rows]


@router.post("/templates", response_model=RxTemplateResponse, status_code=status.HTTP_201_CREATED)
def create_rx_template(
    payload: RxTemplateCreate,
    request: Request,
    current_user: User = Depends(require_clinical_staff),
    db: Session = Depends(get_db),
):
    """Save a doctor-owned reusable Rx protocol template (always editable before signing)."""
    if current_user.role == "doctor":
        if not current_user.doctor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctor account is not linked to a clinician profile.",
            )
        if payload.doctor_id is not None and payload.doctor_id != current_user.doctor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Doctors may only create templates for their own profile.",
            )
        target_doctor_id = current_user.doctor_id
    else:
        target_doctor_id = payload.doctor_id
        if not target_doctor_id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="doctor_id is required when creating a template as admin.",
            )

    doc = db.query(Doctor).filter(Doctor.id == target_doctor_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Doctor not found.")

    active_count = (
        db.query(RxTemplate)
        .filter(RxTemplate.doctor_id == target_doctor_id, RxTemplate.is_active.is_(True))
        .count()
    )
    if active_count >= MAX_RX_TEMPLATES_PER_DOCTOR:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximum {MAX_RX_TEMPLATES_PER_DOCTOR} active Rx templates allowed per doctor.",
        )

    meds_serialized = [m.model_dump() for m in payload.medicines]
    row = RxTemplate(
        doctor_id=target_doctor_id,
        name=payload.name.strip(),
        diagnosis=payload.diagnosis.strip(),
        medicines_json=json.dumps(meds_serialized),
        tests_recommended=payload.tests_recommended.strip() if payload.tests_recommended else None,
        clinical_notes=payload.clinical_notes.strip() if payload.clinical_notes else None,
        follow_up_days=payload.follow_up_days,
        is_active=True,
        created_at=get_hospital_now(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="create_rx_template",
        resource_type="rx_template",
        resource_id=str(row.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_rx_template(row)


@router.delete("/templates/{template_id}")
def delete_rx_template(
    template_id: int,
    request: Request,
    current_user: User = Depends(require_clinical_staff),
    db: Session = Depends(get_db),
):
    """Delete a saved Rx template strictly owned by the doctor (or admin)."""
    row = db.query(RxTemplate).filter(RxTemplate.id == template_id, RxTemplate.is_active.is_(True)).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rx template not found.")

    if current_user.role == "doctor" and row.doctor_id != current_user.doctor_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Doctors may only delete their own prescription templates.",
        )

    row.is_active = False
    db.commit()

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="delete_rx_template",
        resource_type="rx_template",
        resource_id=str(template_id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"status": "deleted", "id": template_id}


@router.get("/{id}", response_model=PrescriptionResponse)
def get_prescription_by_id(
    id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Retrieve full prescription details by ID strictly for owner patient or authorized doctor/admin."""
    client_ip = get_client_ip(request)
    rx = db.query(Prescription).filter(Prescription.id == id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found")

    try:
        _authorize_prescription_read(db, actor, rx)
    except HTTPException:
        _audit_actor(db, actor, "read_prescription", "prescription", str(id), client_ip, outcome="denied")
        raise

    _audit_actor(db, actor, "read_prescription", "prescription", str(rx.id), client_ip)
    return format_prescription_response(rx)


@router.get("/{id}/pdf", dependencies=[Depends(rate_limit(scope="prescription_pdf", max_requests=30, window_seconds=60))])
def download_prescription_pdf(
    id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """
    Generate and stream signed digital prescription PDF strictly to the owning patient
    or authorized clinician/admin.
    """
    client_ip = get_client_ip(request)
    rx = db.query(Prescription).filter(Prescription.id == id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found")

    try:
        _authorize_prescription_read(db, actor, rx)
    except HTTPException:
        _audit_actor(db, actor, "download_prescription_pdf", "prescription", str(id), client_ip, outcome="denied")
        raise

    rx_dict = format_prescription_response(rx)
    base_url = f"{app_config.FRONTEND_BASE_URL}/#/verify-rx"

    pdf_bytes = generate_prescription_pdf(rx_dict, verification_base_url=base_url)
    rx_num = rx.prescription_number or f"RX-{rx.id:04d}"
    filename = f"HealPath_Prescription_{rx_num}.pdf"

    _audit_actor(db, actor, "download_prescription_pdf", "prescription", str(rx.id), client_ip)

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{filename}"',
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
        },
    )


@router.get("/{id}/fhir", dependencies=[Depends(rate_limit(scope="prescription_fhir", max_requests=30, window_seconds=60))])
def export_prescription_fhir_bundle(
    id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """
    Export an ABDM / NRCeS-aligned HL7 FHIR R4 Bundle (type: document) JSON
    strictly to the owning patient or authorized clinician/admin.
    """
    client_ip = get_client_ip(request)
    rx = db.query(Prescription).filter(Prescription.id == id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found")

    try:
        _authorize_prescription_read(db, actor, rx)
    except HTTPException:
        _audit_actor(db, actor, "export_prescription_fhir", "prescription", str(id), client_ip, outcome="denied")
        raise

    rx_dict = format_prescription_response(rx)
    bundle = build_fhir_prescription_bundle(rx_dict)
    rx_num = rx.prescription_number or f"RX-{rx.id:04d}"
    filename = f"HealPath_FHIR_Prescription_{rx_num}.json"

    _audit_actor(db, actor, "export_prescription_fhir", "prescription", str(rx.id), client_ip)

    return Response(
        content=json.dumps(bundle, ensure_ascii=False, indent=2),
        media_type="application/fhir+json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
        },
    )


def format_prescription_response(rx: Prescription) -> dict:
    try:
        meds_list = json.loads(rx.medicines) if rx.medicines else []
    except Exception:
        meds_list = []

    patient_uhid = rx.patient.uhid if rx.patient and rx.patient.uhid else (f"SH-445001-{rx.patient.id:04d}" if rx.patient else "SH-445001-0000")

    return {
        "id": rx.id,
        "prescription_number": rx.prescription_number or f"RX-2026-{rx.id:04d}",
        "verification_token": rx.verification_token,
        "token_id": rx.token_id,
        "appointment_id": rx.appointment_id,
        "patient": {
            "id": rx.patient.id if rx.patient else 0,
            "name": rx.patient.name if rx.patient else "",
            "phone": rx.patient.phone if rx.patient else "",
            "age": rx.patient.age if rx.patient else 0,
            "gender": rx.patient.gender if rx.patient else "other",
            "uhid": patient_uhid,
            "abha_number": rx.patient.abha_number if rx.patient else None,
            "abha_address": rx.patient.abha_address if rx.patient else None,
            "blood_group": rx.patient.blood_group if rx.patient else None,
            "allergies": rx.patient.allergies if rx.patient else None,
            "medical_history": rx.patient.medical_history if rx.patient else None,
        },
        "doctor_name": rx.doctor.name if rx.doctor else "Doctor",
        "doctor_specialization": rx.doctor.specialization if rx.doctor else "Specialist",
        "doctor_qualification": rx.doctor.qualification if rx.doctor and rx.doctor.qualification else "MBBS, MD",
        "doctor_registration": rx.doctor.registration_number if rx.doctor and rx.doctor.registration_number else "MMC 74218",
        "doctor_room": rx.doctor.room if rx.doctor else "Consultation Room",
        "department_name": rx.doctor.department.name if rx.doctor and rx.doctor.department else "General Medicine",
        "diagnosis": rx.diagnosis,
        "medicines": meds_list,
        "clinical_notes": rx.clinical_notes,
        "tests_recommended": rx.tests_recommended,
        "follow_up_date": rx.follow_up_date.isoformat() if rx.follow_up_date else None,
        "is_signed": rx.is_signed if rx.is_signed is not None else True,
        "signed_at": rx.signed_at.isoformat() if rx.signed_at else None,
        "signature_hash": rx.signature_hash,
        "created_at": rx.created_at.isoformat() if rx.created_at else "",
        "status": rx.status,
    }
