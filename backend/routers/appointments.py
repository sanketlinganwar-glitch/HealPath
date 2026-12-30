import hmac
import os
import secrets
import threading
from datetime import datetime, date, time, timedelta
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.config import get_app_timezone, get_hospital_now, get_hospital_today
from backend.db import get_db
from backend.models import Department, Doctor, Patient, FamilyMember, Appointment, Token, Message, User
from backend.schemas import (
    AppointmentSlot,
    AppointmentBookRequest,
    AppointmentResponse,
    AppointmentRescheduleRequest,
    AppointmentCancelRequest,
    SlotHoldRequest,
    SlotHoldReleaseRequest,
    TokenResponse,
)
from backend.services.queue import (
    allocate_token_with_retry,
    serialize_token,
    trigger_near_turn_notifications,
)
from backend.services.notification import notification_service
from backend.auth import require_staff, get_current_actor, get_current_actor_optional, log_security_audit
from backend.rate_limit import rate_limit, get_client_ip
from backend.services.otp_service import OTPError, mask_phone, normalize_phone

router = APIRouter(prefix="/api/appointments", tags=["appointments"])

_SLOT_HOLD_LOCK = threading.Lock()


def get_slot_hold_ttl_minutes() -> int:
    raw = os.getenv("SLOT_HOLD_TTL_MINUTES", "10")
    try:
        return max(2, min(30, int(raw)))
    except ValueError:
        return 10


def _escape_ilike(val: str) -> str:
    return val.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _parse_slot_naive(slot_str: str) -> datetime:
    """Parse ISO string safely and normalize TZ-aware timestamps to naive local time."""
    cleaned = slot_str.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is not None:
        dt = dt.astimezone(get_app_timezone()).replace(tzinfo=None)
    return dt


def _authorize_appointment_actor(
    db: Session,
    actor: dict,
    appt: Appointment,
    action: str,
    ip_address: str,
) -> None:
    """Enforce patient ownership and staff department/doctor scoping on appointment actions."""
    if actor["type"] == "patient":
        if appt.patient_id != actor["patient"].id:
            log_security_audit(
                db,
                actor_type="patient",
                actor_id=actor["patient"].id,
                action=action,
                resource_type="appointment",
                resource_id=str(appt.id),
                outcome="denied",
                ip_address=ip_address,
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: you can only view or modify your own appointments.",
            )
        return

    user: User = actor["user"]
    role = actor["role"]
    if role in ["admin", "receptionist"]:
        return
    if role == "doctor":
        if user.doctor_id is not None and appt.doctor_id == user.doctor_id:
            return
        log_security_audit(
            db,
            actor_type=role,
            actor_id=user.id,
            action=action,
            resource_type="appointment",
            resource_id=str(appt.id),
            outcome="denied",
            ip_address=ip_address,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: doctor is not assigned to this appointment.",
        )

    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")

@router.get(
    "/slots",
    response_model=List[AppointmentSlot],
    dependencies=[Depends(rate_limit(scope="appointment_slots", max_requests=90, window_seconds=60))],
)
def get_available_slots(
    doctor_id: int = Query(..., description="Doctor ID to check availability for"),
    date_str: str = Query(..., description="Date in YYYY-MM-DD format"),
    db: Session = Depends(get_db)
):
    """
    Computes available 30-minute consultation slots for a doctor on a specific date,
    factoring in doctor duty schedule, break hours, and already booked appointments.
    """
    doctor = db.query(Doctor).filter(Doctor.id == doctor_id).first()
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found")

    try:
        target_date = datetime.strptime(date_str, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid date format. Expected YYYY-MM-DD.")

    if target_date < get_hospital_today():
        return []  # No past date slots

    # Parse doctor shift hours
    shift_start_h, shift_start_m = map(int, doctor.shift_start.split(":"))
    shift_end_h, shift_end_m = map(int, doctor.shift_end.split(":"))
    break_start_h, break_start_m = map(int, doctor.break_start.split(":"))
    break_end_h, break_end_m = map(int, doctor.break_end.split(":"))

    # Fetch existing appointments for this doctor on target_date
    start_of_day = datetime(target_date.year, target_date.month, target_date.day, 0, 0, 0)
    end_of_day = datetime(target_date.year, target_date.month, target_date.day, 23, 59, 59)
    
    now = get_hospital_now()
    existing_appts = db.query(Appointment).filter(
        Appointment.doctor_id == doctor.id,
        Appointment.slot_time >= start_of_day,
        Appointment.slot_time <= end_of_day,
        (
            Appointment.status.in_(["booked", "checked_in"])
            | ((Appointment.status == "held") & (Appointment.hold_expires_at > now))
        ),
    ).all()

    booked_slot_times = {a.slot_time.strftime("%H:%M") for a in existing_appts if a.status in ("booked", "checked_in")}
    held_slot_times = {a.slot_time.strftime("%H:%M") for a in existing_appts if a.status == "held"}

    slots = []
    curr_dt = datetime(target_date.year, target_date.month, target_date.day, shift_start_h, shift_start_m)
    shift_end_dt = datetime(target_date.year, target_date.month, target_date.day, shift_end_h, shift_end_m)
    break_start_dt = datetime(target_date.year, target_date.month, target_date.day, break_start_h, break_start_m)
    break_end_dt = datetime(target_date.year, target_date.month, target_date.day, break_end_h, break_end_m)

    while curr_dt < shift_end_dt:
        time_label = curr_dt.strftime("%H:%M")
        
        # Check if inside break window
        in_break = break_start_dt <= curr_dt < break_end_dt
        # Check if already booked or actively held
        is_booked = time_label in booked_slot_times
        is_held = time_label in held_slot_times
        # Check if past current time if target is today
        is_past = (target_date == get_hospital_today() and curr_dt <= now)

        unavailable_reason = None
        if is_booked:
            unavailable_reason = "booked"
        elif is_held:
            unavailable_reason = "held"
        elif is_past:
            unavailable_reason = "past"

        is_available = not (in_break or is_booked or is_held or is_past)

        if not in_break:
            slots.append({
                "time": time_label,
                "slot_datetime": curr_dt.isoformat(),
                "is_available": is_available,
                "unavailable_reason": unavailable_reason,
                "doctor_id": doctor.id,
                "doctor_name": doctor.name,
            })

        curr_dt += timedelta(minutes=30)

    return slots


@router.post(
    "/slots/hold",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="appointment_slot_hold", max_requests=12, window_seconds=60))],
)
def hold_appointment_slot(
    payload: SlotHoldRequest,
    db: Session = Depends(get_db),
):
    """Temporarily hold a consultation slot with a TTL before booking/checkout (#16)."""
    dept = db.query(Department).filter(Department.id == payload.department_id).first()
    if not dept:
        raise HTTPException(status_code=404, detail="Department does not exist")
    doctor = db.query(Doctor).filter(Doctor.id == payload.doctor_id).first()
    if not doctor or doctor.department_id != dept.id:
        raise HTTPException(status_code=404, detail="Doctor does not exist in selected department")
    try:
        slot_dt = _parse_slot_naive(payload.slot_time)
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid slot_time ISO string")

    now = get_hospital_now()
    if slot_dt < now:
        raise HTTPException(status_code=400, detail="Cannot hold a consultation slot in the past")

    ttl_min = get_slot_hold_ttl_minutes()
    with _SLOT_HOLD_LOCK:
        # Release any expired hold on this exact slot opportunistically
        expired = db.query(Appointment).filter(
            Appointment.doctor_id == doctor.id,
            Appointment.slot_time == slot_dt,
            Appointment.status == "held",
            Appointment.hold_expires_at <= now,
        ).all()
        for ex in expired:
            ex.status = "released"
            ex.hold_expires_at = None
            ex.hold_token = None

        conflict = db.query(Appointment).filter(
            Appointment.doctor_id == doctor.id,
            Appointment.slot_time == slot_dt,
            (
                Appointment.status.in_(["booked", "checked_in"])
                | ((Appointment.status == "held") & (Appointment.hold_expires_at > now))
            ),
        ).first()
        if conflict:
            raise HTTPException(
                status_code=409,
                detail=f"This time slot ({slot_dt.strftime('%d %b %I:%M %p')}) is already booked or temporarily held.",
            )

        hold_token = secrets.token_hex(24)
        expires_at = now + timedelta(minutes=ttl_min)
        appt_code = f"APT-{dept.code}-{secrets.token_hex(6).upper()}"
        hold = Appointment(
            patient_id=None,
            department_id=dept.id,
            doctor_id=doctor.id,
            slot_time=slot_dt,
            status="held",
            appointment_code=appt_code,
            source="online",
            payment_status="free",
            hold_token=hold_token,
            hold_expires_at=expires_at,
            created_at=now,
        )
        db.add(hold)
        db.commit()
        db.refresh(hold)

    return {
        "hold_id": hold.id,
        "hold_token": hold_token,
        "appointment_code": hold.appointment_code,
        "doctor_id": doctor.id,
        "department_id": dept.id,
        "slot_time": slot_dt.isoformat(),
        "hold_expires_at": expires_at.isoformat(),
        "ttl_seconds": ttl_min * 60,
    }


@router.post(
    "/slots/release-hold",
    dependencies=[Depends(rate_limit(scope="appointment_slot_release", max_requests=40, window_seconds=60))],
)
def release_appointment_slot_hold(
    payload: SlotHoldReleaseRequest,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Release an active TTL slot hold strictly using its matching hold_token or staff role."""
    hold = db.query(Appointment).filter(Appointment.hold_token == payload.hold_token.strip()).first()
    if not hold:
        return {"released": False, "detail": "Hold not found or already released."}
    is_staff = bool(actor and actor["type"] == "staff")
    if not is_staff and not hmac.compare_digest(hold.hold_token or "", payload.hold_token.strip()):
        raise HTTPException(status_code=403, detail="Invalid hold token.")
    if hold.status != "held":
        return {"released": False, "detail": f"Reservation already in status '{hold.status}'."}

    hold.status = "released"
    hold.hold_expires_at = None
    hold.hold_token = None
    hold.cancellation_reason = "Released by caller"
    db.commit()
    return {"released": True, "appointment_code": hold.appointment_code}

@router.post(
    "/book",
    response_model=AppointmentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="appointment_book", max_requests=25, window_seconds=60))],
)
def book_appointment(
    payload: AppointmentBookRequest,
    request: Request,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """
    Atomic patient appointment booking with server-side slot availability validation,
    idempotency protection, conflict checks, and automated notification confirmation.
    """
    is_staff = bool(actor and actor["type"] == "staff")

    # 1. Department and Doctor existence
    dept = db.query(Department).filter(Department.id == payload.department_id).first()
    if not dept:
        raise HTTPException(status_code=404, detail="Department does not exist")

    doctor = db.query(Doctor).filter(Doctor.id == payload.doctor_id).first()
    if not doctor or doctor.department_id != dept.id:
        raise HTTPException(status_code=404, detail="Doctor does not exist in selected department")

    try:
        slot_dt = _parse_slot_naive(payload.slot_time)
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid slot_time ISO string")

    if slot_dt < get_hospital_now():
        raise HTTPException(status_code=400, detail="Cannot book appointment in the past")

    # Scoped idempotency check (must match the same phone; mask PII on unauth replay)
    if payload.idempotency_key:
        existing_key = db.query(Appointment).filter(Appointment.idempotency_key == payload.idempotency_key).first()
        if existing_key:
            if not existing_key.patient or existing_key.patient.phone != payload.phone:
                raise HTTPException(status_code=409, detail="Idempotency key conflict.")
            resp = format_appointment_response(existing_key)
            can_view_existing = bool(
                is_staff or (actor and actor["type"] == "patient" and actor["patient"].id == existing_key.patient_id)
            )
            if not can_view_existing and isinstance(resp.get("patient"), dict):
                resp["patient"] = {
                    "id": 0,
                    "name": "Registered Patient",
                    "phone": mask_phone(existing_key.patient.phone),
                    "age": 0,
                    "gender": "other",
                }
                resp["family_member_id"] = None
                resp["family_member_name"] = None
                resp["family_member_relation"] = None
            return resp

    # 1b. Validate optional Family Member dependent ownership (strict IDOR guard)
    selected_family_member: Optional[FamilyMember] = None
    if payload.family_member_id is not None:
        if not actor or actor["type"] != "patient":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Please sign in to book an appointment for a saved family member.",
            )
        selected_family_member = (
            db.query(FamilyMember)
            .filter(
                FamilyMember.id == payload.family_member_id,
                FamilyMember.owner_patient_id == actor["patient"].id,
                FamilyMember.is_active.is_(True),
            )
            .first()
        )
        if not selected_family_member:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected family profile was not found in your account.",
            )
        if payload.phone != actor["patient"].phone:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Appointments for a saved family profile must use your verified account phone number.",
            )

    # 2. Prevent double booking & honor/validate TTL slot holds (#16)
    now = get_hospital_now()
    matched_hold: Optional[Appointment] = None
    if payload.hold_token:
        cand_hold = db.query(Appointment).filter(Appointment.hold_token == payload.hold_token.strip()).first()
        if (
            cand_hold
            and cand_hold.status == "held"
            and cand_hold.hold_expires_at
            and cand_hold.hold_expires_at > now
            and cand_hold.doctor_id == doctor.id
            and cand_hold.slot_time == slot_dt
        ):
            matched_hold = cand_hold
        else:
            raise HTTPException(
                status_code=409,
                detail="Your slot hold has expired or does not match this slot. Please re-select a slot.",
            )

    conflict_q = db.query(Appointment).filter(
        Appointment.doctor_id == doctor.id,
        Appointment.slot_time == slot_dt,
        (
            Appointment.status.in_(["booked", "checked_in"])
            | ((Appointment.status == "held") & (Appointment.hold_expires_at > now))
        ),
    )
    if matched_hold:
        conflict_q = conflict_q.filter(Appointment.id != matched_hold.id)
    slot_conflict = conflict_q.first()

    if slot_conflict:
        raise HTTPException(
            status_code=409,
            detail=f"This time slot ({slot_dt.strftime('%d %b %I:%M %p')}) is already booked or temporarily held. Please select another slot."
        )

    # 3. Prevent duplicate active booking by same person (Self or same family member) on same doctor & date
    start_of_day = datetime(slot_dt.year, slot_dt.month, slot_dt.day, 0, 0, 0)
    end_of_day = datetime(slot_dt.year, slot_dt.month, slot_dt.day, 23, 59, 59)
    patient_conflict_q = db.query(Appointment).join(Patient).filter(
        Patient.phone == payload.phone,
        Appointment.doctor_id == doctor.id,
        Appointment.slot_time >= start_of_day,
        Appointment.slot_time <= end_of_day,
        Appointment.status.in_(["booked", "checked_in"]),
    )
    if selected_family_member is not None:
        patient_conflict_q = patient_conflict_q.filter(
            Appointment.family_member_id == selected_family_member.id
        )
    else:
        patient_conflict_q = patient_conflict_q.filter(Appointment.family_member_id.is_(None))
    patient_conflict = patient_conflict_q.first()

    if patient_conflict:
        conflict_detail = (
            f"Patient already has an active appointment ({patient_conflict.appointment_code}) with {doctor.name} on this date."
            if is_staff or (actor and actor["type"] == "patient" and actor["patient"].id == patient_conflict.patient_id)
            else "An active appointment already exists for this mobile number and doctor on this date."
        )
        raise HTTPException(status_code=409, detail=conflict_detail)

    # 4. Find or create patient (never overwrite primary demographics unauthenticated or when booking for a dependent)
    patient = db.query(Patient).filter(Patient.phone == payload.phone).first()
    matched_existing_patient = bool(patient)
    can_update_patient = bool(
        is_staff or (actor and actor["type"] == "patient" and patient and actor["patient"].id == patient.id)
    )
    if not patient:
        patient = Patient(
            name=payload.name,
            phone=payload.phone,
            age=payload.age,
            gender=payload.gender,
            created_at=get_hospital_now()
        )
        db.add(patient)
        db.flush()
    elif can_update_patient and selected_family_member is None:
        patient.name = payload.name
        patient.age = payload.age
        patient.gender = payload.gender

    # 5. Upgrade matching active TTL hold or create a fresh booked appointment
    if matched_hold:
        appointment = matched_hold
        appointment.patient_id = patient.id
        appointment.family_member_id = selected_family_member.id if selected_family_member else None
        appointment.status = "booked"
        appointment.notes = payload.notes
        appointment.source = payload.source or "online"
        appointment.payment_status = "free"
        appointment.idempotency_key = payload.idempotency_key
        appointment.hold_expires_at = None
        appointment.hold_token = None
    else:
        appt_code = f"APT-{dept.code}-{secrets.token_hex(6).upper()}"
        appointment = Appointment(
            patient_id=patient.id,
            family_member_id=selected_family_member.id if selected_family_member else None,
            department_id=dept.id,
            doctor_id=doctor.id,
            slot_time=slot_dt,
            status="booked",
            appointment_code=appt_code,
            notes=payload.notes,
            source=payload.source or "online",
            payment_status="free",
            idempotency_key=payload.idempotency_key,
            created_at=get_hospital_now()
        )
        db.add(appointment)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Selected consultation slot was just booked. Please pick another available slot.",
        )
    db.refresh(appointment)

    # 6. Dispatch Notification Confirmation
    try:
        notification_service.notify_appointment_booked(db, appointment, patient, doctor, dept)
    except Exception:
        pass

    resp = format_appointment_response(appointment)
    if matched_existing_patient and not can_update_patient and isinstance(resp.get("patient"), dict):
        resp["patient"] = {
            "id": 0,
            "name": "Registered Patient",
            "phone": mask_phone(patient.phone),
            "age": 0,
            "gender": "other",
        }
    return resp

@router.get("/my", response_model=List[AppointmentResponse])
def get_my_appointments(
    request: Request,
    phone: Optional[str] = Query(None, description="Optional phone check (staff lookup or own check)"),
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """
    Authenticated patient/staff appointment lookup.
    Patients see only their own appointments derived strictly from JWT identity.
    """
    client_ip = get_client_ip(request)
    if actor["type"] == "patient":
        patient: Patient = actor["patient"]
        if phone and phone.strip():
            raw_p = phone.strip()
            if raw_p.isdigit() and raw_p.startswith("00") and len(raw_p) == 12:
                clean_phone = raw_p
            else:
                try:
                    clean_phone = normalize_phone(raw_p)
                except OTPError:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access forbidden")
            if clean_phone != patient.phone:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access forbidden: cannot view another patient's appointments.",
                )
        appts = (
            db.query(Appointment)
            .filter(Appointment.patient_id == patient.id)
            .order_by(Appointment.slot_time.desc())
            .all()
        )
        log_security_audit(
            db,
            actor_type="patient",
            actor_id=patient.id,
            action="list_appointments",
            resource_type="appointment",
            resource_id=str(patient.id),
            outcome="success",
            ip_address=client_ip,
        )
        return [format_appointment_response(a) for a in appts]

    user: User = actor["user"]
    if user.role == "doctor":
        if user.doctor_id is None:
            raise HTTPException(status_code=403, detail="Doctor profile not linked")
        if not phone or not phone.strip():
            appts = (
                db.query(Appointment)
                .filter(
                    Appointment.doctor_id == user.doctor_id,
                    Appointment.patient_id.isnot(None),
                    Appointment.status.notin_(["held", "released"]),
                )
                .order_by(Appointment.slot_time.desc())
                .limit(50)
                .all()
            )
            return [format_appointment_response(a) for a in appts]
    elif not phone or not phone.strip():
        appts = (
            db.query(Appointment)
            .filter(
                Appointment.patient_id.isnot(None),
                Appointment.status.notin_(["held", "released"]),
            )
            .order_by(Appointment.slot_time.desc())
            .limit(50)
            .all()
        )
        return [format_appointment_response(a) for a in appts]

    try:
        clean_phone = normalize_phone(phone)
    except OTPError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)

    q_appts = (
        db.query(Appointment)
        .join(Patient)
        .filter(
            Patient.phone == clean_phone,
            Appointment.status.notin_(["held", "released"]),
        )
    )
    if user.role == "doctor":
        q_appts = q_appts.filter(Appointment.doctor_id == user.doctor_id)
    appts = q_appts.order_by(Appointment.slot_time.desc()).all()
    log_security_audit(
        db,
        actor_type=user.role,
        actor_id=user.id,
        action="staff_lookup_appointments",
        resource_type="appointment",
        outcome="success",
        ip_address=client_ip,
    )
    return [format_appointment_response(a) for a in appts]


@router.get("/search", response_model=List[AppointmentResponse])
def search_appointments(
    request: Request,
    q: str = Query(..., min_length=1, description="Search by appointment code, patient name, or phone"),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Staff-only endpoint to search patient appointments by code, name, or phone."""
    query = _escape_ilike(q.strip())
    clean_phone = "".join(filter(str.isdigit, q.strip()))
    filters = [
        Appointment.appointment_code.ilike(f"%{query}%", escape="\\"),
        Patient.name.ilike(f"%{query}%", escape="\\"),
    ]
    if len(clean_phone) >= 4:
        filters.append(Patient.phone.contains(clean_phone))

    appt_q = (
        db.query(Appointment)
        .join(Patient)
        .filter(
            or_(*filters),
            Appointment.status.notin_(["held", "released"]),
        )
    )
    if current_user.role == "doctor":
        if current_user.doctor_id is None:
            raise HTTPException(status_code=403, detail="Doctor profile not linked")
        appt_q = appt_q.filter(Appointment.doctor_id == current_user.doctor_id)

    appts = appt_q.order_by(Appointment.slot_time.desc()).limit(25).all()
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="search_appointments",
        resource_type="appointment",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return [format_appointment_response(a) for a in appts]


@router.get("/{id}", response_model=AppointmentResponse)
def get_appointment_details(
    id: int,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Fetch single appointment details strictly for owner patient or authorized staff."""
    client_ip = get_client_ip(request)
    appt = db.query(Appointment).filter(Appointment.id == id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")
    _authorize_appointment_actor(db, actor, appt, "read_appointment", client_ip)
    return format_appointment_response(appt)


@router.post(
    "/{id}/reschedule",
    response_model=AppointmentResponse,
    dependencies=[Depends(rate_limit(scope="appointment_reschedule", max_requests=20, window_seconds=60))],
)
def reschedule_appointment(
    id: int,
    payload: AppointmentRescheduleRequest,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Reschedule an existing booked appointment strictly for owner patient or authorized staff."""
    client_ip = get_client_ip(request)
    appt = db.query(Appointment).filter(Appointment.id == id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    _authorize_appointment_actor(db, actor, appt, "reschedule_appointment", client_ip)

    if appt.status != "booked":
        raise HTTPException(status_code=409, detail=f"Cannot reschedule appointment with status '{appt.status}'")

    try:
        new_dt = _parse_slot_naive(payload.new_slot_time)
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid new_slot_time")

    if new_dt < get_hospital_now():
        raise HTTPException(status_code=400, detail="Cannot reschedule to past time")

    conflict = db.query(Appointment).filter(
        Appointment.doctor_id == appt.doctor_id,
        Appointment.slot_time == new_dt,
        Appointment.id != appt.id,
        Appointment.status.in_(["booked", "checked_in"]),
    ).first()

    if conflict:
        raise HTTPException(status_code=409, detail="Selected new slot is already booked")

    old_time = appt.slot_time
    appt.slot_time = new_dt
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Selected new slot is already booked")
    db.refresh(appt)

    actor_id = actor["patient"].id if actor["type"] == "patient" else actor["user"].id
    log_security_audit(
        db,
        actor_type=actor["role"],
        actor_id=actor_id,
        action="reschedule_appointment",
        resource_type="appointment",
        resource_id=str(appt.id),
        outcome="success",
        ip_address=client_ip,
    )

    try:
        if appt.patient:
            notification_service.notify_appointment_rescheduled(db, appt, appt.patient, old_time, new_dt)
    except Exception:
        pass

    return format_appointment_response(appt)


@router.post(
    "/{id}/cancel",
    response_model=AppointmentResponse,
    dependencies=[Depends(rate_limit(scope="appointment_cancel", max_requests=20, window_seconds=60))],
)
def cancel_appointment(
    id: int,
    payload: AppointmentCancelRequest,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Cancel a booked appointment strictly for owner patient or authorized staff."""
    client_ip = get_client_ip(request)
    appt = db.query(Appointment).filter(Appointment.id == id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    _authorize_appointment_actor(db, actor, appt, "cancel_appointment", client_ip)

    if appt.status not in ["booked"]:
        raise HTTPException(status_code=409, detail=f"Cannot cancel appointment with status '{appt.status}'")

    appt.status = "cancelled"
    appt.cancellation_reason = payload.reason
    db.commit()
    db.refresh(appt)

    actor_id = actor["patient"].id if actor["type"] == "patient" else actor["user"].id
    log_security_audit(
        db,
        actor_type=actor["role"],
        actor_id=actor_id,
        action="cancel_appointment",
        resource_type="appointment",
        resource_id=str(appt.id),
        outcome="success",
        ip_address=client_ip,
    )

    try:
        if appt.patient:
            notification_service.notify_appointment_cancelled(db, appt, appt.patient, payload.reason)
    except Exception:
        pass

    return format_appointment_response(appt)

def convert_appointment_to_token(db: Session, appt: Appointment, notify_checkin: bool = False) -> Token:
    """
    Convert a 'booked' appointment into an active waiting Token in the queue.
    Idempotent guard: if an active token already links to this appointment, return it.
    """
    existing_token = db.query(Token).filter(Token.appointment_id == appt.id).order_by(Token.created_at.desc()).first()
    if existing_token:
        if appt.status == "booked":
            appt.status = "checked_in"
            db.commit()
        return existing_token

    today = get_hospital_today()
    now = get_hospital_now()
    token = allocate_token_with_retry(
        db,
        appt.department_id,
        appt.department.code,
        today,
        lambda seq, token_num: Token(
            department_id=appt.department_id,
            doctor_id=appt.doctor_id,
            patient_id=appt.patient_id,
            token_date=today,
            seq=seq,
            token_number=token_num,
            priority="normal",
            status="waiting",
            source="appointment",
            symptoms=appt.notes or "Scheduled Appointment",
            sort_time=now,
            created_at=now,
            appointment_id=appt.id,
            secure_hash=secrets.token_hex(16),
            near_notified=False,
        ),
    )
    token_num = token.token_number

    appt.status = "checked_in"

    db.add(Message(
        token_id=token.id,
        text=f"Appointment {appt.appointment_code} checked in! Token {token_num} issued. Please wait for announcement.",
        kind="system",
        created_at=now
    ))

    trigger_near_turn_notifications(db, appt.department_id)
    db.commit()
    db.refresh(token)

    try:
        if appt.patient:
            if notify_checkin:
                notification_service.notify_checkin_confirmed(db, token, appt.patient)
            else:
                notification_service.notify_token_generated(db, token, appt.patient)
    except Exception:
        pass

    return token


@router.post(
    "/{id}/check-in",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit(scope="appointment_checkin", max_requests=30, window_seconds=60))],
)
def check_in_appointment(
    id: int,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """
    Staff action: Mark scheduled appointment as arrived and convert it into an active waiting Token.
    """
    client_ip = get_client_ip(request)
    appt = db.query(Appointment).filter(Appointment.id == id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    if current_user.role == "doctor" and (not current_user.doctor_id or appt.doctor_id != current_user.doctor_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: doctor cannot check in another doctor's appointment.",
        )

    if appt.status != "booked":
        raise HTTPException(status_code=409, detail=f"Cannot check in appointment with status '{appt.status}'")

    token = convert_appointment_to_token(db, appt, notify_checkin=False)
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="staff_checkin_appointment",
        resource_type="appointment",
        resource_id=str(appt.id),
        outcome="success",
        ip_address=client_ip,
    )
    return serialize_token(token, db)


def format_appointment_response(appt: Appointment) -> dict:
    return {
        "id": appt.id,
        "appointment_code": appt.appointment_code or f"APT-{appt.id}",
        "patient": {
            "id": appt.patient.id if appt.patient else 0,
            "name": appt.patient.name if appt.patient else "",
            "phone": appt.patient.phone if appt.patient else "",
            "age": appt.patient.age if appt.patient else 0,
            "gender": appt.patient.gender if appt.patient else "other",
        },
        "department_id": appt.department_id,
        "department_name": appt.department.name if appt.department else "",
        "doctor_id": appt.doctor_id,
        "doctor_name": appt.doctor.name if appt.doctor else None,
        "room": appt.doctor.room if appt.doctor else None,
        "slot_time": appt.slot_time.isoformat() if appt.slot_time else "",
        "status": appt.status,
        "notes": appt.notes,
        "source": appt.source,
        "payment_status": appt.payment_status or "free",
        "payment_amount": appt.payment_amount,
        "razorpay_order_id": appt.razorpay_order_id,
        "razorpay_payment_id": appt.razorpay_payment_id,
        "created_at": appt.created_at.isoformat() if appt.created_at else "",
        "qr_tracking_url": f"#/patient/track/{appt.id}?type=appointment",
        "family_member_id": appt.family_member_id,
        "family_member_name": appt.family_member.name if appt.family_member else None,
        "family_member_relation": appt.family_member.relation if appt.family_member else None,
    }
