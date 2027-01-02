"""Digital Consent Forms (Admission / OT / Anesthesia / Blood / DPDP) & IPD Discharge Summary APIs."""
from __future__ import annotations

import hashlib
import json
import secrets
from datetime import date
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from backend.auth import get_current_actor, get_current_patient, log_security_audit, require_clinical_staff
from backend.config import get_hospital_now
from backend.db import get_db
from backend.models import DischargeSummary, Doctor, Patient, PatientConsent, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.services.ipd_documents_pdf import generate_consent_pdf, generate_discharge_summary_pdf

router = APIRouter(prefix="/api/ipd-docs", tags=["ipd_docs"])

CONSENT_TEMPLATES: Dict[str, Dict[str, Any]] = {
    "admission": {
        "consent_type": "admission",
        "title": "Hospital IPD Admission Consent",
        "description": "General inpatient admission, nursing care, routine diagnostics, and hospital policies.",
        "items": [
            {"key": "voluntary_admission", "label": "I consent voluntarily to inpatient admission and evaluation by the hospital medical team."},
            {"key": "routine_care", "label": "I authorize routine nursing care, vital monitoring, IV access, and standard diagnostic tests."},
            {"key": "financial_policy", "label": "I understand OPD/IPD billing, deposit, and TPA/MJPJAY cashless documentation requirements."},
            {"key": "emergency_contact", "label": "I confirm that the emergency contact details shared with the hospital are accurate."},
        ],
    },
    "ot_procedure": {
        "consent_type": "ot_procedure",
        "title": "Operation Theatre (OT) / Surgical Procedure Consent",
        "description": "Informed acknowledgement prior to a scheduled or urgent surgical procedure.",
        "items": [
            {"key": "explained_benefits", "label": "The planned procedure, expected benefits, and non-surgical alternatives have been explained to me."},
            {"key": "risks_disclosed", "label": "I understand material risks including bleeding, infection, and potential need for additional intervention."},
            {"key": "nil_by_mouth", "label": "I agree to follow pre-operative fasting (nil-by-mouth) and medication instructions."},
            {"key": "pathology_consent", "label": "I understand removed tissue or specimens may be sent for histopathology when clinically indicated."},
        ],
    },
    "anesthesia": {
        "consent_type": "anesthesia",
        "title": "Anesthesia Informed Consent",
        "description": "General, regional, spinal, or sedation anesthesia disclosure.",
        "items": [
            {"key": "anesthesia_plan", "label": "The proposed anesthesia plan (general, spinal, regional, or sedation) has been explained."},
            {"key": "allergies_disclosed", "label": "I have disclosed known drug allergies, past surgical reactions, and current medications."},
            {"key": "anesthesia_risks", "label": "I understand rare anesthesia risks such as nausea, sore throat, blood pressure changes, or airway complications."},
        ],
    },
    "blood_transfusion": {
        "consent_type": "blood_transfusion",
        "title": "Blood / Component Transfusion Consent",
        "description": "Whole blood, PRBC, platelet, or plasma transfusion consent.",
        "items": [
            {"key": "transfusion_need", "label": "I understand why blood or blood components are clinically recommended."},
            {"key": "screening_info", "label": "I understand screened blood carries a small residual risk of transfusion reaction or infection."},
            {"key": "right_to_ask", "label": "I have had the opportunity to ask questions before consenting to transfusion."},
        ],
    },
    "dpdp_data": {
        "consent_type": "dpdp_data",
        "title": "DPDP Act 2023 Digital Health Record Consent",
        "description": "Explicit consent for storing digital prescriptions, lab reports, and optional ABHA linking.",
        "items": [
            {"key": "record_storage", "label": "I consent to secure digital storage of my OPD/IPD prescriptions and lab reports inside HealPath."},
            {"key": "reminder_alerts", "label": "I understand I can pause SMS/WhatsApp reminders or withdraw non-clinical consent anytime."},
            {"key": "abdm_optional", "label": "I understand linking an ABHA ID and exporting FHIR R4 JSON records is completely optional."},
        ],
    },
}


class ConsentCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    consent_type: Literal["admission", "ot_procedure", "anesthesia", "blood_transfusion", "dpdp_data"]
    procedure_or_ward: Optional[str] = Field(default=None, max_length=160)
    accepted_keys: List[str] = Field(..., min_length=1, max_length=20)
    signer_name: str = Field(..., min_length=2, max_length=100)
    signer_relation: Literal["self", "spouse", "parent", "child", "legal_guardian"] = "self"
    witness_name: Optional[str] = Field(default=None, max_length=100)
    signature_text: str = Field(..., min_length=2, max_length=120)


class DischargeMedicineInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=120)
    dosage: Optional[str] = Field(default=None, max_length=60)
    frequency: Optional[str] = Field(default=None, max_length=60)
    duration: Optional[str] = Field(default=None, max_length=60)
    instructions: Optional[str] = Field(default=None, max_length=160)


class DischargeSummaryCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: int = Field(..., ge=1)
    doctor_id: Optional[int] = Field(default=None, ge=1)
    ward_name: Optional[str] = Field(default=None, max_length=80)
    admission_date: date
    discharge_date: date
    discharge_status: Literal["recovered", "improved", "stable", "referred", "dama"] = "improved"
    admission_diagnosis: str = Field(..., min_length=3, max_length=240)
    final_diagnosis: str = Field(..., min_length=3, max_length=240)
    hospital_course: str = Field(..., min_length=5, max_length=4000)
    procedures_performed: Optional[str] = Field(default=None, max_length=1000)
    discharge_medicines: List[DischargeMedicineInput] = Field(default_factory=list, max_length=40)
    investigations_summary: Optional[str] = Field(default=None, max_length=2000)
    diet_and_activity: Optional[str] = Field(default=None, max_length=1000)
    warning_signs: Optional[str] = Field(default=None, max_length=1000)
    follow_up_date: Optional[date] = None
    follow_up_instructions: Optional[str] = Field(default=None, max_length=1000)


def _sha256_hex(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _serialize_consent(c: PatientConsent) -> dict:
    try:
        items = json.loads(c.acknowledged_items) if c.acknowledged_items else []
    except Exception:
        items = []
    tpl = CONSENT_TEMPLATES.get(c.consent_type, {})
    return {
        "id": c.id,
        "consent_code": c.consent_code,
        "patient_id": c.patient_id,
        "consent_type": c.consent_type,
        "consent_label": tpl.get("title") or c.consent_type.replace("_", " ").title(),
        "procedure_or_ward": c.procedure_or_ward,
        "acknowledged_items": items,
        "signer_name": c.signer_name,
        "signer_relation": c.signer_relation,
        "witness_name": c.witness_name,
        "signature_text": c.signature_text,
        "content_sha256": c.content_sha256,
        "signed_at": c.signed_at.isoformat() if c.signed_at else "",
    }


def _serialize_discharge(d: DischargeSummary) -> dict:
    try:
        meds = json.loads(d.discharge_medicines) if d.discharge_medicines else []
    except Exception:
        meds = []
    return {
        "id": d.id,
        "summary_code": d.summary_code,
        "patient_id": d.patient_id,
        "doctor_id": d.doctor_id,
        "doctor_name": d.doctor.name if d.doctor else None,
        "doctor_registration": d.doctor.registration_number if d.doctor else None,
        "ward_name": d.ward_name,
        "admission_date": d.admission_date.isoformat() if d.admission_date else "",
        "discharge_date": d.discharge_date.isoformat() if d.discharge_date else "",
        "discharge_status": d.discharge_status,
        "admission_diagnosis": d.admission_diagnosis,
        "final_diagnosis": d.final_diagnosis,
        "hospital_course": d.hospital_course,
        "procedures_performed": d.procedures_performed,
        "discharge_medicines": meds,
        "investigations_summary": d.investigations_summary,
        "diet_and_activity": d.diet_and_activity,
        "warning_signs": d.warning_signs,
        "follow_up_date": d.follow_up_date.isoformat() if d.follow_up_date else None,
        "follow_up_instructions": d.follow_up_instructions,
        "signature_hash": d.signature_hash,
        "created_at": d.created_at.isoformat() if d.created_at else "",
    }


def _authorize_patient_doc_read(actor: dict, patient_id: int) -> None:
    if actor["type"] == "patient":
        patient_obj = actor.get("patient")
        if not patient_obj or int(patient_obj.id) != int(patient_id):
            raise HTTPException(status_code=403, detail="Access denied to another patient's record.")
        return
    if actor.get("role") in ("admin", "doctor"):
        return
    raise HTTPException(status_code=403, detail="Insufficient permissions.")


def _actor_audit_id(actor: dict) -> int:
    if actor.get("type") == "patient" and actor.get("patient") is not None:
        return int(actor["patient"].id)
    if actor.get("user") is not None:
        return int(actor["user"].id)
    return 0


def _patient_dict(p: Optional[Patient]) -> dict:
    if not p:
        return {"name": "Patient", "uhid": "—", "age": "—", "gender": "—"}
    return {
        "id": p.id,
        "name": p.name,
        "uhid": p.uhid or f"SH-445001-{p.id:04d}",
        "age": p.age,
        "gender": p.gender,
        "blood_group": p.blood_group,
        "abha_number": getattr(p, "abha_number", None),
        "abha_address": getattr(p, "abha_address", None),
    }


@router.get("/consent-templates")
def list_consent_templates():
    """Return curated digital informed consent templates."""
    return list(CONSENT_TEMPLATES.values())


@router.get("/consents/my")
def list_my_consents(
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(PatientConsent)
        .filter(PatientConsent.patient_id == current_patient.id)
        .order_by(PatientConsent.signed_at.desc())
        .all()
    )
    return [_serialize_consent(r) for r in rows]


@router.post(
    "/consents",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="sign_consent", max_requests=20, window_seconds=60))],
)
def sign_consent(
    payload: ConsentCreateRequest,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    tpl = CONSENT_TEMPLATES[payload.consent_type]
    required_keys = [item["key"] for item in tpl["items"]]
    accepted_set = set(payload.accepted_keys)
    missing = [k for k in required_keys if k not in accepted_set]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please review and tick every required consent checklist item before signing.",
        )

    now = get_hospital_now()
    code = f"CNS-{now.year}-{secrets.token_hex(3).upper()}"
    ack_items = [{"key": it["key"], "label": it["label"]} for it in tpl["items"]]
    digest = _sha256_hex(
        {
            "consent_code": code,
            "patient_id": current_patient.id,
            "consent_type": payload.consent_type,
            "items": [it["key"] for it in ack_items],
            "signer_name": payload.signer_name.strip(),
            "signature_text": payload.signature_text.strip(),
            "signed_at": now.isoformat(),
        }
    )

    client_ip = get_client_ip(request)
    row = PatientConsent(
        consent_code=code,
        patient_id=current_patient.id,
        consent_type=payload.consent_type,
        procedure_or_ward=(payload.procedure_or_ward or "").strip() or None,
        acknowledged_items=json.dumps(ack_items, ensure_ascii=False),
        signer_name=payload.signer_name.strip(),
        signer_relation=payload.signer_relation,
        witness_name=(payload.witness_name or "").strip() or None,
        signature_text=payload.signature_text.strip(),
        content_sha256=digest,
        signed_ip=client_ip,
        signed_at=now,
        created_at=now,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="sign_digital_consent",
        resource_type="patient_consent",
        resource_id=str(row.id),
        outcome="success",
        ip_address=client_ip,
    )
    return _serialize_consent(row)


@router.get(
    "/consents/{consent_id}/pdf",
    dependencies=[Depends(rate_limit(scope="consent_pdf", max_requests=30, window_seconds=60))],
)
def download_consent_pdf(
    consent_id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    row = db.query(PatientConsent).filter(PatientConsent.id == consent_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Consent record not found")
    _authorize_patient_doc_read(actor, row.patient_id)

    pdf_bytes = generate_consent_pdf(_serialize_consent(row), _patient_dict(row.patient))
    log_security_audit(
        db,
        actor_type=actor.get("type", "unknown"),
        actor_id=_actor_audit_id(actor),
        action="download_consent_pdf",
        resource_type="patient_consent",
        resource_id=str(row.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="HealPath_Consent_{row.consent_code}.pdf"',
            "Cache-Control": "no-cache, no-store, must-revalidate",
        },
    )


@router.get("/discharge-summaries/my")
def list_my_discharge_summaries(
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(DischargeSummary)
        .filter(DischargeSummary.patient_id == current_patient.id)
        .order_by(DischargeSummary.discharge_date.desc(), DischargeSummary.id.desc())
        .all()
    )
    return [_serialize_discharge(r) for r in rows]


@router.get("/discharge-summaries")
def list_discharge_summaries_staff(
    patient_id: Optional[int] = Query(None, ge=1),
    current_user: User = Depends(require_clinical_staff),
    db: Session = Depends(get_db),
):
    q = db.query(DischargeSummary)
    if patient_id is not None:
        q = q.filter(DischargeSummary.patient_id == patient_id)
    rows = q.order_by(DischargeSummary.discharge_date.desc(), DischargeSummary.id.desc()).limit(100).all()
    return [_serialize_discharge(r) for r in rows]


@router.post("/discharge-summaries", status_code=status.HTTP_201_CREATED)
def create_discharge_summary(
    payload: DischargeSummaryCreateRequest,
    request: Request,
    current_user: User = Depends(require_clinical_staff),
    db: Session = Depends(get_db),
):
    if payload.discharge_date < payload.admission_date:
        raise HTTPException(status_code=422, detail="discharge_date cannot be earlier than admission_date.")

    patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    doctor_id = payload.doctor_id or current_user.doctor_id
    doctor = db.query(Doctor).filter(Doctor.id == doctor_id).first() if doctor_id else None

    now = get_hospital_now()
    code = f"DS-{now.year}-{secrets.token_hex(3).upper()}"
    meds_data = [m.model_dump() for m in payload.discharge_medicines]
    digest = _sha256_hex(
        {
            "summary_code": code,
            "patient_id": patient.id,
            "admission_date": payload.admission_date.isoformat(),
            "discharge_date": payload.discharge_date.isoformat(),
            "final_diagnosis": payload.final_diagnosis.strip(),
            "medicines": meds_data,
        }
    )

    row = DischargeSummary(
        summary_code=code,
        patient_id=patient.id,
        doctor_id=doctor.id if doctor else None,
        ward_name=(payload.ward_name or "").strip() or None,
        admission_date=payload.admission_date,
        discharge_date=payload.discharge_date,
        discharge_status=payload.discharge_status,
        admission_diagnosis=payload.admission_diagnosis.strip(),
        final_diagnosis=payload.final_diagnosis.strip(),
        hospital_course=payload.hospital_course.strip(),
        procedures_performed=(payload.procedures_performed or "").strip() or None,
        discharge_medicines=json.dumps(meds_data, ensure_ascii=False),
        investigations_summary=(payload.investigations_summary or "").strip() or None,
        diet_and_activity=(payload.diet_and_activity or "").strip() or None,
        warning_signs=(payload.warning_signs or "").strip() or None,
        follow_up_date=payload.follow_up_date,
        follow_up_instructions=(payload.follow_up_instructions or "").strip() or None,
        issued_by_user_id=current_user.id,
        signature_hash=digest,
        created_at=now,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    log_security_audit(
        db,
        actor_type="staff",
        actor_id=current_user.id,
        action="create_discharge_summary",
        resource_type="discharge_summary",
        resource_id=str(row.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _serialize_discharge(row)


@router.get(
    "/discharge-summaries/{summary_id}/pdf",
    dependencies=[Depends(rate_limit(scope="discharge_pdf", max_requests=30, window_seconds=60))],
)
def download_discharge_summary_pdf(
    summary_id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    row = db.query(DischargeSummary).filter(DischargeSummary.id == summary_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Discharge summary not found")
    _authorize_patient_doc_read(actor, row.patient_id)

    doc_dict = (
        {"name": row.doctor.name, "registration_number": row.doctor.registration_number}
        if row.doctor
        else None
    )
    pdf_bytes = generate_discharge_summary_pdf(_serialize_discharge(row), _patient_dict(row.patient), doc_dict)
    log_security_audit(
        db,
        actor_type=actor.get("type", "unknown"),
        actor_id=_actor_audit_id(actor),
        action="download_discharge_summary_pdf",
        resource_type="discharge_summary",
        resource_id=str(row.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="HealPath_Discharge_{row.summary_code}.pdf"',
            "Cache-Control": "no-cache, no-store, must-revalidate",
        },
    )
