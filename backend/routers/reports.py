import json
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from backend.auth import (
    get_current_actor,
    get_current_patient,
    log_security_audit,
    require_clinical_staff,
    require_doctor,
)
from backend.config import get_hospital_now
from backend.db import get_db
from backend.models import LabReport, Patient, Token, User
from backend.rate_limit import get_client_ip, rate_limit
from backend.routers.prescriptions import _doctor_is_authorized_for_patient
from backend.schemas import LabReportResponse, LabReportReviewRequest
from backend.services.report_analyzer import (
    MAX_REPORT_FILE_BYTES,
    REPORT_ANALYZER_DISCLAIMER,
    analyze_medical_report,
    validate_report_upload,
)

router = APIRouter(prefix="/api/lab-reports", tags=["AI Lab Report Analyzer"])


def _doctor_can_access_patient_reports(db: Session, user: User, patient_id: int) -> bool:
    """Enforce admin-wide or care-relationship-scoped doctor access on clinical lab reports."""
    if user.role == "admin":
        return True
    if user.role != "doctor" or not user.doctor_id:
        return False
    if _doctor_is_authorized_for_patient(db, user.doctor_id, patient_id):
        return True
    reviewed_by_me = (
        db.query(LabReport.id)
        .filter(
            LabReport.patient_id == patient_id,
            LabReport.reviewed_by_doctor_id == user.doctor_id,
        )
        .first()
    )
    return bool(reviewed_by_me)


def serialize_lab_report(report: LabReport) -> dict:
    """Serialize ORM LabReport row into unified LabReportResponse dict."""
    try:
        params = json.loads(report.extracted_parameters) if report.extracted_parameters else []
    except Exception:
        params = []

    return {
        "id": report.id,
        "patient_id": report.patient_id,
        "patient_name": report.patient.name if report.patient else None,
        "token_id": report.token_id,
        "report_title": report.report_title,
        "report_type": report.report_type,
        "file_name": report.file_name,
        "file_mime": report.file_mime,
        "extracted_text": report.extracted_text,
        "parameters": params,
        "abnormal_count": report.abnormal_count,
        "flagged_for_doctor": report.flagged_for_doctor,
        "overall_urgency": report.overall_urgency,
        "summary_en": report.summary_en or "",
        "summary_hi": report.summary_hi or "",
        "summary_mr": report.summary_mr or "",
        "extraction_engine": report.extraction_engine,
        "disclaimer": REPORT_ANALYZER_DISCLAIMER,
        "reviewed_by_doctor_id": report.reviewed_by_doctor_id,
        "reviewed_by_doctor_name": report.reviewed_by_doctor_name,
        "doctor_notes": report.doctor_notes,
        "reviewed_at": report.reviewed_at.isoformat() if report.reviewed_at else None,
        "created_at": report.created_at.strftime("%d %b %Y, %I:%M %p") if report.created_at else "",
    }


@router.post(
    "/analyze",
    response_model=LabReportResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="lab_report_analyze", max_requests=15, window_seconds=60))],
)
async def upload_and_analyze_lab_report(
    request: Request,
    file: Optional[UploadFile] = File(None),
    report_text: Optional[str] = Form(None, max_length=50000),
    report_title: Optional[str] = Form(None, max_length=150),
    language: Optional[str] = Form("en", max_length=10),
    patient_id: Optional[int] = Form(None),
    token_id: Optional[int] = Form(None),
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """
    Upload a blood test / CBC / blood sugar image, PDF, or lab text.
    Extracts biomarkers via OCR + clinical parser, highlights out-of-range values
    for physician review, and returns plain-language explanations in EN / HI / MR.
    """
    _ = language  # All 3 languages (en/hi/mr) are persisted per report for seamless switching

    if actor["type"] == "patient":
        target_patient = actor["patient"]
        if token_id is not None:
            tok = db.query(Token).filter(Token.id == token_id).first()
            if not tok or tok.patient_id != target_patient.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access forbidden: token does not belong to authenticated patient.",
                )
    elif actor["role"] in ("doctor", "admin"):
        target_patient = None
        if patient_id is not None:
            target_patient = db.query(Patient).filter(Patient.id == patient_id).first()
        elif token_id is not None:
            tok = db.query(Token).filter(Token.id == token_id).first()
            target_patient = tok.patient if tok else None
        if not target_patient:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Valid patient_id or token_id is required when uploading on behalf of a patient.",
            )
        if token_id is not None and patient_id is not None:
            tok_chk = db.query(Token).filter(Token.id == token_id).first()
            if not tok_chk or tok_chk.patient_id != target_patient.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="token_id does not belong to specified patient_id.",
                )
        if not _doctor_can_access_patient_reports(db, actor["user"], target_patient.id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: doctor is not assigned to this patient's care.",
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: receptionists cannot upload clinical lab reports.",
        )

    raw_bytes: Optional[bytes] = None
    safe_mime: Optional[str] = None
    safe_name: Optional[str] = None

    if file is not None and file.filename:
        raw_bytes = await file.read(MAX_REPORT_FILE_BYTES + 1)
        try:
            safe_mime, safe_name = validate_report_upload(raw_bytes, file.content_type, file.filename)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    clean_text = (report_text or "").strip()
    if raw_bytes is None and len(clean_text) < 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload a lab report file (JPG/PNG/PDF/TXT) or paste test values.",
        )

    try:
        analysis = await run_in_threadpool(
            analyze_medical_report,
            file_bytes=raw_bytes,
            file_mime=safe_mime,
            report_text=clean_text,
            report_title=report_title,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    report = LabReport(
        patient_id=target_patient.id,
        token_id=token_id,
        report_title=analysis["report_title"],
        report_type=analysis["report_type"],
        file_name=safe_name or "text_input.txt",
        file_mime=safe_mime or "text/plain",
        extracted_text=analysis["extracted_text"],
        extracted_parameters=json.dumps(analysis["parameters"]),
        abnormal_count=analysis["abnormal_count"],
        flagged_for_doctor=analysis["flagged_for_doctor"],
        overall_urgency=analysis["overall_urgency"],
        summary_en=analysis["summary_en"],
        summary_hi=analysis["summary_hi"],
        summary_mr=analysis["summary_mr"],
        extraction_engine=analysis["extraction_engine"],
        created_at=get_hospital_now(),
    )
    db.add(report)
    db.commit()
    db.refresh(report)

    actor_id = actor["patient"].id if actor["type"] == "patient" else actor["user"].id
    log_security_audit(
        db,
        actor_type=actor["role"],
        actor_id=actor_id,
        action="analyze_lab_report",
        resource_type="lab_report",
        resource_id=str(report.id),
        outcome="success",
        detail=f"patient={target_patient.id} abnormal={report.abnormal_count}",
        ip_address=get_client_ip(request),
    )
    return serialize_lab_report(report)


@router.get("/my", response_model=List[LabReportResponse])
def get_my_lab_reports(
    request: Request,
    patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Fetch all analyzed lab reports belonging strictly to the authenticated patient."""
    reports = (
        db.query(LabReport)
        .filter(LabReport.patient_id == patient.id)
        .order_by(LabReport.created_at.desc(), LabReport.id.desc())
        .all()
    )
    log_security_audit(
        db,
        actor_type="patient",
        actor_id=patient.id,
        action="list_my_lab_reports",
        resource_type="lab_report",
        resource_id=str(patient.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return [serialize_lab_report(r) for r in reports]


@router.get("/flagged", response_model=List[LabReportResponse])
def get_flagged_lab_reports_for_staff(
    request: Request,
    unreviewed_only: bool = True,
    current_user: User = Depends(require_clinical_staff),
    db: Session = Depends(get_db),
):
    """Clinical endpoint returning out-of-range lab reports prioritized for physician review (blocks receptionist)."""
    query = db.query(LabReport).filter(LabReport.flagged_for_doctor == True)
    if unreviewed_only:
        query = query.filter(LabReport.reviewed_at.is_(None))
    reports = query.order_by(LabReport.created_at.desc(), LabReport.id.desc()).limit(60).all()
    if current_user.role == "doctor":
        reports = [r for r in reports if _doctor_can_access_patient_reports(db, current_user, r.patient_id)][:30]
    else:
        reports = reports[:30]
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="list_flagged_lab_reports",
        resource_type="lab_report",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return [serialize_lab_report(r) for r in reports]


@router.get("/patient/{patient_id}", response_model=List[LabReportResponse])
def get_patient_lab_reports_for_staff(
    patient_id: int,
    request: Request,
    current_user: User = Depends(require_clinical_staff),
    db: Session = Depends(get_db),
):
    """Doctor / staff endpoint to view a consulting patient's analyzed lab reports."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    if not _doctor_can_access_patient_reports(db, current_user, patient_id):
        log_security_audit(
            db,
            actor_type=current_user.role,
            actor_id=current_user.id,
            action="read_patient_lab_reports",
            resource_type="patient",
            resource_id=str(patient_id),
            outcome="denied",
            ip_address=get_client_ip(request),
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: doctor is not authorized for this patient's lab reports.",
        )

    reports = (
        db.query(LabReport)
        .filter(LabReport.patient_id == patient_id)
        .order_by(LabReport.created_at.desc(), LabReport.id.desc())
        .all()
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="read_patient_lab_reports",
        resource_type="patient",
        resource_id=str(patient_id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return [serialize_lab_report(r) for r in reports]


@router.get("/{report_id}", response_model=LabReportResponse)
def get_lab_report_by_id(
    report_id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Fetch a single lab report with strict ownership and clinical role enforcement."""
    report = db.query(LabReport).filter(LabReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab report not found")

    if actor["type"] == "patient":
        if report.patient_id != actor["patient"].id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
        actor_id = actor["patient"].id
    elif actor["role"] in ("doctor", "admin"):
        if not _doctor_can_access_patient_reports(db, actor["user"], report.patient_id):
            log_security_audit(
                db,
                actor_type=actor["role"],
                actor_id=actor["user"].id,
                action="read_lab_report",
                resource_type="lab_report",
                resource_id=str(report.id),
                outcome="denied",
                ip_address=get_client_ip(request),
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: doctor is not authorized for this patient's lab report.",
            )
        actor_id = actor["user"].id
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden: receptionists cannot read clinical lab reports")

    log_security_audit(
        db,
        actor_type=actor["role"],
        actor_id=actor_id,
        action="read_lab_report",
        resource_type="lab_report",
        resource_id=str(report.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return serialize_lab_report(report)


@router.patch("/{report_id}/review", response_model=LabReportResponse)
def review_lab_report(
    report_id: int,
    payload: LabReportReviewRequest,
    request: Request,
    current_user: User = Depends(require_doctor),
    db: Session = Depends(get_db),
):
    """Licensed Physician records clinical review notes on a flagged patient lab report."""
    report = db.query(LabReport).filter(LabReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab report not found")
    if not _doctor_can_access_patient_reports(db, current_user, report.patient_id):
        log_security_audit(
            db,
            actor_type=current_user.role,
            actor_id=current_user.id,
            action="review_lab_report",
            resource_type="lab_report",
            resource_id=str(report.id),
            outcome="denied",
            ip_address=get_client_ip(request),
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: doctor cannot review lab reports outside their care relationship.",
        )

    report.reviewed_by_doctor_id = current_user.doctor_id
    report.reviewed_by_doctor_name = current_user.name
    report.doctor_notes = payload.doctor_notes.strip()
    report.reviewed_at = get_hospital_now()
    db.commit()
    db.refresh(report)

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="review_lab_report",
        resource_type="lab_report",
        resource_id=str(report.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return serialize_lab_report(report)


@router.delete("/{report_id}")
def delete_lab_report(
    report_id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Allow patients to remove their own report or admins to remove any record."""
    report = db.query(LabReport).filter(LabReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab report not found")

    if actor["type"] == "patient":
        if report.patient_id != actor["patient"].id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
        actor_id = actor["patient"].id
    elif actor["role"] == "admin":
        actor_id = actor["user"].id
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only patient owner or admin may delete reports")

    db.delete(report)
    db.commit()
    log_security_audit(
        db,
        actor_type=actor["role"],
        actor_id=actor_id,
        action="delete_lab_report",
        resource_type="lab_report",
        resource_id=str(report_id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"success": True, "deleted_id": report_id}
