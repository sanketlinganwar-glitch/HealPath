import hmac
import hashlib
import json
import os
import re
from datetime import datetime, date
from typing import Optional, Any, Dict
from urllib.parse import urlparse, parse_qs

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.db import get_db
from backend.models import Appointment, Patient, Token, Message
from backend.routers.appointments import (
    convert_appointment_to_token,
    format_appointment_response,
)
from backend.services.queue import serialize_token, trigger_near_turn_notifications
from backend.services.notification import notification_service

router = APIRouter(prefix="/api/checkin", tags=["checkin"])

QR_SECRET = os.getenv("QR_SECRET", "healpath_qr_checkin_secret_key_2026")


class QRCheckInRequest(BaseModel):
    """Universal payload accepted by QR scanner and manual arrival check-in."""
    code: Optional[str] = Field(None, max_length=500)
    token: Optional[str] = Field(None, max_length=500)
    sig: Optional[str] = Field(None, max_length=256)
    phone: Optional[str] = Field(None, max_length=20)
    secure_hash: Optional[str] = Field(None, max_length=128)


def _verify_hmac_sig(value: str, sig: str) -> bool:
    if not value or not sig:
        return False
    expected = hmac.new(
        QR_SECRET.encode("utf-8"),
        value.strip().encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, sig.strip())


def _clean_phone_digits(phone: Optional[str]) -> str:
    if not phone:
        return ""
    digits = "".join(ch for ch in str(phone) if ch.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def _parse_qr_payload(payload: QRCheckInRequest) -> Dict[str, Any]:
    """
    Normalize URLs (including hash routes like #/checkin?code=... or #/patient/track/5?secure=...),
    JSON strings, HMAC query params, or plain codes into structured lookup hints.
    """
    raw = (payload.code or payload.token or "").strip()
    extracted: Dict[str, Any] = {
        "raw": raw,
        "code": None,
        "token_number": None,
        "secure_hash": payload.secure_hash.strip() if payload.secure_hash else None,
        "appointment_id": None,
        "token_id": None,
        "uhid": None,
        "phone": _clean_phone_digits(payload.phone),
        "sig": payload.sig.strip() if payload.sig else None,
    }

    if not raw:
        return extracted

    # 1. JSON payload e.g. {"code":"APT-C-123"} or {"token":"C-001","secure_hash":"..."}
    if raw.startswith("{") and raw.endswith("}"):
        try:
            obj = json.loads(raw)
            if isinstance(obj, dict):
                raw_code = obj.get("code") or obj.get("appointment_code") or obj.get("token") or obj.get("token_no") or obj.get("token_number")
                if raw_code:
                    raw = str(raw_code).strip()
                    extracted["raw"] = raw
                if obj.get("secure_hash"):
                    extracted["secure_hash"] = str(obj["secure_hash"]).strip()
                if obj.get("sig") or obj.get("signature"):
                    extracted["sig"] = str(obj.get("sig") or obj.get("signature")).strip()
                if obj.get("uhid"):
                    extracted["uhid"] = str(obj["uhid"]).strip()
                if obj.get("phone") and not extracted["phone"]:
                    extracted["phone"] = _clean_phone_digits(str(obj["phone"]))
                if obj.get("appointment_id"):
                    extracted["appointment_id"] = int(obj["appointment_id"])
                if obj.get("token_id"):
                    extracted["token_id"] = int(obj["token_id"])
        except Exception:
            pass

    # 2. URL or Hash-Route URL with query params or track path
    if "://" in raw or raw.startswith("/") or raw.startswith("#") or "?" in raw:
        # Collect query parameters from both search and hash fragment
        query_parts = []
        parsed = urlparse(raw if "://" in raw else f"https://placeholder.local/{raw.lstrip('/')}")
        if parsed.query:
            query_parts.append(parse_qs(parsed.query))
        if parsed.fragment and "?" in parsed.fragment:
            frag_query = parsed.fragment.split("?", 1)[1]
            query_parts.append(parse_qs(frag_query))

        merged_qs: Dict[str, str] = {}
        for qp in query_parts:
            for k, v in qp.items():
                if v:
                    merged_qs[k] = v[0].strip()

        if merged_qs.get("code"):
            extracted["code"] = merged_qs["code"]
        if merged_qs.get("token"):
            extracted["token_number"] = merged_qs["token"]
        if merged_qs.get("secure") or merged_qs.get("secure_hash"):
            extracted["secure_hash"] = merged_qs.get("secure") or merged_qs.get("secure_hash")
        if merged_qs.get("sig"):
            extracted["sig"] = merged_qs["sig"]
        if merged_qs.get("uhid"):
            extracted["uhid"] = merged_qs["uhid"]
        if merged_qs.get("phone") and not extracted["phone"]:
            extracted["phone"] = _clean_phone_digits(merged_qs["phone"])

        # Inspect path/fragment for /patient/track/<id>
        route_target = parsed.fragment or parsed.path or ""
        track_match = re.search(r"/patient/track/(\d+)", route_target)
        if track_match:
            track_id = int(track_match.group(1))
            if merged_qs.get("type") == "appointment":
                extracted["appointment_id"] = track_id
            else:
                extracted["token_id"] = track_id

        if merged_qs.get("appointment_id"):
            try:
                extracted["appointment_id"] = int(merged_qs["appointment_id"])
            except ValueError:
                pass

    # 3. Direct identifier classification if no URL/JSON overrides resolved
    candidate = extracted["code"] or extracted["token_number"] or raw
    upper_cand = candidate.upper()
    if upper_cand.startswith("APT-"):
        extracted["code"] = upper_cand
    elif upper_cand.startswith("SH-"):
        extracted["uhid"] = upper_cand
    elif re.fullmatch(r"[A-Z]{1,4}-\d{1,4}", upper_cand):
        extracted["token_number"] = upper_cand
    elif re.fullmatch(r"[0-9a-f]{24,64}", candidate.lower()) and not extracted["secure_hash"]:
        extracted["secure_hash"] = candidate.lower()
    elif len(_clean_phone_digits(candidate)) == 10 and candidate.replace("+", "").replace("-", "").replace(" ", "").isdigit():
        if not extracted["phone"]:
            extracted["phone"] = _clean_phone_digits(candidate)

    return extracted


def _build_checkin_response(
    *,
    checkin_status: str,
    kind: str,
    already_checked_in: bool,
    message: str,
    token_dict: Optional[dict],
    appt_dict: Optional[dict],
) -> dict:
    patient_obj = (token_dict or {}).get("patient") or (appt_dict or {}).get("patient") or {}
    return {
        "success": True,
        "status": checkin_status,
        "kind": kind,
        "already_checked_in": already_checked_in,
        "message": message,
        "token": token_dict,
        "appointment": appt_dict,
        # Flattened convenience summary for kiosks / legacy callers
        "token_number": (token_dict or {}).get("token_number") or (appt_dict or {}).get("appointment_code"),
        "patient_name": patient_obj.get("name"),
        "department_name": (token_dict or {}).get("department_name") or (appt_dict or {}).get("department_name"),
        "doctor_name": (token_dict or {}).get("doctor_name") or (appt_dict or {}).get("doctor_name"),
        "room": (token_dict or {}).get("room") or (appt_dict or {}).get("room"),
        "qr_tracking_url": (
            f"#/patient/track/{token_dict['id']}?secure={token_dict.get('secure_hash') or ''}"
            if token_dict and token_dict.get("id")
            else None
        ),
    }


def _handle_appointment_checkin(db: Session, appt: Appointment, input_phone: str) -> dict:
    if input_phone and appt.patient:
        acct_phone = _clean_phone_digits(appt.patient.phone)
        if acct_phone and acct_phone != input_phone:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Entered mobile number does not match the registered appointment pass.",
            )

    if appt.status in ("cancelled", "missed"):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=f"Appointment slot ({appt.appointment_code}) has been {appt.status}. Please visit reception to reschedule.",
        )

    if appt.status == "checked_in":
        linked_token = (
            db.query(Token)
            .filter(Token.appointment_id == appt.id)
            .order_by(Token.created_at.desc())
            .first()
        )
        return _build_checkin_response(
            checkin_status="already_checked_in",
            kind="appointment",
            already_checked_in=True,
            message=f"Already checked in for {appt.appointment_code}. Proceed to waiting lobby.",
            token_dict=serialize_token(linked_token, db) if linked_token else None,
            appt_dict=format_appointment_response(appt),
        )

    if appt.status != "booked":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot check in appointment with status '{appt.status}'.",
        )

    token = convert_appointment_to_token(db, appt, notify_checkin=True)
    db.refresh(appt)
    return _build_checkin_response(
        checkin_status="checked_in",
        kind="appointment",
        already_checked_in=False,
        message=f"Arrival verified! OPD Token {token.token_number} issued.",
        token_dict=serialize_token(token, db),
        appt_dict=format_appointment_response(appt),
    )


def _handle_token_verification(db: Session, token_obj: Token, input_phone: str) -> dict:
    if input_phone and token_obj.patient:
        acct_phone = _clean_phone_digits(token_obj.patient.phone)
        if acct_phone and acct_phone != input_phone:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Entered mobile number does not match this OPD token pass.",
            )

    if token_obj.status == "completed":
        return _build_checkin_response(
            checkin_status="completed",
            kind="token",
            already_checked_in=True,
            message=f"Consultation for Token {token_obj.token_number} is already completed.",
            token_dict=serialize_token(token_obj, db),
            appt_dict=None,
        )

    if token_obj.status == "skipped":
        now = datetime.now()
        token_obj.status = "waiting"
        token_obj.sort_time = now
        token_obj.near_notified = False
        db.add(Message(
            token_id=token_obj.id,
            text=f"QR arrival scan confirmed. Token {token_obj.token_number} restored to the active waiting queue.",
            kind="system",
            created_at=now,
        ))
        trigger_near_turn_notifications(db, token_obj.department_id)
        db.commit()
        db.refresh(token_obj)
        try:
            if token_obj.patient:
                notification_service.notify_checkin_confirmed(db, token_obj, token_obj.patient)
        except Exception:
            pass
        return _build_checkin_response(
            checkin_status="requeued",
            kind="token",
            already_checked_in=False,
            message=f"Welcome back! Token {token_obj.token_number} has been restored to the active waiting queue.",
            token_dict=serialize_token(token_obj, db),
            appt_dict=None,
        )

    # waiting or in_progress
    return _build_checkin_response(
        checkin_status="in_progress" if token_obj.status == "in_progress" else "checked_in",
        kind="token",
        already_checked_in=True,
        message=(
            f"Token {token_obj.token_number} is currently in consultation!"
            if token_obj.status == "in_progress"
            else f"Arrival verified! Token {token_obj.token_number} is active in the waiting queue."
        ),
        token_dict=serialize_token(token_obj, db),
        appt_dict=None,
    )


def _execute_universal_checkin(payload: QRCheckInRequest, db: Session) -> dict:
    hints = _parse_qr_payload(payload)

    # Verify HMAC signature ONLY if explicitly provided (legacy Express QR passes)
    if hints["sig"]:
        sig_target = hints["code"] or hints["token_number"] or hints["raw"]
        if not _verify_hmac_sig(sig_target, hints["sig"]):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or tampered QR pass cryptographic signature.",
            )

    if not any([
        hints["code"],
        hints["appointment_id"],
        hints["secure_hash"],
        hints["token_id"],
        hints["token_number"],
        hints["uhid"],
        hints["phone"],
        hints["raw"],
    ]):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please scan a valid QR pass or enter an Appointment Code, Token Number, UHID, or Mobile Number.",
        )

    # 1. Appointment lookup by Appointment ID or Appointment Code (APT-...)
    appt = None
    if hints["appointment_id"]:
        appt = db.query(Appointment).filter(Appointment.id == hints["appointment_id"]).first()
    if not appt and hints["code"]:
        appt = db.query(Appointment).filter(Appointment.appointment_code.ilike(hints["code"])).first()
    if not appt and hints["raw"] and not hints["raw"].isdigit():
        appt = db.query(Appointment).filter(Appointment.appointment_code.ilike(hints["raw"])).first()

    if appt:
        return _handle_appointment_checkin(db, appt, hints["phone"])

    # 2. Token lookup by secure_hash, token_id, or token_number
    tok = None
    if hints["secure_hash"]:
        tok = db.query(Token).filter(Token.secure_hash == hints["secure_hash"]).first()
    if not tok and hints["token_id"]:
        tok = db.query(Token).filter(Token.id == hints["token_id"]).first()
    if not tok and hints["token_number"]:
        today = date.today()
        tok = (
            db.query(Token)
            .filter(Token.token_number.ilike(hints["token_number"]), Token.token_date == today)
            .order_by(Token.created_at.desc())
            .first()
        )
        if not tok:
            tok = (
                db.query(Token)
                .filter(Token.token_number.ilike(hints["token_number"]))
                .order_by(Token.created_at.desc())
                .first()
            )

    if tok:
        return _handle_token_verification(db, tok, hints["phone"])

    # 3. Patient lookup by UHID or 10-digit Phone Number
    patient = None
    if hints["uhid"]:
        patient = db.query(Patient).filter(Patient.uhid.ilike(hints["uhid"])).first()
    if not patient and hints["phone"]:
        patient = db.query(Patient).filter(Patient.phone == hints["phone"]).first()

    if patient:
        # Prioritize pending booked appointment for check-in
        booked_appt = (
            db.query(Appointment)
            .filter(Appointment.patient_id == patient.id, Appointment.status == "booked")
            .order_by(Appointment.slot_time.asc())
            .first()
        )
        if booked_appt:
            return _handle_appointment_checkin(db, booked_appt, hints["phone"])

        # Next check if patient already has an active waiting/in_progress/skipped token
        active_tok = (
            db.query(Token)
            .filter(
                Token.patient_id == patient.id,
                Token.status.in_(["waiting", "in_progress", "skipped"]),
            )
            .order_by(Token.created_at.desc())
            .first()
        )
        if active_tok:
            return _handle_token_verification(db, active_tok, hints["phone"])

        # Or checked-in appointment
        checked_appt = (
            db.query(Appointment)
            .filter(Appointment.patient_id == patient.id, Appointment.status == "checked_in")
            .order_by(Appointment.slot_time.desc())
            .first()
        )
        if checked_appt:
            return _handle_appointment_checkin(db, checked_appt, hints["phone"])

        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No active booked appointment or OPD token found for patient {patient.name}.",
        )

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="No matching appointment, OPD token, or patient Health ID found for the scanned pass.",
    )


@router.post("/verify")
def verify_qr_checkin(payload: QRCheckInRequest, db: Session = Depends(get_db)):
    """
    Universal Self QR Check-In endpoint for mobile passes, kiosk cameras, and manual token entry.
    Supports appointment codes (APT-...), OPD tokens (G-003), secure hashes, UHIDs, and tracking URLs.
    """
    return _execute_universal_checkin(payload, db)


@router.post("/self-verify")
def legacy_self_verify(payload: QRCheckInRequest, db: Session = Depends(get_db)):
    """Compatibility alias for kiosk self-verify requests."""
    return _execute_universal_checkin(payload, db)


@router.post("/manual-verify")
def legacy_manual_verify(payload: QRCheckInRequest, db: Session = Depends(get_db)):
    """Compatibility alias for manual arrival verification requests."""
    return _execute_universal_checkin(payload, db)
