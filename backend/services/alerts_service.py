"""Unified Hospital Command Center Critical Alerts aggregator and acknowledgment handler."""

from datetime import datetime, timedelta
import secrets
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from backend.config import get_hospital_now, get_hospital_today
from backend.models import (
    BillingInvoice,
    CommandAlertState,
    Department,
    Doctor,
    LabReport,
    NotificationLog,
    Token,
)
from backend.services.hardware_gateway import hardware_gateway

SEVERITY_RANK = {"critical": 0, "high": 1, "warning": 2}


def _build_alert_item(
    *,
    alert_key: str,
    severity: str,
    category: str,
    title: str,
    description: str,
    action_label: str,
    target_tab: str,
    metadata: Optional[Dict[str, Any]] = None,
    created_at: Optional[datetime] = None,
    is_custom: bool = False,
) -> Dict[str, Any]:
    return {
        "alert_key": alert_key,
        "severity": severity,
        "category": category,
        "title": title,
        "description": description,
        "action_label": action_label,
        "target_tab": target_tab,
        "metadata": metadata or {},
        "created_at": (created_at or get_hospital_now()).isoformat(),
        "state": "open",
        "note": None,
        "acted_by_username": None,
        "acted_at": None,
        "is_custom": is_custom,
    }


def _collect_emergency_alerts(db: Session, now: datetime) -> List[Dict[str, Any]]:
    alerts: List[Dict[str, Any]] = []
    today = get_hospital_today()
    emerg_tokens = (
        db.query(Token)
        .filter(
            Token.token_date == today,
            Token.status == "waiting",
            Token.priority == "emergency",
        )
        .order_by(Token.sort_time.asc())
        .all()
    )
    for tok in emerg_tokens:
        wait_min = max(0, int((now - tok.created_at).total_seconds() // 60)) if tok.created_at else 0
        unverified = not tok.emergency_verified_by
        sev = "critical" if (unverified or wait_min >= 10) else "high"
        pat_name = tok.patient.name if tok.patient else "Emergency Patient"
        dept_name = tok.department.name if tok.department else "Emergency OPD"
        verify_label = "Unverified triage" if unverified else f"Verified by {tok.emergency_verified_by}"
        alerts.append(_build_alert_item(
            alert_key=f"emergency_token:{tok.id}",
            severity=sev,
            category="emergency",
            title=f"Emergency Patient Waiting: {tok.token_number} ({pat_name})",
            description=(
                f"{dept_name} • Waiting {wait_min}m • {verify_label}. "
                f"Reason: {tok.emergency_reason or tok.symptoms or 'Urgent clinical priority'}"
            ),
            action_label="Open Reception Triage",
            target_tab="/reception",
            metadata={"token_id": tok.id, "token_number": tok.token_number, "wait_min": wait_min},
            created_at=tok.created_at,
        ))
    return alerts


def _collect_queue_and_doctor_alerts(db: Session, now: datetime) -> List[Dict[str, Any]]:
    alerts: List[Dict[str, Any]] = []
    today = get_hospital_today()
    departments = db.query(Department).all()
    for dept in departments:
        waiting_tokens = (
            db.query(Token)
            .filter(
                Token.department_id == dept.id,
                Token.token_date == today,
                Token.status == "waiting",
            )
            .order_by(Token.sort_time.asc())
            .all()
        )
        waiting_count = len(waiting_tokens)
        active_docs = (
            db.query(Doctor)
            .filter(
                Doctor.department_id == dept.id,
                Doctor.status != "off",
                Doctor.duty_status.notin_(["off_duty", "on_break"]),
            )
            .count()
        )

        if waiting_count > 0 and active_docs == 0:
            alerts.append(_build_alert_item(
                alert_key=f"queue_no_doctor:dept:{dept.id}",
                severity="critical",
                category="queue",
                title=f"Zero Active Doctors in {dept.name} ({waiting_count} waiting)",
                description=(
                    f"{waiting_count} patient(s) are waiting in {dept.name}, but all doctors are currently off duty or on break."
                ),
                action_label="Assign Doctor Roster",
                target_tab="doctors",
                metadata={"department_id": dept.id, "waiting_count": waiting_count},
                created_at=now,
            ))

        max_wait_min = 0
        oldest_tok = None
        for t in waiting_tokens:
            if t.created_at:
                w = int((now - t.created_at).total_seconds() // 60)
                if w > max_wait_min:
                    max_wait_min = w
                    oldest_tok = t

        if waiting_count > 8 or max_wait_min >= 35:
            sev = "critical" if (waiting_count > 12 or max_wait_min >= 45) else "high"
            oldest_num = oldest_tok.token_number if oldest_tok else ""
            alerts.append(_build_alert_item(
                alert_key=f"queue_congested:dept:{dept.id}",
                severity=sev,
                category="queue",
                title=f"Queue Bottleneck: {dept.name} ({waiting_count} waiting)",
                description=(
                    f"Longest wait is {max_wait_min}m ({oldest_num}). {active_docs} doctor(s) currently active; consider reassigning cabins."
                ),
                action_label="Inspect Heatmap",
                target_tab="heatmap",
                metadata={"department_id": dept.id, "waiting_count": waiting_count, "max_wait_min": max_wait_min},
                created_at=now,
            ))
        elif waiting_count > 4 or max_wait_min >= 20:
            alerts.append(_build_alert_item(
                alert_key=f"queue_moderate:dept:{dept.id}",
                severity="warning",
                category="queue",
                title=f"Rising Wait Time: {dept.name} ({waiting_count} waiting, {max_wait_min}m max)",
                description=f"Queue pressure increasing in {dept.name} across {active_docs} active cabin(s).",
                action_label="View Department Overview",
                target_tab="overview",
                metadata={"department_id": dept.id, "waiting_count": waiting_count, "max_wait_min": max_wait_min},
                created_at=now,
            ))
    return alerts


def _collect_hardware_alerts(db: Session, now: datetime) -> List[Dict[str, Any]]:
    alerts: List[Dict[str, Any]] = []
    devices = hardware_gateway.get_registered_devices(db)
    for dev in devices:
        if dev.get("status") != "online":
            alerts.append(_build_alert_item(
                alert_key=f"hardware_offline:{dev['device_id']}",
                severity="high",
                category="hardware",
                title=f"Cabin LED Display Offline: {dev['device_id']} (Cabin {dev.get('cabin_id') or '?'})",
                description=(
                    f"Last heartbeat missed (>90s). IP: {dev.get('ip_address') or 'unknown'} • Check Wi-Fi/power on Cabin {dev.get('cabin_id')} LED unit."
                ),
                action_label="Open Hardware Monitor",
                target_tab="hardware",
                metadata={
                    "device_id": dev["device_id"],
                    "cabin_id": dev.get("cabin_id"),
                    "last_heartbeat": dev.get("last_heartbeat"),
                },
                created_at=now,
            ))
    return alerts


def _collect_lab_alerts(db: Session) -> List[Dict[str, Any]]:
    alerts: List[Dict[str, Any]] = []
    flagged_reports = (
        db.query(LabReport)
        .filter(LabReport.flagged_for_doctor == True, LabReport.reviewed_at.is_(None))
        .order_by(LabReport.created_at.desc())
        .limit(15)
        .all()
    )
    for rep in flagged_reports:
        pat_name = rep.patient.name if rep.patient else f"Patient #{rep.patient_id}"
        sev = "critical" if rep.overall_urgency == "priority" else "high"
        alerts.append(_build_alert_item(
            alert_key=f"lab_flagged:{rep.id}",
            severity=sev,
            category="clinical_lab",
            title=f"Unreviewed Abnormal Lab Report: {pat_name} ({rep.abnormal_count} out-of-range)",
            description=f"{rep.report_title} • Requires physician review note in Doctor Console.",
            action_label="Open Doctor Console",
            target_tab="/doctor",
            metadata={"report_id": rep.id, "patient_id": rep.patient_id, "abnormal_count": rep.abnormal_count},
            created_at=rep.created_at,
        ))
    return alerts


def _collect_communication_and_finance_alerts(db: Session, now: datetime) -> List[Dict[str, Any]]:
    alerts: List[Dict[str, Any]] = []
    cutoff = now - timedelta(hours=24)
    failed_msgs = (
        db.query(NotificationLog)
        .filter(
            NotificationLog.created_at >= cutoff,
            (NotificationLog.status == "failed") | (NotificationLog.delivery_status == "failed"),
        )
        .order_by(NotificationLog.created_at.desc())
        .all()
    )
    if failed_msgs:
        latest = failed_msgs[0]
        alerts.append(_build_alert_item(
            alert_key=f"comms_failed:latest:{latest.id}",
            severity="high" if len(failed_msgs) >= 3 else "warning",
            category="communications",
            title=f"{len(failed_msgs)} Failed WhatsApp/SMS Alert Delivery(s)",
            description=f"Most recent failure for {latest.recipient_name} ({latest.event_type}). Retry from WhatsApp & SMS console.",
            action_label="Retry Messages",
            target_tab="notifications",
            metadata={"failed_count": len(failed_msgs), "latest_log_id": latest.id},
            created_at=latest.created_at,
        ))

    unpaid_emergency = (
        db.query(BillingInvoice)
        .filter(
            BillingInvoice.category == "emergency",
            BillingInvoice.payment_status.in_(["pending", "partial"]),
        )
        .order_by(BillingInvoice.created_at.desc())
        .all()
    )
    for inv in unpaid_emergency:
        due = round(max(0.0, (inv.total_amount or 0.0) - (inv.paid_amount or 0.0)), 2)
        pat_name = inv.patient.name if inv.patient else f"Patient #{inv.patient_id}"
        alerts.append(_build_alert_item(
            alert_key=f"finance_emergency_due:{inv.id}",
            severity="warning",
            category="finance",
            title=f"Pending Emergency Billing Settlement: {inv.invoice_number} ({pat_name})",
            description=f"Outstanding casualty balance of ₹{due:,.0f} awaiting payment collection or insurance clearance.",
            action_label="Open Revenue & Expenses",
            target_tab="finance",
            metadata={"invoice_id": inv.id, "balance_due": due},
            created_at=inv.created_at,
        ))
    return alerts


def collect_critical_alerts(
    db: Session,
    *,
    include_acknowledged: bool = True,
    category: Optional[str] = None,
    severity: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Collect real-time alerts from all hospital subsystems, apply persistent
    acknowledgment/resolution states, and return unified Command Center summary.
    """
    now = get_hospital_now()
    raw_alerts: List[Dict[str, Any]] = []
    raw_alerts.extend(_collect_emergency_alerts(db, now))
    raw_alerts.extend(_collect_queue_and_doctor_alerts(db, now))
    raw_alerts.extend(_collect_hardware_alerts(db, now))
    raw_alerts.extend(_collect_lab_alerts(db))
    raw_alerts.extend(_collect_communication_and_finance_alerts(db, now))

    states = db.query(CommandAlertState).all()
    state_by_key: Dict[str, CommandAlertState] = {s.alert_key: s for s in states}

    # Include open/acknowledged custom operational alerts (pharmacy stock, oxygen, etc.)
    for st in states:
        if st.is_custom and st.state != "resolved":
            raw_alerts.append(_build_alert_item(
                alert_key=st.alert_key,
                severity=st.severity or "high",
                category=st.category or "facility_stock",
                title=st.title or "Operational Incident Alert",
                description=st.description or "",
                action_label="Acknowledge / Resolve",
                target_tab="overview",
                created_at=st.acted_at,
                is_custom=True,
            ))

    merged_alerts: List[Dict[str, Any]] = []
    by_category = {
        "emergency": 0,
        "queue": 0,
        "hardware": 0,
        "clinical_lab": 0,
        "communications": 0,
        "finance": 0,
        "facility_stock": 0,
    }
    domain_worst: Dict[str, str] = {k: "ok" for k in by_category}

    sev_counts_open = {"critical": 0, "high": 0, "warning": 0}
    acknowledged_count = 0

    for item in raw_alerts:
        st = state_by_key.get(item["alert_key"])
        if st:
            if st.state == "resolved":
                reopen_recurring = False
                if not st.is_custom and st.acted_at:
                    if item["category"] == "hardware":
                        last_hb_raw = (item.get("metadata") or {}).get("last_heartbeat")
                        if last_hb_raw:
                            try:
                                if datetime.fromisoformat(last_hb_raw) > st.acted_at:
                                    reopen_recurring = True
                            except ValueError:
                                pass
                    if not reopen_recurring and (now - st.acted_at).total_seconds() >= 1800:
                        if item["category"] in ("emergency", "queue", "hardware", "clinical_lab", "finance"):
                            reopen_recurring = True
                if not reopen_recurring:
                    continue
                # Present auto-reopened alert as open in GET output without mutating/committing DB during read
            else:
                item["state"] = st.state
                item["note"] = st.note
                item["acted_by_username"] = st.acted_by_username
                item["acted_at"] = st.acted_at.isoformat() if st.acted_at else None

        if item["state"] == "acknowledged":
            acknowledged_count += 1
            if not include_acknowledged:
                continue
        else:
            sev_counts_open[item["severity"]] = sev_counts_open.get(item["severity"], 0) + 1
            cat = item["category"]
            by_category[cat] = by_category.get(cat, 0) + 1
            cur_w = domain_worst.get(cat, "ok")
            if cur_w == "ok" or SEVERITY_RANK.get(item["severity"], 9) < SEVERITY_RANK.get(cur_w, 9):
                domain_worst[cat] = item["severity"]

        if category and item["category"] != category:
            continue
        if severity and item["severity"] != severity:
            continue

        merged_alerts.append(item)

    merged_alerts.sort(
        key=lambda a: (
            0 if a["state"] == "open" else 1,
            SEVERITY_RANK.get(a["severity"], 9),
            a["created_at"],
        )
    )

    subsystem_labels = [
        ("emergency", "Emergency Triage"),
        ("queue", "OPD Queues & Rosters"),
        ("hardware", "Cabin LED Hardware"),
        ("clinical_lab", "AI Lab Flags"),
        ("communications", "WhatsApp / SMS Gateway"),
        ("finance", "Emergency Billing"),
    ]
    system_health = [
        {
            "key": k,
            "label": lbl,
            "status": domain_worst.get(k, "ok"),
            "active_count": by_category.get(k, 0),
        }
        for k, lbl in subsystem_labels
    ]

    return {
        "generated_at": now.isoformat(),
        "summary": {
            "total_visible": len(merged_alerts),
            "unacknowledged_total": sum(sev_counts_open.values()),
            "acknowledged_count": acknowledged_count,
            "critical": sev_counts_open["critical"],
            "high": sev_counts_open["high"],
            "warning": sev_counts_open["warning"],
            "by_category": by_category,
        },
        "system_health": system_health,
        "alerts": merged_alerts,
    }


def upsert_alert_state(
    db: Session,
    *,
    alert_key: str,
    new_state: str,
    note: Optional[str],
    username: str,
    role: str,
) -> Dict[str, Any]:
    """Persist acknowledgment or resolution for an operational/auto-detected alert."""
    record = db.query(CommandAlertState).filter(CommandAlertState.alert_key == alert_key).first()
    now = get_hospital_now()
    if not record:
        record = CommandAlertState(
            alert_key=alert_key,
            state=new_state,
            is_custom=False,
            note=note.strip() if note else None,
            acted_by_username=username,
            acted_by_role=role,
            acted_at=now,
        )
        db.add(record)
    else:
        record.state = new_state
        if note is not None and note.strip():
            record.note = note.strip()
        record.acted_by_username = username
        record.acted_by_role = role
        record.acted_at = now
    db.commit()
    db.refresh(record)
    return {
        "alert_key": record.alert_key,
        "state": record.state,
        "note": record.note,
        "acted_by_username": record.acted_by_username,
        "acted_at": record.acted_at.isoformat(),
    }


def create_custom_operational_alert(
    db: Session,
    *,
    title: str,
    description: str,
    severity: str,
    category: str,
    username: str,
    role: str,
) -> Dict[str, Any]:
    """Create a custom Command Center incident alert (e.g. oxygen supply, low pharmacy stock)."""
    key = f"custom:{secrets.token_hex(4)}"
    now = get_hospital_now()
    rec = CommandAlertState(
        alert_key=key,
        state="open",
        is_custom=True,
        severity=severity,
        category=category,
        title=title.strip(),
        description=description.strip(),
        acted_by_username=username,
        acted_by_role=role,
        acted_at=now,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {
        "alert_key": rec.alert_key,
        "severity": rec.severity,
        "category": rec.category,
        "title": rec.title,
        "description": rec.description,
        "state": rec.state,
        "created_at": now.isoformat(),
    }
