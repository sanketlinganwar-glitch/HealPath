"""Online appointment booking payment gateway endpoints (#28 Razorpay — fail-closed)."""

from __future__ import annotations

import hmac
import json
import os
import secrets
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.auth import get_current_actor_optional, log_security_audit
from backend.config import get_hospital_now
from backend.db import get_db
from backend.models import Appointment, BillingInvoice, Department, Doctor, Patient
from backend.rate_limit import get_client_ip, rate_limit
from backend.routers.appointments import (
    _parse_slot_naive,
    format_appointment_response,
    get_slot_hold_ttl_minutes,
)
from backend.schemas import PaymentCreateOrderRequest, PaymentVerifyRequest
from backend.services.finance_service import generate_invoice_number
from backend.services.notification import notification_service
from backend.services.otp_service import mask_phone
from backend.services.payment_service import (
    create_razorpay_order,
    get_payment_config,
    verify_razorpay_payment_signature,
    verify_razorpay_webhook_signature,
)

router = APIRouter(prefix="/api/payments", tags=["payments"])


def _record_paid_invoice(db: Session, appt: Appointment, payment_id: str) -> None:
    """Idempotently record a paid BillingInvoice synced to the Hospital P&L desk."""
    if not appt.patient_id or not appt.payment_amount:
        return
    existing = (
        db.query(BillingInvoice)
        .filter(
            BillingInvoice.patient_id == appt.patient_id,
            BillingInvoice.notes.contains(appt.appointment_code),
        )
        .first()
    )
    if existing:
        return
    amount = round(float(appt.payment_amount), 2)
    doc_name = appt.doctor.name if appt.doctor else "Consultant"
    inv = BillingInvoice(
        invoice_number=generate_invoice_number(),
        patient_id=appt.patient_id,
        department_id=appt.department_id,
        category="opd_consultation",
        items_json=json.dumps([{"description": f"OPD Consultation ({doc_name})", "qty": 1, "unit_price": amount}]),
        subtotal=amount,
        discount_amount=0.0,
        tax_amount=0.0,
        total_amount=amount,
        paid_amount=amount,
        payment_method="online_razorpay",
        payment_status="paid",
        notes=f"Appointment {appt.appointment_code} | Razorpay {payment_id}",
        collected_by_username="razorpay_gateway",
        paid_at=appt.paid_at or get_hospital_now(),
        created_at=get_hospital_now(),
    )
    db.add(inv)


@router.get("/config")
def payment_config():
    """Return non-secret payment gateway readiness status for checkout UI."""
    return get_payment_config()


@router.post(
    "/create-order",
    dependencies=[Depends(rate_limit(scope="payment_create_order", max_requests=20, window_seconds=60))],
)
def create_payment_order(
    payload: PaymentCreateOrderRequest,
    request: Request,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Create a real Razorpay order using server-side doctor fee tied to a TTL-held slot."""
    cfg = get_payment_config()
    if not cfg["enabled"]:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Online payment gateway is not configured on this server. Please choose Pay at Hospital Reception Desk.",
        )

    dept = db.query(Department).filter(Department.id == payload.department_id).first()
    if not dept:
        raise HTTPException(status_code=404, detail="Department does not exist")
    doctor = db.query(Doctor).filter(Doctor.id == payload.doctor_id).first()
    if not doctor or doctor.department_id != dept.id:
        raise HTTPException(status_code=404, detail="Doctor does not exist in selected department")

    fee = float(getattr(doctor, "consultation_fee", None) or 0.0)
    if fee <= 0:
        raise HTTPException(
            status_code=400,
            detail="Online payment is unavailable for this doctor (no consultation fee configured). Choose Pay at Reception.",
        )

    try:
        slot_dt = _parse_slot_naive(payload.slot_time)
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid slot_time ISO string")

    now = get_hospital_now()
    if slot_dt < now:
        raise HTTPException(status_code=400, detail="Cannot book appointment in the past")

    is_staff = bool(actor and actor["type"] == "staff")
    patient = db.query(Patient).filter(Patient.phone == payload.phone).first()
    can_update_patient = bool(
        is_staff or (actor and actor["type"] == "patient" and patient and actor["patient"].id == patient.id)
    )
    if not patient:
        patient = Patient(
            name=payload.name,
            phone=payload.phone,
            age=payload.age,
            gender=payload.gender,
            created_at=now,
        )
        db.add(patient)
        db.flush()
    elif can_update_patient:
        patient.name = payload.name
        patient.age = payload.age
        patient.gender = payload.gender

    hold_appt: Optional[Appointment] = None
    if payload.hold_token:
        cand = db.query(Appointment).filter(Appointment.hold_token == payload.hold_token.strip()).first()
        if (
            cand
            and cand.status == "held"
            and cand.hold_expires_at
            and cand.hold_expires_at > now
            and cand.doctor_id == doctor.id
            and cand.slot_time == slot_dt
        ):
            hold_appt = cand
        else:
            raise HTTPException(status_code=409, detail="Slot hold expired or does not match the selected slot.")
    else:
        conflict = db.query(Appointment).filter(
            Appointment.doctor_id == doctor.id,
            Appointment.slot_time == slot_dt,
            ((Appointment.status.in_(["booked", "checked_in"])) | ((Appointment.status == "held") & (Appointment.hold_expires_at > now))),
        ).first()
        if conflict:
            raise HTTPException(status_code=409, detail="This consultation slot is already booked or held.")
        hold_appt = Appointment(
            patient_id=patient.id,
            department_id=dept.id,
            doctor_id=doctor.id,
            slot_time=slot_dt,
            status="held",
            appointment_code=f"APT-{dept.code}-{secrets.token_hex(6).upper()}",
            notes=payload.notes,
            source="online",
            payment_status="pending",
            hold_token=secrets.token_hex(24),
            hold_expires_at=now + timedelta(minutes=get_slot_hold_ttl_minutes()),
            created_at=now,
        )
        db.add(hold_appt)
        db.flush()

    hold_appt.patient_id = patient.id
    hold_appt.notes = payload.notes
    hold_appt.payment_status = "pending"
    hold_appt.payment_amount = round(fee, 2)

    try:
        order = create_razorpay_order(
            amount_rupees=fee,
            receipt=hold_appt.appointment_code,
            notes={"appointment_code": hold_appt.appointment_code, "department_id": str(dept.id)},
        )
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to initialize online payment order. Please try again or pay at reception.",
        )

    hold_appt.razorpay_order_id = order["order_id"]
    db.commit()
    db.refresh(hold_appt)

    return {
        **order,
        "appointment_code": hold_appt.appointment_code,
        "hold_token": hold_appt.hold_token,
        "hold_expires_at": hold_appt.hold_expires_at.isoformat() if hold_appt.hold_expires_at else None,
        "amount_rupees": round(fee, 2),
    }


@router.post(
    "/verify",
    dependencies=[Depends(rate_limit(scope="payment_verify", max_requests=30, window_seconds=60))],
)
def verify_payment(
    payload: PaymentVerifyRequest,
    request: Request,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Verify Razorpay HMAC-SHA256 signature and confirm the held appointment atomically."""
    if not get_payment_config()["enabled"]:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Online payment gateway is not configured on this server.",
        )

    appt = db.query(Appointment).filter(Appointment.appointment_code == payload.appointment_code.strip()).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Held appointment not found.")

    if not appt.hold_token or not hmac.compare_digest(appt.hold_token, payload.hold_token.strip()):
        log_security_audit(
            db,
            actor_type=actor["role"] if actor else "public",
            actor_id=None,
            action="payment_verify",
            resource_type="appointment",
            resource_id=str(appt.id),
            outcome="denied",
            detail="Mismatched hold token during payment verification",
            ip_address=get_client_ip(request),
        )
        raise HTTPException(status_code=403, detail="Invalid hold token for this appointment.")

    if appt.razorpay_order_id != payload.razorpay_order_id.strip():
        raise HTTPException(status_code=400, detail="Order ID mismatch for this appointment.")

    if not verify_razorpay_payment_signature(
        payload.razorpay_order_id,
        payload.razorpay_payment_id,
        payload.razorpay_signature,
    ):
        log_security_audit(
            db,
            actor_type=actor["role"] if actor else "public",
            actor_id=None,
            action="payment_verify",
            resource_type="appointment",
            resource_id=str(appt.id),
            outcome="denied",
            detail="Invalid Razorpay HMAC signature",
            ip_address=get_client_ip(request),
        )
        raise HTTPException(status_code=400, detail="Invalid payment signature verification.")

    if appt.payment_status != "paid":
        appt.status = "booked"
        appt.payment_status = "paid"
        appt.razorpay_payment_id = payload.razorpay_payment_id.strip()
        appt.paid_at = get_hospital_now()
        appt.hold_expires_at = None
        _record_paid_invoice(db, appt, appt.razorpay_payment_id)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(status_code=409, detail="Slot conflict occurred during confirmation. Please contact reception for refund.")
        db.refresh(appt)
        try:
            if appt.patient and appt.doctor and appt.department:
                notification_service.notify_appointment_booked(db, appt, appt.patient, appt.doctor, appt.department)
        except Exception:
            try:
                db.rollback()
            except Exception:
                pass

    resp = format_appointment_response(appt)
    is_staff = bool(actor and actor["type"] == "staff")
    is_owner = bool(actor and actor["type"] == "patient" and actor["patient"].id == appt.patient_id)
    if not (is_staff or is_owner) and isinstance(resp.get("patient"), dict):
        resp["patient"] = {
            "id": 0,
            "name": "Registered Patient",
            "phone": mask_phone(appt.patient.phone) if appt.patient else "******",
            "age": 0,
            "gender": "other",
        }
    return resp


@router.post(
    "/webhook",
    dependencies=[Depends(rate_limit(scope="payment_webhook", max_requests=60, window_seconds=60))],
)
async def razorpay_webhook(request: Request, db: Session = Depends(get_db)):
    """Verify Razorpay webhook raw payload HMAC-SHA256 and reconcile captured payments idempotently."""
    if not (os.getenv("RAZORPAY_WEBHOOK_SECRET") or "").strip():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="RAZORPAY_WEBHOOK_SECRET is not configured.",
        )

    raw_body = await request.body()
    sig = request.headers.get("X-Razorpay-Signature") or ""
    if not verify_razorpay_webhook_signature(raw_body, sig):
        raise HTTPException(status_code=401, detail="Invalid Razorpay webhook signature.")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except ValueError:
        raise HTTPException(status_code=400, detail="Malformed webhook JSON.")

    if event.get("event") in ("payment.captured", "order.paid"):
        pay_entity = (((event.get("payload") or {}).get("payment") or {}).get("entity") or {})
        order_id = pay_entity.get("order_id")
        payment_id = pay_entity.get("id")
        if order_id and payment_id:
            appt = db.query(Appointment).filter(Appointment.razorpay_order_id == order_id).first()
            if appt and appt.payment_status != "paid":
                if appt.payment_amount is not None:
                    expected_paise = int(round(float(appt.payment_amount) * 100))
                    raw_amount = pay_entity.get("amount")
                    raw_currency = str(pay_entity.get("currency") or "").strip().upper()
                    try:
                        paid_paise = int(raw_amount)
                    except (TypeError, ValueError):
                        paid_paise = -1
                    if paid_paise != expected_paise or raw_currency != "INR":
                        log_security_audit(
                            db,
                            actor_type="webhook",
                            actor_id=None,
                            action="payment_webhook",
                            resource_type="appointment",
                            resource_id=str(appt.id),
                            outcome="denied",
                            detail="Webhook amount or currency mismatch",
                            ip_address=get_client_ip(request),
                        )
                        raise HTTPException(
                            status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Payment amount or currency mismatch.",
                        )
                appt.status = "booked"
                appt.payment_status = "paid"
                appt.razorpay_payment_id = payment_id
                appt.paid_at = get_hospital_now()
                appt.hold_expires_at = None
                _record_paid_invoice(db, appt, payment_id)
                db.commit()
    return {"status": "ok"}
