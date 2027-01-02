from datetime import date, datetime, timedelta
import json
from typing import Optional, List
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from backend.config import get_hospital_now, get_hospital_today
from backend.db import get_db
from backend.models import Patient, FamilyMember, Token, Appointment, Prescription, MedicineReminder
from backend.schemas import (
    FamilyMemberCreate,
    FamilyMemberResponse,
    FamilyMemberUpdate,
    FromPrescriptionRemindersResponse,
    GoogleAuthRequest,
    LogoutRequest,
    MedicineReminderCreate,
    MedicineReminderResponse,
    MedicineReminderTakenRequest,
    MedicineReminderUpdate,
    PatientOTPRequest,
    PatientOTPVerifyRequest,
    PatientLoginRequest,
    PatientLoginResponse,
    PatientProfileUpdateRequest,
    PatientRemindersBundleResponse,
    PatientResponse,
    PatientWalletResponse,
    TokenResponse,
    AppointmentResponse,
)
from backend.services.reminders import (
    is_reminder_due_on_date,
    normalize_custom_times,
    normalize_slots,
    parse_duration_days,
    parse_frequency_to_slots,
    parse_json_dict,
    parse_json_list,
    prune_taken_log,
)
from backend.auth import (
    build_signed_uhid_checkin_path,
    create_access_token,
    get_current_patient,
    get_raw_token_payload,
    log_security_audit,
    revoke_token_jti,
)
from backend.rate_limit import rate_limit, get_client_ip
from backend.services.google_auth import (
    GoogleAuthError,
    get_google_client_id,
    resolve_or_create_google_patient,
    verify_google_id_token,
)
from backend.services.otp_service import (
    OTPError,
    normalize_phone,
    normalize_patient_phone_or_key,
    mask_phone,
    request_patient_otp,
    verify_patient_otp,
)
from backend.services.queue import serialize_token
from backend.routers.appointments import format_appointment_response
from backend.routers.prescriptions import format_prescription_response

router = APIRouter(prefix="/api/patient", tags=["patient"])


def _ensure_uhid(db: Session, patient: Patient) -> None:
    if not patient.uhid:
        patient.uhid = f"SH-445001-{patient.id:04d}"
        db.commit()
        db.refresh(patient)


def _issue_patient_token(db: Session, patient: Patient) -> dict:
    if not getattr(patient, "is_active", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Patient account is deactivated.",
        )
    _ensure_uhid(db, patient)
    access_token = create_access_token(
        data={
            "sub": f"patient:{patient.id}",
            "role": "patient",
            "token_type": "patient",
            "patient_id": patient.id,
            "name": patient.name,
            "phone": patient.phone,
            "sv": int(getattr(patient, "session_version", 1) or 1),
        }
    )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "role": "patient",
        "patient_id": patient.id,
        "name": patient.name,
        "phone": patient.phone,
        "uhid": patient.uhid,
        "uhid_checkin_url": build_signed_uhid_checkin_path(patient.uhid),
    }


def _assert_phone_matches_patient(phone_param: Optional[str], current_patient: Patient) -> None:
    """Reject attempts to pass another patient's phone number in query parameters (IDOR guard)."""
    if phone_param is None or not phone_param.strip():
        return
    try:
        clean_requested = normalize_patient_phone_or_key(phone_param)
    except OTPError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: invalid patient phone scope",
        )
    if clean_requested != current_patient.phone:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: you can only access your own health records",
        )


def _find_or_create_verified_patient(
    db: Session,
    clean_phone: str,
    name: Optional[str] = None,
    email: Optional[str] = None,
) -> Patient:
    patient = db.query(Patient).filter(Patient.phone == clean_phone).first()
    if not patient:
        clean_name = name.strip() if name and name.strip() else f"Patient {clean_phone[-4:]}"
        patient = Patient(
            name=clean_name,
            phone=clean_phone,
            email=email,
            age=35,
            gender="other",
            created_at=get_hospital_now(),
        )
        db.add(patient)
        db.commit()
        db.refresh(patient)
    return patient


@router.post(
    "/auth/otp/request",
    dependencies=[Depends(rate_limit(scope="patient_otp_request_ip", max_requests=15, window_seconds=60))],
)
def request_login_otp(
    payload: PatientOTPRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Step 1 of Patient Portal Auth: issue a hashed, short-lived, single-use OTP."""
    client_ip = get_client_ip(request)
    try:
        result = request_patient_otp(
            db,
            raw_phone=payload.phone,
            raw_email=payload.email,
            request_ip=client_ip,
            purpose="patient_login",
        )
    except OTPError as exc:
        log_security_audit(
            db,
            actor_type="patient",
            actor_id=None,
            action="patient_otp_request",
            resource_type="auth",
            resource_id=mask_phone(payload.phone),
            outcome="denied" if exc.status_code < 500 else "error",
            detail=exc.message,
            ip_address=client_ip,
        )
        headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after else None
        raise HTTPException(status_code=exc.status_code, detail=exc.message, headers=headers)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=None,
        action="patient_otp_request",
        resource_type="auth",
        resource_id=mask_phone(payload.phone),
        outcome="success",
        ip_address=client_ip,
    )
    return result


@router.post(
    "/auth/otp/verify",
    response_model=PatientLoginResponse,
    dependencies=[Depends(rate_limit(scope="patient_otp_verify_ip", max_requests=20, window_seconds=60))],
)
def verify_login_otp(
    payload: PatientOTPVerifyRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Step 2 of Patient Portal Auth: verify OTP before issuing a scoped Patient JWT."""
    client_ip = get_client_ip(request)
    try:
        clean_phone = normalize_phone(payload.phone)
        verified_email = verify_patient_otp(db, raw_phone=clean_phone, otp_code=payload.otp, purpose="patient_login")
    except OTPError as exc:
        log_security_audit(
            db,
            actor_type="patient",
            actor_id=None,
            action="patient_otp_verify",
            resource_type="auth",
            resource_id=mask_phone(payload.phone),
            outcome="denied",
            detail=exc.message,
            ip_address=client_ip,
        )
        raise HTTPException(status_code=exc.status_code, detail=exc.message)

    patient = _find_or_create_verified_patient(db, clean_phone, name=payload.name, email=verified_email)
    token_bundle = _issue_patient_token(db, patient)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=patient.id,
        action="patient_login",
        resource_type="auth",
        resource_id=str(patient.id),
        outcome="success",
        ip_address=client_ip,
    )
    return token_bundle


@router.post(
    "/auth/login",
    response_model=PatientLoginResponse,
    dependencies=[Depends(rate_limit(scope="patient_login_ip", max_requests=20, window_seconds=60))],
)
def patient_login(
    payload: PatientLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Patient Authentication Endpoint:
    Strictly requires a verified 6-digit OTP; static PIN or passwordless phone login is disabled.
    """
    client_ip = get_client_ip(request)
    if not payload.otp:
        log_security_audit(
            db,
            actor_type="patient",
            actor_id=None,
            action="patient_login",
            resource_type="auth",
            resource_id=mask_phone(payload.phone),
            outcome="denied",
            detail="Missing OTP verification code",
            ip_address=client_ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="OTP verification code is required. Request an OTP via /api/patient/auth/otp/request.",
        )

    try:
        clean_phone = normalize_phone(payload.phone)
        verified_email = verify_patient_otp(db, raw_phone=clean_phone, otp_code=payload.otp, purpose="patient_login")
    except OTPError as exc:
        log_security_audit(
            db,
            actor_type="patient",
            actor_id=None,
            action="patient_login",
            resource_type="auth",
            resource_id=mask_phone(payload.phone),
            outcome="denied",
            detail=exc.message,
            ip_address=client_ip,
        )
        raise HTTPException(status_code=exc.status_code, detail=exc.message)

    patient = _find_or_create_verified_patient(db, clean_phone, email=verified_email)
    token_bundle = _issue_patient_token(db, patient)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=patient.id,
        action="patient_login",
        resource_type="auth",
        resource_id=str(patient.id),
        outcome="success",
        ip_address=client_ip,
    )
    return token_bundle


@router.get("/auth/config")
def get_patient_auth_config():
    """Return public patient authentication capabilities (never exposes secrets)."""
    google_client_id = get_google_client_id()
    return {
        "google_auth_enabled": bool(google_client_id),
        "google_client_id": google_client_id or None,
    }


@router.post(
    "/auth/google",
    dependencies=[Depends(rate_limit(scope="patient_google_auth_ip", max_requests=20, window_seconds=60))],
)
def patient_google_login(
    payload: GoogleAuthRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Verify Google Identity Services ID token and sign in or create patient immediately."""
    client_ip = get_client_ip(request)
    try:
        claims = verify_google_id_token(payload.credential)
        patient = resolve_or_create_google_patient(
            db,
            verified_email=claims["email"],
            display_name=claims["name"],
            google_sub=claims["sub"],
            raw_phone=payload.phone,
        )
    except GoogleAuthError as exc:
        log_security_audit(
            db,
            actor_type="patient",
            actor_id=None,
            action="patient_google_login",
            resource_type="auth",
            resource_id=mask_phone(payload.phone) if payload.phone else "google_oauth",
            outcome="denied" if exc.status_code < 500 else "error",
            detail=exc.message,
            ip_address=client_ip,
        )
        raise HTTPException(status_code=exc.status_code, detail=exc.message)

    token_bundle = _issue_patient_token(db, patient)
    log_security_audit(
        db,
        actor_type="patient",
        actor_id=patient.id,
        action="patient_google_login",
        resource_type="auth",
        resource_id=str(patient.id),
        outcome="success",
        ip_address=client_ip,
    )
    return {"status": "authenticated", **token_bundle}


@router.post("/auth/logout")
def patient_logout(
    request: Request,
    payload: LogoutRequest = Body(default=LogoutRequest()),
    current_patient: Patient = Depends(get_current_patient),
    token_payload: dict = Depends(get_raw_token_payload),
    db: Session = Depends(get_db),
):
    """Revoke current patient JWT (and optionally invalidate all active patient sessions)."""
    if payload.all_sessions:
        current_patient.session_version = int(getattr(current_patient, "session_version", 1) or 1) + 1
        db.commit()

    revoke_token_jti(
        db,
        jti=token_payload.get("jti"),
        actor_type="patient",
        actor_id=current_patient.id,
        exp_claim=token_payload.get("exp"),
        reason="patient_logout_all" if payload.all_sessions else "patient_logout",
    )
    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="patient_logout",
        resource_type="auth",
        resource_id=str(current_patient.id),
        outcome="success",
        detail=f"all_sessions={payload.all_sessions}",
        ip_address=get_client_ip(request),
    )
    return {"status": "success", "message": "Patient session revoked cleanly."}


@router.post("/auth/logout-all")
def patient_logout_all(
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    token_payload: dict = Depends(get_raw_token_payload),
    db: Session = Depends(get_db),
):
    """Invalidate every active JWT across all devices for this patient."""
    current_patient.session_version = int(getattr(current_patient, "session_version", 1) or 1) + 1
    db.commit()
    revoke_token_jti(
        db,
        jti=token_payload.get("jti"),
        actor_type="patient",
        actor_id=current_patient.id,
        exp_claim=token_payload.get("exp"),
        reason="patient_logout_all",
    )
    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="patient_logout_all",
        resource_type="auth",
        resource_id=str(current_patient.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {
        "status": "success",
        "message": "All patient sessions invalidated.",
        "session_version": current_patient.session_version,
    }


@router.get("/profile", response_model=PatientResponse)
def get_patient_profile(
    request: Request,
    phone: Optional[str] = Query(None, description="Optional phone check (must match authenticated patient)"),
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Fetch authenticated patient's own profile strictly scoped from verified JWT identity."""
    _assert_phone_matches_patient(phone, current_patient)
    _ensure_uhid(db, current_patient)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="read_profile",
        resource_type="patient",
        resource_id=str(current_patient.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )

    return {
        "id": current_patient.id,
        "name": current_patient.name,
        "phone": current_patient.phone,
        "age": current_patient.age,
        "gender": current_patient.gender,
        "uhid": current_patient.uhid,
        "uhid_checkin_url": build_signed_uhid_checkin_path(current_patient.uhid),
        "abha_number": current_patient.abha_number,
        "abha_address": current_patient.abha_address,
        "blood_group": current_patient.blood_group,
        "allergies": current_patient.allergies,
        "medical_history": current_patient.medical_history,
        "whatsapp_consent": bool(getattr(current_patient, "whatsapp_consent", True)),
    }


@router.put("/profile", response_model=PatientResponse)
def update_patient_profile(
    payload: PatientProfileUpdateRequest,
    request: Request,
    phone: Optional[str] = Query(None, description="Optional phone check (must match authenticated patient)"),
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Update authenticated patient's approved profile fields only."""
    _assert_phone_matches_patient(phone, current_patient)

    if payload.name is not None and payload.name.strip():
        current_patient.name = payload.name.strip()
    if payload.blood_group is not None:
        current_patient.blood_group = payload.blood_group
    if payload.allergies is not None:
        current_patient.allergies = payload.allergies.strip()
    if "abha_number" in payload.model_fields_set:
        current_patient.abha_number = payload.abha_number
    if "abha_address" in payload.model_fields_set:
        current_patient.abha_address = payload.abha_address

    db.commit()
    db.refresh(current_patient)
    _ensure_uhid(db, current_patient)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="update_profile",
        resource_type="patient",
        resource_id=str(current_patient.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )

    return {
        "id": current_patient.id,
        "name": current_patient.name,
        "phone": current_patient.phone,
        "age": current_patient.age,
        "gender": current_patient.gender,
        "uhid": current_patient.uhid,
        "uhid_checkin_url": build_signed_uhid_checkin_path(current_patient.uhid),
        "abha_number": current_patient.abha_number,
        "abha_address": current_patient.abha_address,
        "blood_group": current_patient.blood_group,
        "allergies": current_patient.allergies,
        "medical_history": current_patient.medical_history,
        "whatsapp_consent": bool(getattr(current_patient, "whatsapp_consent", True)),
    }


@router.get("/tokens", response_model=List[TokenResponse])
def get_my_tokens(
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Return OPD queue tokens belonging strictly to the authenticated patient."""
    tokens = (
        db.query(Token)
        .filter(Token.patient_id == current_patient.id)
        .order_by(Token.created_at.desc())
        .all()
    )
    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="list_tokens",
        resource_type="token",
        resource_id=str(current_patient.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return [serialize_token(t, db) for t in tokens]


@router.get("/appointments", response_model=List[AppointmentResponse])
def get_my_patient_appointments(
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Return appointments belonging strictly to the authenticated patient."""
    appointments = (
        db.query(Appointment)
        .filter(Appointment.patient_id == current_patient.id)
        .order_by(Appointment.slot_time.desc())
        .all()
    )
    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="list_appointments",
        resource_type="appointment",
        resource_id=str(current_patient.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return [format_appointment_response(a) for a in appointments]


@router.get("/wallet", response_model=PatientWalletResponse)
def get_patient_digital_wallet(
    request: Request,
    phone: Optional[str] = Query(None, description="Optional phone check (must match authenticated patient)"),
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """
    Unified Patient Digital Health Wallet:
    Strictly scoped to the authenticated patient's JWT identity.
    """
    _assert_phone_matches_patient(phone, current_patient)
    _ensure_uhid(db, current_patient)

    active_token = (
        db.query(Token)
        .filter(
            Token.patient_id == current_patient.id,
            Token.token_date == get_hospital_today(),
            Token.status.in_(["waiting", "in_progress"]),
        )
        .order_by(Token.created_at.desc())
        .first()
    )
    active_token_serialized = serialize_token(active_token, db) if active_token else None

    prescriptions = (
        db.query(Prescription)
        .filter(Prescription.patient_id == current_patient.id)
        .order_by(Prescription.created_at.desc())
        .all()
    )
    rx_responses = [format_prescription_response(rx) for rx in prescriptions]

    appointments = (
        db.query(Appointment)
        .filter(Appointment.patient_id == current_patient.id)
        .order_by(Appointment.slot_time.desc())
        .all()
    )
    appt_responses = [format_appointment_response(a) for a in appointments]

    all_tokens = (
        db.query(Token)
        .filter(Token.patient_id == current_patient.id)
        .order_by(Token.created_at.desc())
        .all()
    )
    tokens_serialized = [serialize_token(t, db) for t in all_tokens]

    medical_timeline = []
    for rx in prescriptions:
        medical_timeline.append(
            {
                "type": "consultation",
                "date": rx.created_at.strftime("%d-%b-%Y"),
                "doctor": rx.doctor.name if rx.doctor else "Hospital Doctor",
                "department": rx.doctor.department.name if rx.doctor and rx.doctor.department else "Outpatient",
                "diagnosis": rx.diagnosis,
                "clinical_notes": rx.clinical_notes,
                "prescription_number": rx.prescription_number or f"RX-{rx.id:04d}",
                "tests_recommended": rx.tests_recommended,
                "follow_up_date": rx.follow_up_date.strftime("%d-%b-%Y") if rx.follow_up_date else None,
                "_sort_ts": rx.created_at.isoformat(),
            }
        )

    for appt in appointments:
        if appt.status == "checked_in":
            medical_timeline.append(
                {
                    "type": "appointment_visit",
                    "date": appt.slot_time.strftime("%d-%b-%Y %H:%M"),
                    "doctor": appt.doctor.name if appt.doctor else "Doctor",
                    "department": appt.department.name if appt.department else "OPD",
                    "status": appt.status,
                    "appointment_code": appt.appointment_code,
                    "_sort_ts": appt.slot_time.isoformat(),
                }
            )

    medical_timeline = sorted(medical_timeline, key=lambda x: x.get("_sort_ts", ""), reverse=True)
    for item in medical_timeline:
        item.pop("_sort_ts", None)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="read_wallet",
        resource_type="wallet",
        resource_id=str(current_patient.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )

    return {
        "patient": {
            "id": current_patient.id,
            "name": current_patient.name,
            "phone": current_patient.phone,
            "age": current_patient.age,
            "gender": current_patient.gender,
            "uhid": current_patient.uhid,
            "uhid_checkin_url": build_signed_uhid_checkin_path(current_patient.uhid),
            "abha_number": current_patient.abha_number,
            "abha_address": current_patient.abha_address,
            "blood_group": current_patient.blood_group,
            "allergies": current_patient.allergies,
            "medical_history": current_patient.medical_history,
            "whatsapp_consent": bool(getattr(current_patient, "whatsapp_consent", True)),
        },
        "active_token": active_token_serialized,
        "total_visits": len(all_tokens),
        "prescriptions": rx_responses,
        "appointments": appt_responses,
        "tokens_history": tokens_serialized,
        "medical_history_summary": medical_timeline,
    }


MAX_FAMILY_MEMBERS_PER_ACCOUNT = 10


def _format_family_member(member: FamilyMember) -> dict:
    return {
        "id": member.id,
        "owner_patient_id": member.owner_patient_id,
        "name": member.name,
        "relation": member.relation,
        "age": member.age,
        "gender": member.gender,
        "uhid": member.uhid,
        "blood_group": member.blood_group,
        "allergies": member.allergies,
        "medical_history": member.medical_history,
        "is_active": bool(member.is_active),
        "created_at": member.created_at.isoformat() if member.created_at else "",
    }


@router.get("/family", response_model=List[FamilyMemberResponse])
def list_family_members(
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """List active dependent family profiles strictly scoped to the logged-in patient."""
    members = (
        db.query(FamilyMember)
        .filter(
            FamilyMember.owner_patient_id == current_patient.id,
            FamilyMember.is_active.is_(True),
        )
        .order_by(FamilyMember.created_at.asc())
        .all()
    )
    return [_format_family_member(m) for m in members]


@router.post("/family", response_model=FamilyMemberResponse, status_code=status.HTTP_201_CREATED)
def create_family_member(
    payload: FamilyMemberCreate,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Add a dependent family profile under the authenticated patient's single login."""
    active_count = (
        db.query(FamilyMember)
        .filter(
            FamilyMember.owner_patient_id == current_patient.id,
            FamilyMember.is_active.is_(True),
        )
        .count()
    )
    if active_count >= MAX_FAMILY_MEMBERS_PER_ACCOUNT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximum {MAX_FAMILY_MEMBERS_PER_ACCOUNT} active family profiles allowed per account.",
        )

    member = FamilyMember(
        owner_patient_id=current_patient.id,
        name=payload.name.strip(),
        relation=payload.relation,
        age=payload.age,
        gender=payload.gender,
        blood_group=payload.blood_group,
        allergies=payload.allergies.strip() if payload.allergies else None,
        medical_history=payload.medical_history.strip() if payload.medical_history else None,
        is_active=True,
        created_at=get_hospital_now(),
    )
    db.add(member)
    db.flush()
    member.uhid = f"SH-445001-F{member.id:04d}"
    db.commit()
    db.refresh(member)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="create_family_member",
        resource_type="family_member",
        resource_id=str(member.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_family_member(member)


@router.put("/family/{member_id}", response_model=FamilyMemberResponse)
def update_family_member(
    member_id: int,
    payload: FamilyMemberUpdate,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Update a dependent family profile owned strictly by the authenticated patient."""
    member = (
        db.query(FamilyMember)
        .filter(
            FamilyMember.id == member_id,
            FamilyMember.owner_patient_id == current_patient.id,
            FamilyMember.is_active.is_(True),
        )
        .first()
    )
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family member not found.")

    if payload.name is not None:
        member.name = payload.name.strip()
    if payload.relation is not None:
        member.relation = payload.relation
    if payload.age is not None:
        member.age = payload.age
    if payload.gender is not None:
        member.gender = payload.gender
    if payload.blood_group is not None:
        member.blood_group = payload.blood_group
    if payload.allergies is not None:
        member.allergies = payload.allergies.strip() or None
    if payload.medical_history is not None:
        member.medical_history = payload.medical_history.strip() or None

    db.commit()
    db.refresh(member)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="update_family_member",
        resource_type="family_member",
        resource_id=str(member.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_family_member(member)


@router.delete("/family/{member_id}")
def delete_family_member(
    member_id: int,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Soft-delete a dependent profile so historical appointments remain intact."""
    member = (
        db.query(FamilyMember)
        .filter(
            FamilyMember.id == member_id,
            FamilyMember.owner_patient_id == current_patient.id,
            FamilyMember.is_active.is_(True),
        )
        .first()
    )
    if not member:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family member not found.")

    member.is_active = False
    db.commit()

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="delete_family_member",
        resource_type="family_member",
        resource_id=str(member.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"status": "deleted", "id": member.id}


# --- Medicine Reminders & Follow-Up Alerts ---

MAX_MEDICINE_REMINDERS_PER_ACCOUNT = 50


def _parse_iso_date_field(raw: Optional[str], field_label: str) -> Optional[date]:
    if raw is None or not str(raw).strip():
        return None
    try:
        return date.fromisoformat(str(raw).strip())
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid {field_label} format. Use YYYY-MM-DD.",
        )


def _format_medicine_reminder(reminder: MedicineReminder, ref_date: date) -> dict:
    slots = normalize_slots(parse_json_list(reminder.times_of_day))
    custom_times = normalize_custom_times(parse_json_dict(reminder.custom_times), slots)
    taken_log = parse_json_dict(reminder.taken_log_json)
    today_key = ref_date.isoformat()
    raw_today = taken_log.get(today_key, [])
    taken_today = [s for s in normalize_slots([str(v) for v in raw_today]) if s in slots] if isinstance(raw_today, list) else []
    is_due = is_reminder_due_on_date(
        is_active=bool(reminder.is_active),
        start_date=reminder.start_date,
        end_date=reminder.end_date,
        target_date=ref_date,
    )
    rx_num = None
    if reminder.prescription is not None:
        rx_num = reminder.prescription.prescription_number or f"RX-{reminder.prescription.id:04d}"
    return {
        "id": reminder.id,
        "patient_id": reminder.patient_id,
        "prescription_id": reminder.prescription_id,
        "prescription_number": rx_num,
        "medicine_name": reminder.medicine_name,
        "dosage": reminder.dosage,
        "frequency_label": reminder.frequency_label,
        "times_of_day": slots,
        "custom_times": custom_times,
        "start_date": reminder.start_date.isoformat(),
        "end_date": reminder.end_date.isoformat() if reminder.end_date else None,
        "instructions": reminder.instructions,
        "channel": reminder.channel,
        "is_active": bool(reminder.is_active),
        "is_due_today": is_due,
        "taken_today_slots": taken_today,
        "last_taken_at": reminder.last_taken_at.isoformat() if reminder.last_taken_at else None,
        "created_at": reminder.created_at.isoformat() if reminder.created_at else "",
    }


def _collect_followup_alerts(db: Session, patient_id: int, ref_date: date) -> List[dict]:
    rx_rows = (
        db.query(Prescription)
        .filter(
            Prescription.patient_id == patient_id,
            Prescription.follow_up_date.isnot(None),
            Prescription.follow_up_date >= ref_date,
        )
        .order_by(Prescription.follow_up_date.asc())
        .all()
    )
    alerts: List[dict] = []
    for rx in rx_rows:
        days_rem = (rx.follow_up_date - ref_date).days
        urgency = "today" if days_rem == 0 else ("soon" if days_rem <= 3 else "upcoming")
        alerts.append(
            {
                "prescription_id": rx.id,
                "prescription_number": rx.prescription_number or f"RX-{rx.id:04d}",
                "doctor_name": rx.doctor.name if rx.doctor else "Hospital Doctor",
                "department_name": (
                    rx.doctor.department.name
                    if rx.doctor and rx.doctor.department
                    else "Outpatient"
                ),
                "diagnosis": rx.diagnosis,
                "follow_up_date": rx.follow_up_date.isoformat(),
                "days_remaining": int(days_rem),
                "urgency": urgency,
            }
        )
    return alerts


@router.get("/reminders", response_model=PatientRemindersBundleResponse)
def list_patient_reminders(
    include_inactive: bool = Query(True),
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """List medicine reminders and upcoming follow-up alerts strictly for the logged-in patient."""
    today = get_hospital_today()
    q = db.query(MedicineReminder).filter(MedicineReminder.patient_id == current_patient.id)
    if not include_inactive:
        q = q.filter(MedicineReminder.is_active.is_(True))
    rows = q.order_by(MedicineReminder.is_active.desc(), MedicineReminder.created_at.desc()).all()

    formatted = [_format_medicine_reminder(r, today) for r in rows]
    follow_ups = _collect_followup_alerts(db, current_patient.id, today)

    total_due_today = sum(len(r["times_of_day"]) for r in formatted if r["is_due_today"])
    taken_today = sum(len(r["taken_today_slots"]) for r in formatted if r["is_due_today"])
    due_soon_followups = sum(1 for f in follow_ups if f["days_remaining"] <= 3)

    return {
        "today_date": today.isoformat(),
        "reminders": formatted,
        "follow_ups": follow_ups,
        "stats": {
            "active_reminders": sum(1 for r in formatted if r["is_active"]),
            "total_reminders": len(formatted),
            "due_today_doses": total_due_today,
            "taken_today_doses": taken_today,
            "pending_today_doses": max(0, total_due_today - taken_today),
            "upcoming_follow_ups": len(follow_ups),
            "due_soon_follow_ups": due_soon_followups,
        },
    }


@router.post("/reminders", response_model=MedicineReminderResponse, status_code=status.HTTP_201_CREATED)
def create_medicine_reminder(
    payload: MedicineReminderCreate,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Create a custom or prescription-linked medicine reminder scoped to the authenticated patient."""
    active_count = (
        db.query(MedicineReminder)
        .filter(
            MedicineReminder.patient_id == current_patient.id,
            MedicineReminder.is_active.is_(True),
        )
        .count()
    )
    if active_count >= MAX_MEDICINE_REMINDERS_PER_ACCOUNT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximum {MAX_MEDICINE_REMINDERS_PER_ACCOUNT} active medicine reminders allowed per account.",
        )

    if payload.prescription_id is not None:
        owned_rx = (
            db.query(Prescription.id)
            .filter(
                Prescription.id == payload.prescription_id,
                Prescription.patient_id == current_patient.id,
            )
            .first()
        )
        if not owned_rx:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prescription not found.")

    today = get_hospital_today()
    start_dt = _parse_iso_date_field(payload.start_date, "start_date") or today
    end_dt = _parse_iso_date_field(payload.end_date, "end_date")
    if end_dt is not None and end_dt < start_dt:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="end_date cannot be earlier than start_date.",
        )

    slots = normalize_slots(payload.times_of_day)
    if not slots:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Select at least one valid dose slot (morning, afternoon, evening, or night).",
        )
    custom_times = normalize_custom_times(payload.custom_times, slots)

    reminder = MedicineReminder(
        patient_id=current_patient.id,
        prescription_id=payload.prescription_id,
        medicine_name=payload.medicine_name.strip(),
        dosage=payload.dosage.strip() if payload.dosage else None,
        frequency_label=payload.frequency_label.strip() if payload.frequency_label else None,
        times_of_day=json.dumps(slots),
        custom_times=json.dumps(custom_times),
        start_date=start_dt,
        end_date=end_dt,
        instructions=payload.instructions.strip() if payload.instructions else None,
        channel=payload.channel,
        is_active=True,
        taken_log_json="{}",
        created_at=get_hospital_now(),
    )
    db.add(reminder)
    db.commit()
    db.refresh(reminder)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="create_medicine_reminder",
        resource_type="medicine_reminder",
        resource_id=str(reminder.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_medicine_reminder(reminder, today)


@router.post("/reminders/from-prescription/{rx_id}", response_model=FromPrescriptionRemindersResponse)
def create_reminders_from_prescription(
    rx_id: int,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Auto-generate medicine reminders from an owned prescription without mutating the prescription."""
    rx = (
        db.query(Prescription)
        .filter(
            Prescription.id == rx_id,
            Prescription.patient_id == current_patient.id,
        )
        .first()
    )
    if not rx:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prescription not found.")

    try:
        meds = json.loads(rx.medicines) if isinstance(rx.medicines, str) else (rx.medicines or [])
    except Exception:
        meds = []
    if not isinstance(meds, list):
        meds = []

    today = get_hospital_today()
    existing_active_names = {
        r.medicine_name.strip().lower()
        for r in db.query(MedicineReminder)
        .filter(
            MedicineReminder.patient_id == current_patient.id,
            MedicineReminder.prescription_id == rx.id,
            MedicineReminder.is_active.is_(True),
        )
        .all()
    }
    active_total = (
        db.query(MedicineReminder)
        .filter(
            MedicineReminder.patient_id == current_patient.id,
            MedicineReminder.is_active.is_(True),
        )
        .count()
    )

    created_rows: List[MedicineReminder] = []
    skipped_duplicates = 0
    skipped_sos = 0
    needs_review_count = 0
    sos_medicines: List[str] = []

    for med in meds:
        if not isinstance(med, dict):
            continue
        med_name = str(med.get("name") or "").strip()
        if len(med_name) < 2:
            continue
        if med_name.lower() in existing_active_names:
            skipped_duplicates += 1
            continue

        freq_text = str(med.get("frequency") or "").strip()
        slots, is_sos, needs_review = parse_frequency_to_slots(freq_text)
        if is_sos or not slots:
            skipped_sos += 1
            sos_medicines.append(med_name)
            continue

        if active_total + len(created_rows) >= MAX_MEDICINE_REMINDERS_PER_ACCOUNT:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Maximum {MAX_MEDICINE_REMINDERS_PER_ACCOUNT} active medicine reminders allowed per account.",
            )

        if needs_review:
            needs_review_count += 1

        duration_days = parse_duration_days(str(med.get("duration") or ""))
        end_dt = (today + timedelta(days=duration_days - 1)) if duration_days else None
        dosage_text = str(med.get("dosage") or "").strip()[:60] or None
        inst_text = str(med.get("instructions") or "").strip()[:240] or None
        if needs_review:
            note = "Verify dose timing against printed prescription."
            inst_text = f"{inst_text} ({note})"[:240] if inst_text else note

        reminder = MedicineReminder(
            patient_id=current_patient.id,
            prescription_id=rx.id,
            medicine_name=med_name[:120],
            dosage=dosage_text,
            frequency_label=freq_text[:60] or None,
            times_of_day=json.dumps(slots),
            custom_times=json.dumps(normalize_custom_times(None, slots)),
            start_date=today,
            end_date=end_dt,
            instructions=inst_text,
            channel="in_app",
            is_active=True,
            taken_log_json="{}",
            created_at=get_hospital_now(),
        )
        db.add(reminder)
        created_rows.append(reminder)
        existing_active_names.add(med_name.lower())

    if created_rows:
        db.commit()
        for row in created_rows:
            db.refresh(row)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="create_reminders_from_prescription",
        resource_type="prescription",
        resource_id=str(rx.id),
        outcome="success",
        detail=f"created={len(created_rows)} dup={skipped_duplicates} sos={skipped_sos}",
        ip_address=get_client_ip(request),
    )
    return {
        "created": len(created_rows),
        "skipped_duplicates": skipped_duplicates,
        "skipped_sos": skipped_sos,
        "needs_review_count": needs_review_count,
        "sos_medicines": sos_medicines,
        "reminders": [_format_medicine_reminder(r, today) for r in created_rows],
    }


@router.put("/reminders/{reminder_id}", response_model=MedicineReminderResponse)
def update_medicine_reminder(
    reminder_id: int,
    payload: MedicineReminderUpdate,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Update a medicine reminder strictly owned by the authenticated patient."""
    reminder = (
        db.query(MedicineReminder)
        .filter(
            MedicineReminder.id == reminder_id,
            MedicineReminder.patient_id == current_patient.id,
        )
        .first()
    )
    if not reminder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine reminder not found.")

    today = get_hospital_today()
    current_slots = normalize_slots(parse_json_list(reminder.times_of_day))
    current_custom = parse_json_dict(reminder.custom_times)

    if payload.medicine_name is not None:
        reminder.medicine_name = payload.medicine_name.strip()
    if payload.dosage is not None:
        reminder.dosage = payload.dosage.strip() or None
    if payload.frequency_label is not None:
        reminder.frequency_label = payload.frequency_label.strip() or None
    if payload.times_of_day is not None:
        next_slots = normalize_slots(payload.times_of_day)
        if not next_slots:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Select at least one valid dose slot.",
            )
        current_slots = next_slots
        reminder.times_of_day = json.dumps(current_slots)
    if payload.custom_times is not None or payload.times_of_day is not None:
        merged_custom = {**current_custom, **(payload.custom_times or {})}
        reminder.custom_times = json.dumps(normalize_custom_times(merged_custom, current_slots))

    next_start = _parse_iso_date_field(payload.start_date, "start_date") if payload.start_date is not None else reminder.start_date
    next_end = reminder.end_date
    if payload.end_date is not None:
        next_end = _parse_iso_date_field(payload.end_date, "end_date")
    if next_end is not None and next_start is not None and next_end < next_start:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="end_date cannot be earlier than start_date.",
        )
    if next_start is not None:
        reminder.start_date = next_start
    reminder.end_date = next_end

    if payload.instructions is not None:
        reminder.instructions = payload.instructions.strip() or None
    if payload.channel is not None:
        reminder.channel = payload.channel
    if payload.is_active is not None:
        reminder.is_active = bool(payload.is_active)

    db.commit()
    db.refresh(reminder)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="update_medicine_reminder",
        resource_type="medicine_reminder",
        resource_id=str(reminder.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return _format_medicine_reminder(reminder, today)


@router.patch("/reminders/{reminder_id}/taken", response_model=MedicineReminderResponse)
def mark_medicine_reminder_taken(
    reminder_id: int,
    payload: MedicineReminderTakenRequest,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Toggle a daily dose slot as taken/pending for an owned medicine reminder."""
    reminder = (
        db.query(MedicineReminder)
        .filter(
            MedicineReminder.id == reminder_id,
            MedicineReminder.patient_id == current_patient.id,
        )
        .first()
    )
    if not reminder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine reminder not found.")

    today = get_hospital_today()
    target_date = _parse_iso_date_field(payload.date, "date") or today
    if target_date > today or target_date < (today - timedelta(days=7)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Dose logs can only be updated for today or the past 7 days.",
        )

    configured_slots = normalize_slots(parse_json_list(reminder.times_of_day))
    if payload.slot not in configured_slots:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Slot '{payload.slot}' is not scheduled on this reminder.",
        )

    taken_log = prune_taken_log(parse_json_dict(reminder.taken_log_json), today)
    date_key = target_date.isoformat()
    day_slots = set(taken_log.get(date_key, []))
    if payload.taken:
        day_slots.add(payload.slot)
        reminder.last_taken_at = get_hospital_now()
    else:
        day_slots.discard(payload.slot)

    if day_slots:
        taken_log[date_key] = normalize_slots(list(day_slots))
    else:
        taken_log.pop(date_key, None)

    reminder.taken_log_json = json.dumps(taken_log)
    db.commit()
    db.refresh(reminder)

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="mark_medicine_reminder_taken",
        resource_type="medicine_reminder",
        resource_id=str(reminder.id),
        outcome="success",
        detail=f"date={date_key} slot={payload.slot} taken={payload.taken}",
        ip_address=get_client_ip(request),
    )
    return _format_medicine_reminder(reminder, today)


@router.delete("/reminders/{reminder_id}")
def delete_medicine_reminder(
    reminder_id: int,
    request: Request,
    current_patient: Patient = Depends(get_current_patient),
    db: Session = Depends(get_db),
):
    """Delete an owned medicine reminder (never touches the source prescription)."""
    reminder = (
        db.query(MedicineReminder)
        .filter(
            MedicineReminder.id == reminder_id,
            MedicineReminder.patient_id == current_patient.id,
        )
        .first()
    )
    if not reminder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Medicine reminder not found.")

    db.delete(reminder)
    db.commit()

    log_security_audit(
        db,
        actor_type="patient",
        actor_id=current_patient.id,
        action="delete_medicine_reminder",
        resource_type="medicine_reminder",
        resource_id=str(reminder_id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"status": "deleted", "id": reminder_id}
