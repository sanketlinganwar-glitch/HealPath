from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from backend.config import get_hospital_now, get_hospital_today
from backend.db import get_db
from backend.models import Patient, FamilyMember, Token, Appointment, Prescription
from backend.schemas import (
    FamilyMemberCreate,
    FamilyMemberResponse,
    FamilyMemberUpdate,
    GoogleAuthRequest,
    LogoutRequest,
    PatientOTPRequest,
    PatientOTPVerifyRequest,
    PatientLoginRequest,
    PatientLoginResponse,
    PatientProfileUpdateRequest,
    PatientResponse,
    PatientWalletResponse,
    TokenResponse,
    AppointmentResponse,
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
