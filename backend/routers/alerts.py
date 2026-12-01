from typing import Optional

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from backend.auth import log_security_audit, require_staff
from backend.db import get_db
from backend.models import User
from backend.rate_limit import get_client_ip, rate_limit
from backend.schemas import AlertActionRequest, CustomAlertCreateRequest
from backend.services.alerts_service import (
    collect_critical_alerts,
    create_custom_operational_alert,
    upsert_alert_state,
)

router = APIRouter(prefix="/api/alerts", tags=["Command Center Alerts"])


@router.get("/critical")
def get_critical_alerts(
    include_acknowledged: bool = Query(True),
    category: Optional[str] = Query(None),
    severity: Optional[str] = Query(None, pattern="^(critical|high|warning)$"),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Unified Command Center Critical Alerts across triage, queues, hardware, labs, messaging, and billing."""
    _ = current_user
    return collect_critical_alerts(
        db,
        include_acknowledged=include_acknowledged,
        category=category,
        severity=severity,
    )


@router.post("/acknowledge")
def acknowledge_command_alert(
    payload: AlertActionRequest,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Acknowledge a critical operational alert with staff identity and timestamp."""
    res = upsert_alert_state(
        db,
        alert_key=payload.alert_key.strip(),
        new_state="acknowledged",
        note=payload.note,
        username=current_user.username,
        role=current_user.role,
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="acknowledge_critical_alert",
        resource_type="command_alert",
        resource_id=res["alert_key"],
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return res


@router.post("/resolve")
def resolve_command_alert(
    payload: AlertActionRequest,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Mark a critical operational alert resolved in the Command Center."""
    res = upsert_alert_state(
        db,
        alert_key=payload.alert_key.strip(),
        new_state="resolved",
        note=payload.note,
        username=current_user.username,
        role=current_user.role,
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="resolve_critical_alert",
        resource_type="command_alert",
        resource_id=res["alert_key"],
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return res


@router.post(
    "/custom",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(scope="alerts_custom_write", max_requests=20, window_seconds=60))],
)
def raise_custom_command_alert(
    payload: CustomAlertCreateRequest,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Allow hospital staff to broadcast an immediate incident alert (e.g. stock shortage / vital risk)."""
    res = create_custom_operational_alert(
        db,
        title=payload.title,
        description=payload.description,
        severity=payload.severity,
        category=payload.category,
        username=current_user.username,
        role=current_user.role,
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="create_custom_alert",
        resource_type="command_alert",
        resource_id=res["alert_key"],
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return res
