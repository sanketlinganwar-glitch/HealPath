import hmac
import hashlib
import json
import os
import re
from datetime import datetime, date
from typing import Optional, Any, Dict
from urllib.parse import urlparse, parse_qs

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

import backend.config as app_config
from backend.auth import get_current_actor_optional, log_security_audit, sign_qr_value, verify_qr_signature
from backend.db import get_db
from backend.models import Appointment, Patient, Token, Message
from backend.rate_limit import rate_limit, get_client_ip
from backend.services.otp_service import mask_phone
from backend.routers.appointments import (
    convert_appointment_to_token,
    format_appointment_response,
)
from backend.services.queue import serialize_token, trigger_near_turn_notifications
from backend.services.notification import notification_service

router = APIRouter(prefix="/api/checkin", tags=["checkin"])


class QRCheckInRequest(BaseModel):
    """Universal payload accepted by QR scanner and manual arrival check-in."""
    model_config = ConfigDict(extra="forbid")
    code: Optional[str] = Field(None, max_length=500)
    token: Optional[str] = Field(None, max_length=500)
    sig: Optional[str] = Field(None, max_length=256)
    phone: Optional[str] = Field(None, max_length=20)
    secure_hash: Optional[str] = Field(None, max_length=128)


def _verify_hmac_sig(value: str, sig: str) -> bool:
    return verify_qr_signature(value, sig)


def _clean_phone_digits(phone: Optional[str]) -> str:
    if not phone:
        return ""
    digits = "".join(ch for ch in str(phone) if ch.isdigit())
    if len(digits) == 12 and digits.startswith("00"):
        return digits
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
    if candidate.lower().startswith("appointment_id="):
        try:
            extracted["appointment_id"] = int(candidate.split("=", 1)[1].strip())
        except ValueError:
            pass
    upper_cand = candidate.upper()
    if upper_cand.startswith("APT-"):
        extracted["code"] = upper_cand
    elif upper_cand.startswith("SH-"):
        extracted["uhid"] = upper_cand
    elif re.fullmatch(r"[A-Z]{1,4}-\d{1,4}", upper_cand):
        extracted["token_number"] = upper_cand
    elif re.fullmatch(r"[0-9a-f]{24,64}", candidate.lower()) and not extracted["secure_hash"]:
        extracted["secure_hash"] = candidate.lower()
    elif len(_clean_phone_digits(candidate)) in (10, 12) and candidate.replace("+", "").replace("-", "").replace(" ", "").isdigit():
        if not extracted["phone"]:
            extracted["phone"] = _clean_phone_digits(candidate)

    return extracted


def _redact_checkin_payload(
    *,
    token_dict: Optional[dict],
    appt_dict: Optional[dict],
    actor: Optional[dict],
    patient_id: Optional[int],
    allow_capability_secret: bool = True,
    allow_display_name: bool = True,
) -> tuple[Optional[dict], Optional[dict]]:
    """Redact phone numbers, demographics, clinical notes, and optionally secure_hash from unauthenticated kiosk QR responses."""
    is_authorized_full = bool(
        actor and (
            actor["type"] == "staff"
            or (actor["type"] == "patient" and patient_id and actor["patient"].id == patient_id)
        )
    )
    if is_authorized_full:
        return token_dict, appt_dict

    def _minimize_patient_obj(p_obj: Optional[dict]) -> None:
        if not isinstance(p_obj, dict):
            return
        if p_obj.get("phone"):
            p_obj["phone"] = mask_phone(p_obj["phone"])
        if not allow_display_name:
            p_obj["name"] = "Patient"
        p_obj["age"] = 0
        p_obj["gender"] = "other"
        p_obj["uhid"] = None
        p_obj["blood_group"] = None
        p_obj["allergies"] = None
        p_obj["medical_history"] = None

    if token_dict and isinstance(token_dict, dict):
        _minimize_patient_obj(token_dict.get("patient"))
        for sensitive_field in (
            "symptoms",
            "emergency_reason",
            "emergency_flagged_by",
            "emergency_verified_by",
        ):
            if sensitive_field in token_dict:
                token_dict[sensitive_field] = None
        if not allow_capability_secret:
            token_dict["secure_hash"] = None

    if appt_dict and isinstance(appt_dict, dict):
        _minimize_patient_obj(appt_dict.get("patient"))
        if "notes" in appt_dict:
            appt_dict["notes"] = None
        if not allow_capability_secret and "qr_tracking_url" in appt_dict:
            appt_dict["qr_tracking_url"] = None

    return token_dict, appt_dict


def _build_checkin_response(
    *,
    checkin_status: str,
    kind: str,
    already_checked_in: bool,
    message: str,
    token_dict: Optional[dict],
    appt_dict: Optional[dict],
    actor: Optional[dict] = None,
    patient_id: Optional[int] = None,
    allow_capability_secret: bool = True,
    allow_display_name: bool = True,
) -> dict:
    token_dict, appt_dict = _redact_checkin_payload(
        token_dict=token_dict,
        appt_dict=appt_dict,
        actor=actor,
        patient_id=patient_id,
        allow_capability_secret=allow_capability_secret,
        allow_display_name=allow_display_name,
    )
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
            if token_dict and token_dict.get("id") and (allow_capability_secret or token_dict.get("secure_hash"))
            else None
        ),
    }


def _handle_appointment_checkin(
    db: Session,
    appt: Appointment,
    input_phone: str,
    actor: Optional[dict] = None,
    allow_capability_secret: bool = True,
) -> dict:
    if actor and actor["type"] == "patient" and appt.patient_id != actor["patient"].id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: cannot check in another patient's appointment.",
        )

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
            actor=actor,
            patient_id=appt.patient_id,
            allow_capability_secret=allow_capability_secret,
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
        actor=actor,
        patient_id=appt.patient_id,
        allow_capability_secret=allow_capability_secret,
    )


def _handle_token_verification(
    db: Session,
    token_obj: Token,
    input_phone: str,
    *,
    has_cryptographic_proof: bool = False,
    actor: Optional[dict] = None,
    allow_capability_secret: bool = False,
) -> dict:
    if actor and actor["type"] == "patient" and token_obj.patient_id != actor["patient"].id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: cannot verify another patient's OPD token.",
        )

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
            actor=actor,
            patient_id=token_obj.patient_id,
            allow_capability_secret=allow_capability_secret,
        )

    if token_obj.status == "skipped":
        # Prevent arbitrary modification of skipped tokens via guessable sequential token numbers alone
        is_owner_or_staff = bool(
            actor and (
                actor["type"] == "staff"
                or (actor["type"] == "patient" and actor["patient"].id == token_obj.patient_id)
            )
        )
        phone_confirmed = bool(
            input_phone
            and token_obj.patient
            and _clean_phone_digits(token_obj.patient.phone) == input_phone
        )
        if not (has_cryptographic_proof or phone_confirmed or is_owner_or_staff):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mobile number verification or signed QR pass is required to restore a skipped token.",
            )

        if token_obj.token_date != app_config.get_hospital_today():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This skipped token is from a previous day. Please register for a fresh OPD token.",
            )

        now = app_config.get_hospital_now()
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
            actor=actor,
            patient_id=token_obj.patient_id,
            allow_capability_secret=allow_capability_secret,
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
        actor=actor,
        patient_id=token_obj.patient_id,
        allow_capability_secret=allow_capability_secret,
    )


def _execute_universal_checkin(
    payload: QRCheckInRequest,
    db: Session,
    *,
    request: Optional[Request] = None,
    actor: Optional[dict] = None,
) -> dict:
    hints = _parse_qr_payload(payload)
    sig_matches_code = False
    sig_matches_token = False
    sig_matches_uhid = False
    sig_matches_raw = False

    # Verify HMAC signature specifically against the identifier being presented (blocks cross-field sig confusion)
    if hints["sig"]:
        sig_matches_code = bool(hints["code"] and _verify_hmac_sig(hints["code"], hints["sig"]))
        sig_matches_token = bool(hints["token_number"] and _verify_hmac_sig(hints["token_number"], hints["sig"]))
        sig_matches_uhid = bool(hints["uhid"] and _verify_hmac_sig(hints["uhid"], hints["sig"]))
        sig_matches_raw = bool(hints["raw"] and _verify_hmac_sig(hints["raw"], hints["sig"]))
        if not any((sig_matches_code, sig_matches_token, sig_matches_uhid, sig_matches_raw)):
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

    # Guard against unauthenticated sequential integer ID enumeration and cross-parameter sig confusion
    is_authenticated_staff = bool(actor and actor["type"] == "staff")
    is_authenticated_patient = bool(actor and actor["type"] == "patient")
    is_authenticated_actor = bool(is_authenticated_staff or is_authenticated_patient)
    has_non_sequential_lookup = bool(
        hints["code"]
        or hints["secure_hash"]
        or (hints["token_number"] and sig_matches_token)
        or (hints["raw"] and sig_matches_raw)
        or (hints["uhid"] and sig_matches_uhid)
    )
    if (hints["appointment_id"] or hints["token_id"]) and not is_authenticated_actor and not has_non_sequential_lookup:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Sequential pass lookup requires authentication or a signed QR pass.",
        )

    # 1. Appointment lookup by Appointment ID (authenticated only) or exact case-insensitive Appointment Code
    appt = None
    appt_matched_via = None
    if hints["appointment_id"] and is_authenticated_actor:
        appt = db.query(Appointment).filter(Appointment.id == hints["appointment_id"]).first()
        if appt:
            appt_matched_via = "id"
    if not appt and hints["code"]:
        appt = db.query(Appointment).filter(
            func.upper(Appointment.appointment_code) == hints["code"].strip().upper()
        ).first()
        if appt:
            appt_matched_via = "code"
    if not appt and hints["raw"] and not hints["raw"].isdigit():
        appt = db.query(Appointment).filter(
            func.upper(Appointment.appointment_code) == hints["raw"].strip().upper()
        ).first()
        if appt:
            appt_matched_via = "raw"

    if appt:
        allow_sec = bool(
            is_authenticated_staff
            or (appt_matched_via == "code" and (not hints["sig"] or sig_matches_code))
            or (appt_matched_via == "raw" and (not hints["sig"] or sig_matches_raw))
        )
        resp = _handle_appointment_checkin(
            db,
            appt,
            hints["phone"],
            actor=actor,
            allow_capability_secret=allow_sec,
        )
        log_security_audit(
            db,
            actor_type=actor["role"] if actor else "kiosk_public",
            actor_id=(actor["user"].id if actor and actor["type"] == "staff" else (actor["patient"].id if actor else None)),
            action="qr_checkin_appointment",
            resource_type="appointment",
            resource_id=str(appt.id),
            outcome="success",
            ip_address=get_client_ip(request) if request else None,
        )
        return resp

    # 2. Token lookup by secure_hash, token_id (authenticated only), or exact case-insensitive token_number
    tok = None
    tok_matched_via = None
    if hints["secure_hash"]:
        tok = db.query(Token).filter(Token.secure_hash == hints["secure_hash"]).first()
        if tok:
            tok_matched_via = "secure_hash"
    if not tok and hints["token_id"] and is_authenticated_actor:
        tok = db.query(Token).filter(Token.id == hints["token_id"]).first()
        if tok:
            tok_matched_via = "token_id"
    if not tok and hints["token_number"]:
        today = app_config.get_hospital_today()
        tok_upper = hints["token_number"].strip().upper()
        tok = (
            db.query(Token)
            .filter(func.upper(Token.token_number) == tok_upper, Token.token_date == today)
            .order_by(Token.created_at.desc())
            .first()
        )
        if not tok:
            tok = (
                db.query(Token)
                .filter(func.upper(Token.token_number) == tok_upper)
                .order_by(Token.created_at.desc())
                .first()
            )
        if tok:
            tok_matched_via = "token_number"

    # Proof is bound strictly to the exact identifier that matched the resolved token (blocks cross-field bypass)
    has_secure_proof = bool(
        tok_matched_via == "secure_hash"
        or (tok_matched_via == "token_number" and sig_matches_token)
        or (tok_matched_via == "raw" and sig_matches_raw)
    )

    if tok:
        if not (has_secure_proof or is_authenticated_staff or is_authenticated_patient):
            log_security_audit(
                db,
                actor_type="kiosk_public",
                actor_id=None,
                action="qr_checkin_token",
                resource_type="token",
                resource_id=str(tok.id),
                outcome="denied",
                detail="Rejected bare token number lookup without QR secret or auth",
                ip_address=get_client_ip(request) if request else None,
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Token check-in requires scanning the QR pass or signing in.",
            )
        resp = _handle_token_verification(
            db,
            tok,
            hints["phone"],
            has_cryptographic_proof=has_secure_proof,
            actor=actor,
            allow_capability_secret=bool(has_secure_proof or is_authenticated_staff),
        )
        log_security_audit(
            db,
            actor_type=actor["role"] if actor else "kiosk_public",
            actor_id=(actor["user"].id if actor and actor["type"] == "staff" else (actor["patient"].id if actor else None)),
            action="qr_checkin_token",
            resource_type="token",
            resource_id=str(tok.id),
            outcome="success",
            ip_address=get_client_ip(request) if request else None,
        )
        return resp

    # 3. Patient lookup by exact UHID / Phone — NEVER accept bare UHID or phone without auth or HMAC signature
    has_signed_uhid = bool(hints["uhid"] and hints["sig"] and sig_matches_uhid)
    if hints["uhid"] or hints["phone"]:
        if not (is_authenticated_staff or is_authenticated_patient or has_signed_uhid):
            log_security_audit(
                db,
                actor_type="kiosk_public",
                actor_id=None,
                action="qr_checkin_patient_lookup",
                resource_type="patient",
                outcome="denied",
                detail="Rejected unauthenticated UHID/phone check-in without HMAC signature",
                ip_address=get_client_ip(request) if request else None,
            )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Patient authentication or a signed Health ID QR pass is required for check-in.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    patient = None
    if hints["uhid"]:
        patient = db.query(Patient).filter(func.upper(Patient.uhid) == hints["uhid"].strip().upper()).first()
    if not patient and hints["phone"]:
        patient = db.query(Patient).filter(Patient.phone == hints["phone"]).first()

    if is_authenticated_patient and (not patient or patient.id != actor["patient"].id):
        log_security_audit(
            db,
            actor_type="patient",
            actor_id=actor["patient"].id,
            action="qr_checkin_patient_lookup",
            resource_type="patient",
            resource_id=str(patient.id) if patient else None,
            outcome="denied",
            ip_address=get_client_ip(request) if request else None,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: cannot check in using another patient's Health ID or mobile number.",
        )

    if patient:
        def _audit_patient_path(res_type: str, res_id: int):
            log_security_audit(
                db,
                actor_type=actor["role"] if actor else "kiosk_public",
                actor_id=(actor["user"].id if actor and actor["type"] == "staff" else (actor["patient"].id if actor else None)),
                action="qr_checkin_patient_lookup",
                resource_type=res_type,
                resource_id=str(res_id),
                outcome="success",
                ip_address=get_client_ip(request) if request else None,
            )

        # Prioritize pending booked appointment for check-in
        booked_appt = (
            db.query(Appointment)
            .filter(Appointment.patient_id == patient.id, Appointment.status == "booked")
            .order_by(Appointment.slot_time.asc())
            .first()
        )
        if booked_appt:
            resp = _handle_appointment_checkin(
                db, booked_appt, hints["phone"], actor=actor, allow_capability_secret=bool(has_signed_uhid or is_authenticated_staff)
            )
            _audit_patient_path("appointment", booked_appt.id)
            return resp

        # Next check if patient already has an active waiting/in_progress/skipped token today
        active_tok = (
            db.query(Token)
            .filter(
                Token.patient_id == patient.id,
                Token.token_date == app_config.get_hospital_today(),
                Token.status.in_(["waiting", "in_progress", "skipped"]),
            )
            .order_by(Token.created_at.desc())
            .first()
        )
        if active_tok:
            resp = _handle_token_verification(
                db,
                active_tok,
                hints["phone"],
                has_cryptographic_proof=has_signed_uhid,
                actor=actor,
                allow_capability_secret=bool(has_signed_uhid or is_authenticated_staff),
            )
            _audit_patient_path("token", active_tok.id)
            return resp

        # Or checked-in appointment
        checked_appt = (
            db.query(Appointment)
            .filter(Appointment.patient_id == patient.id, Appointment.status == "checked_in")
            .order_by(Appointment.slot_time.desc())
            .first()
        )
        if checked_appt:
            resp = _handle_appointment_checkin(
                db, checked_appt, hints["phone"], actor=actor, allow_capability_secret=bool(has_signed_uhid or is_authenticated_staff)
            )
            _audit_patient_path("appointment", checked_appt.id)
            return resp

        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active booked appointment or OPD token found.",
        )

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="No matching appointment, OPD token, or patient Health ID found for the scanned pass.",
    )


@router.post(
    "/verify",
    dependencies=[Depends(rate_limit(scope="qr_checkin", max_requests=30, window_seconds=60))],
)
def verify_qr_checkin(
    payload: QRCheckInRequest,
    request: Request,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """
    Universal Self QR Check-In endpoint for mobile passes, kiosk cameras, and manual token entry.
    Supports appointment codes (APT-...), OPD tokens (G-003), secure hashes, and UHIDs.
    """
    return _execute_universal_checkin(payload, db, request=request, actor=actor)


@router.post(
    "/self-verify",
    dependencies=[Depends(rate_limit(scope="qr_checkin", max_requests=30, window_seconds=60))],
)
def legacy_self_verify(
    payload: QRCheckInRequest,
    request: Request,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Compatibility alias for kiosk self-verify requests."""
    return _execute_universal_checkin(payload, db, request=request, actor=actor)


@router.post(
    "/manual-verify",
    dependencies=[Depends(rate_limit(scope="qr_checkin", max_requests=30, window_seconds=60))],
)
def legacy_manual_verify(
    payload: QRCheckInRequest,
    request: Request,
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db),
):
    """Compatibility alias for manual arrival verification requests."""
    return _execute_universal_checkin(payload, db, request=request, actor=actor)
