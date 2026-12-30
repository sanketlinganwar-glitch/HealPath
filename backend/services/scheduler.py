"""Background scheduler for HealPath (#16 Slot Hold expiry, missed appointments & reminders)."""

from __future__ import annotations

import asyncio
import logging
import os
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.config import get_hospital_now
from backend.db import SessionLocal
from backend.models import Appointment, NotificationLog, PatientOTP, Prescription, RevokedToken, SecurityAuditLog
from backend.services.notification import notification_service

logger = logging.getLogger("healpath.scheduler")

_STATS_LOCK = threading.Lock()
_LAST_RUN_STATS: Dict[str, Any] = {
    "running": False,
    "interval_seconds": 60,
    "last_run_at": None,
    "total_runs": 0,
    "last_counts": {
        "expired_holds_released": 0,
        "missed_appointments_marked": 0,
        "reminders_dispatched": 0,
        "followup_reminders_dispatched": 0,
        "expired_otps_purged": 0,
        "expired_revoked_tokens_purged": 0,
        "aged_audit_logs_purged": 0,
    },
    "last_error": None,
}


def get_otp_retention_hours() -> int:
    raw = os.getenv("OTP_RETENTION_HOURS", "24")
    try:
        return max(1, min(720, int(raw)))
    except ValueError:
        return 24


def get_audit_log_retention_days() -> int:
    raw = os.getenv("AUDIT_LOG_RETENTION_DAYS", "90")
    try:
        return max(7, min(3650, int(raw)))
    except ValueError:
        return 90


def get_scheduler_interval_seconds() -> int:
    raw = os.getenv("SCHEDULER_INTERVAL_SECONDS", "60")
    try:
        return max(15, min(3600, int(raw)))
    except ValueError:
        return 60


def release_expired_slot_holds(db: Session, now=None) -> int:
    """Release short-lived TTL 'held' reservations whose hold_expires_at has elapsed."""
    ref_now = now or get_hospital_now()
    expired = (
        db.query(Appointment)
        .filter(
            Appointment.status == "held",
            Appointment.hold_expires_at.isnot(None),
            Appointment.hold_expires_at <= ref_now,
        )
        .all()
    )
    count = 0
    for appt in expired:
        appt.status = "released"
        appt.hold_expires_at = None
        appt.hold_token = None
        appt.cancellation_reason = appt.cancellation_reason or "Slot hold TTL expired"
        count += 1
    if count:
        db.flush()
    return count


def process_missed_appointments(db: Session, grace_minutes: int = 30, now=None) -> int:
    """Transition un-checked-in 'booked' appointments past grace_minutes to 'missed'."""
    ref_now = now or get_hospital_now()
    cutoff = ref_now - timedelta(minutes=max(5, grace_minutes))
    stale_booked = (
        db.query(Appointment)
        .filter(
            Appointment.status == "booked",
            Appointment.slot_time < cutoff,
        )
        .all()
    )
    count = 0
    for appt in stale_booked:
        appt.status = "missed"
        appt.cancellation_reason = appt.cancellation_reason or "Auto-marked missed after grace period"
        count += 1
    if count:
        db.flush()
    return count


def send_upcoming_appointment_reminders(db: Session, window_minutes: int = 60, now=None) -> int:
    """Dispatch idempotent reminders for upcoming 'booked' appointments within window_minutes."""
    ref_now = now or get_hospital_now()
    upper = ref_now + timedelta(minutes=max(10, window_minutes))
    upcoming = (
        db.query(Appointment)
        .filter(
            Appointment.status == "booked",
            Appointment.patient_id.isnot(None),
            Appointment.slot_time > ref_now,
            Appointment.slot_time <= upper,
        )
        .all()
    )
    dispatched = 0
    for appt in upcoming:
        patient = appt.patient
        if not patient or not patient.phone:
            continue
        already_sent = (
            db.query(NotificationLog.id)
            .filter(
                NotificationLog.reference_type == "appointment",
                NotificationLog.reference_id == appt.id,
                NotificationLog.event_type == "appointment_reminder",
                NotificationLog.status != "failed",
            )
            .first()
        )
        if already_sent:
            continue

        doc_name = appt.doctor.name if appt.doctor else "Assigned Specialist"
        dept_name = appt.department.name if appt.department else "OPD"
        slot_str = appt.slot_time.strftime("%d %b, %I:%M %p")
        body = (
            f"Reminder: Your Sanjeevan Hospital appointment ({appt.appointment_code}) with {doc_name} "
            f"({dept_name}) is scheduled at {slot_str}. Please arrive 15 minutes early for QR check-in."
        )
        preferred_channel = (
            "whatsapp"
            if notification_service.is_live_whatsapp()
            else ("sms" if notification_service.is_live_sms() else "whatsapp")
        )
        try:
            with db.begin_nested():
                notification_service.dispatch(
                    db,
                    patient.phone,
                    patient.name,
                    preferred_channel,
                    "appointment_reminder",
                    body,
                    reference_type="appointment",
                    reference_id=appt.id,
                    auto_commit=False,
                )
            dispatched += 1
        except Exception as exc:
            logger.warning("Appointment reminder dispatch failed (%s).", type(exc).__name__)
    return dispatched


def send_upcoming_followup_reminders(db: Session, days_ahead: int = 1, now=None) -> int:
    """Dispatch idempotent follow-up reminders for prescriptions due within days_ahead."""
    ref_now = now or get_hospital_now()
    ref_date = ref_now.date()
    upper_date = ref_date + timedelta(days=max(0, min(7, days_ahead)))
    upcoming_rx = (
        db.query(Prescription)
        .filter(
            Prescription.follow_up_date.isnot(None),
            Prescription.follow_up_date >= ref_date,
            Prescription.follow_up_date <= upper_date,
        )
        .all()
    )
    dispatched = 0
    for rx in upcoming_rx:
        patient = rx.patient
        if not patient or not patient.phone:
            continue
        if not getattr(patient, "whatsapp_consent", True):
            continue
        if str(patient.phone).startswith("00") and len(str(patient.phone)) == 12:
            continue
        already_sent = (
            db.query(NotificationLog.id)
            .filter(
                NotificationLog.reference_type == "prescription",
                NotificationLog.reference_id == rx.id,
                NotificationLog.event_type == "followup_reminder",
                NotificationLog.status != "failed",
            )
            .first()
        )
        if already_sent:
            continue

        doc_name = rx.doctor.name if rx.doctor else "your doctor"
        rx_num = rx.prescription_number or f"RX-{rx.id:04d}"
        due_str = rx.follow_up_date.strftime("%d %b %Y")
        body = (
            f"Follow-Up Reminder: Sanjeevan Hospital recommends a follow-up visit with {doc_name} "
            f"for prescription {rx_num} on {due_str}. Please book a convenient OPD slot in HealPath."
        )
        preferred_channel = (
            "whatsapp"
            if notification_service.is_live_whatsapp()
            else ("sms" if notification_service.is_live_sms() else "whatsapp")
        )
        try:
            with db.begin_nested():
                log_entry = notification_service.dispatch(
                    db,
                    patient.phone,
                    patient.name,
                    preferred_channel,
                    "followup_reminder",
                    body,
                    reference_type="prescription",
                    reference_id=rx.id,
                    auto_commit=False,
                )
            if log_entry is not None and log_entry.status not in ("failed", "skipped_optout"):
                dispatched += 1
        except Exception as exc:
            logger.warning("Follow-up reminder dispatch failed (%s).", type(exc).__name__)
    return dispatched


def purge_expired_operational_records(
    db: Session,
    now=None,
    utc_now=None,
    otp_retention_hours: Optional[int] = None,
    audit_log_retention_days: Optional[int] = None,
) -> Dict[str, int]:
    """Purge bounded operational churn (used/expired OTPs, expired revoked JTIs, aged audit logs).

    Strictly preserves active unexpired unused OTPs, active revoked tokens, recent audit trails,
    and all patient/clinical/financial records.
    """
    ref_now = now or get_hospital_now()
    ref_utc = utc_now or datetime.now(timezone.utc).replace(tzinfo=None)
    otp_hours = get_otp_retention_hours() if otp_retention_hours is None else max(1, int(otp_retention_hours))
    audit_days = get_audit_log_retention_days() if audit_log_retention_days is None else max(7, int(audit_log_retention_days))

    otp_cutoff = ref_now - timedelta(hours=otp_hours)
    audit_cutoff = ref_now - timedelta(days=audit_days)

    expired_otps = (
        db.query(PatientOTP)
        .filter(
            PatientOTP.created_at < otp_cutoff,
            or_(PatientOTP.is_used.is_(True), PatientOTP.expires_at < ref_now),
        )
        .delete(synchronize_session=False)
    )
    expired_revoked = (
        db.query(RevokedToken)
        .filter(
            RevokedToken.expires_at.isnot(None),
            RevokedToken.expires_at < ref_utc,
        )
        .delete(synchronize_session=False)
    )
    aged_audits = (
        db.query(SecurityAuditLog)
        .filter(SecurityAuditLog.created_at < audit_cutoff)
        .delete(synchronize_session=False)
    )
    if expired_otps or expired_revoked or aged_audits:
        db.flush()
    return {
        "expired_otps_purged": int(expired_otps or 0),
        "expired_revoked_tokens_purged": int(expired_revoked or 0),
        "aged_audit_logs_purged": int(aged_audits or 0),
    }


def run_scheduler_cycle(db_session: Optional[Session] = None, now=None) -> Dict[str, Any]:
    """Execute one idempotent maintenance cycle across holds, missed slots, reminders, and retention."""
    owns_session = db_session is None
    db = db_session or SessionLocal()
    ref_now = now or get_hospital_now()
    counts = {
        "expired_holds_released": 0,
        "missed_appointments_marked": 0,
        "reminders_dispatched": 0,
        "followup_reminders_dispatched": 0,
        "expired_otps_purged": 0,
        "expired_revoked_tokens_purged": 0,
        "aged_audit_logs_purged": 0,
    }
    err_type: Optional[str] = None
    try:
        counts["expired_holds_released"] = release_expired_slot_holds(db, now=ref_now)
        counts["missed_appointments_marked"] = process_missed_appointments(db, now=ref_now)
        counts["reminders_dispatched"] = send_upcoming_appointment_reminders(db, now=ref_now)
        counts["followup_reminders_dispatched"] = send_upcoming_followup_reminders(db, now=ref_now)
        counts.update(purge_expired_operational_records(db, now=ref_now))
        db.commit()
    except Exception as exc:
        db.rollback()
        err_type = type(exc).__name__
        logger.warning("Scheduler cycle failed (%s).", err_type)
    finally:
        if owns_session:
            db.close()

    with _STATS_LOCK:
        _LAST_RUN_STATS["last_run_at"] = ref_now.isoformat()
        _LAST_RUN_STATS["total_runs"] += 1
        _LAST_RUN_STATS["last_counts"] = counts
        _LAST_RUN_STATS["last_error"] = err_type

    return {"last_run_at": ref_now.isoformat(), "counts": counts, "error": err_type}


def get_scheduler_status() -> Dict[str, Any]:
    with _STATS_LOCK:
        return {
            "running": _LAST_RUN_STATS["running"],
            "interval_seconds": _LAST_RUN_STATS["interval_seconds"],
            "last_run_at": _LAST_RUN_STATS["last_run_at"],
            "total_runs": _LAST_RUN_STATS["total_runs"],
            "last_counts": dict(_LAST_RUN_STATS["last_counts"]),
            "last_error": _LAST_RUN_STATS["last_error"],
        }


async def scheduler_loop(stop_event: asyncio.Event) -> None:
    """Periodic background loop running inside FastAPI lifespan."""
    interval = get_scheduler_interval_seconds()
    with _STATS_LOCK:
        _LAST_RUN_STATS["running"] = True
        _LAST_RUN_STATS["interval_seconds"] = interval
    logger.info("HealPath background scheduler started (interval=%ss).", interval)
    try:
        while not stop_event.is_set():
            await asyncio.to_thread(run_scheduler_cycle)
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=interval)
            except asyncio.TimeoutError:
                continue
    finally:
        with _STATS_LOCK:
            _LAST_RUN_STATS["running"] = False
        logger.info("HealPath background scheduler stopped.")
