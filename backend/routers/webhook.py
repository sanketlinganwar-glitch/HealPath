import os
import hmac
import hashlib
import json
import logging
import math
import threading
import time
from typing import Optional
from fastapi import APIRouter, Request, HTTPException, status, Depends, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

import backend.config as app_config
from backend.auth import get_current_actor, require_admin, require_staff, log_security_audit
from backend.db import get_db
from backend.models import Patient, User
from backend.rate_limit import rate_limit, rate_limiter, get_client_ip
from backend.services.notification import notification_service
from backend.services.otp_service import (
    OTPError,
    mask_phone,
    normalize_patient_phone_or_key,
)

logger = logging.getLogger("healpath.webhook")

router = APIRouter(prefix="/api/webhook", tags=["Webhook"])
notifications_router = APIRouter(prefix="/api/notifications", tags=["Notifications"])

WEBHOOK_MAX_BODY_BYTES = min(app_config.MAX_REQUEST_BODY_BYTES, 256 * 1024)
WEBHOOK_REPLAY_WINDOW_SECONDS = 300
MAX_LOCAL_REPLAY_ENTRIES = 10_000

_replay_lock = threading.Lock()
_seen_webhook_digests: dict[str, float] = {}


def _check_and_record_replay(digest: str) -> bool:
    """Return True if digest was already seen inside the replay window (Redis-backed when available)."""
    redis_client = rate_limiter.get_redis_client()
    if redis_client is not None:
        try:
            inserted = redis_client.set(
                f"healpath:wa_replay:{digest}",
                "1",
                nx=True,
                ex=WEBHOOK_REPLAY_WINDOW_SECONDS,
            )
            return not bool(inserted)
        except Exception as exc:
            logger.warning("Redis webhook replay check failed (%s); falling back to bounded RAM cache.", type(exc).__name__)

    now = time.time()
    cutoff = now - WEBHOOK_REPLAY_WINDOW_SECONDS
    with _replay_lock:
        stale = [k for k, ts in _seen_webhook_digests.items() if ts < cutoff]
        for k in stale:
            del _seen_webhook_digests[k]
        if digest in _seen_webhook_digests:
            return True
        if len(_seen_webhook_digests) >= MAX_LOCAL_REPLAY_ENTRIES:
            oldest_key = min(_seen_webhook_digests, key=_seen_webhook_digests.get)
            del _seen_webhook_digests[oldest_key]
        _seen_webhook_digests[digest] = now
        return False


def clear_webhook_replay_cache() -> None:
    with _replay_lock:
        _seen_webhook_digests.clear()
    redis_client = rate_limiter.get_redis_client()
    if redis_client is not None and hasattr(redis_client, "scan_iter"):
        try:
            keys = list(redis_client.scan_iter(match="healpath:wa_replay:*"))
            if keys:
                redis_client.delete(*keys)
        except Exception:
            pass


@router.get("/whatsapp", dependencies=[Depends(rate_limit(scope="wa_webhook_get", max_requests=30, window_seconds=60))])
def verify_whatsapp_webhook(
    hub_mode: Optional[str] = Query(None, alias="hub.mode"),
    hub_verify_token: Optional[str] = Query(None, alias="hub.verify_token"),
    hub_challenge: Optional[str] = Query(None, alias="hub.challenge"),
):
    """Meta WhatsApp Cloud API Webhook Verification Endpoint with constant-time token check."""
    verify_token = (os.getenv("WHATSAPP_WEBHOOK_VERIFY_TOKEN") or "").strip()
    if not verify_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="WhatsApp webhook verify token is not configured.",
        )

    if (
        hub_mode == "subscribe"
        and hub_verify_token
        and hmac.compare_digest(hub_verify_token, verify_token)
    ):
        logger.info("Meta WhatsApp Webhook subscription verified successfully.")
        return PlainTextResponse(content=hub_challenge or "", status_code=status.HTTP_200_OK)

    logger.warning("Meta WhatsApp Webhook verification failed.")
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Verification token mismatch",
    )


@router.post("/whatsapp", dependencies=[Depends(rate_limit(scope="wa_webhook_post", max_requests=60, window_seconds=60))])
async def handle_whatsapp_webhook_event(
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Receives delivery receipts and incoming messages from Meta WhatsApp.
    Enforces strict payload size limit, mandatory X-Hub-Signature-256 HMAC validation,
    timestamp freshness checks, and replay prevention.
    """
    app_secret = (os.getenv("WHATSAPP_APP_SECRET") or "").strip()
    if not app_secret:
        logger.error("Rejected WhatsApp webhook event: WHATSAPP_APP_SECRET is not configured.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Webhook signature verification secret is not configured.",
        )

    body_bytes = await request.body()
    if len(body_bytes) > WEBHOOK_MAX_BODY_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Webhook payload exceeds maximum permitted size.",
        )

    signature_header = request.headers.get("X-Hub-Signature-256")
    if not signature_header or not signature_header.startswith("sha256="):
        logger.warning("Missing or malformed X-Hub-Signature-256 header on webhook.")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or malformed X-Hub-Signature-256 header",
        )

    received_sig = signature_header.split("sha256=", 1)[1].strip()
    expected_sig = hmac.new(
        app_secret.encode("utf-8"),
        msg=body_bytes,
        digestmod=hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(received_sig, expected_sig):
        logger.warning("X-Hub-Signature-256 HMAC verification failed.")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid webhook signature",
        )

    ts_header = request.headers.get("X-Webhook-Timestamp")
    if ts_header is not None:
        try:
            ts_val = float(ts_header.strip())
        except ValueError:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid X-Webhook-Timestamp header")
        if not math.isfinite(ts_val) or abs(time.time() - ts_val) > WEBHOOK_REPLAY_WINDOW_SECONDS:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Webhook timestamp outside acceptable window")

    replay_digest = hashlib.sha256(f"{received_sig}:{ts_header or ''}:".encode("utf-8") + body_bytes).hexdigest()
    if _check_and_record_replay(replay_digest):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate replayed webhook event rejected.",
        )

    try:
        payload = json.loads(body_bytes.decode("utf-8")) if body_bytes else {}
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON payload")

    result = notification_service.handle_webhook_payload(db, payload)
    log_security_audit(
        db,
        actor_type="webhook",
        actor_id=None,
        action="whatsapp_webhook_event",
        resource_type="webhook",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"status": "EVENT_RECEIVED", "processed": result}


class PhoneRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phone: Optional[str] = Field(default=None, max_length=20)
    reason: Optional[str] = Field(default="User requested opt-out", max_length=200)


@notifications_router.get("/templates")
def list_whatsapp_turn_templates():
    """Return read-only EN/HI/MR WhatsApp turn-alert webhook template previews (zero secrets)."""
    return {
        "gateway_mode": "live_meta_cloud_api" if notification_service.is_live_whatsapp() else "simulation_fallback",
        "templates": [
            notification_service.build_turn_alert_template_payload(lang=code)
            for code in ("en", "hi", "mr")
        ],
    }


@notifications_router.get("/status")
def get_notifications_status(
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only endpoint returning sanitized notification dispatch stats and logs."""
    _ = current_user
    return notification_service.get_notification_stats(db)


def _resolve_consent_target(req: PhoneRequest, actor: dict) -> tuple[str, int]:
    """Validate and resolve the target phone/identifier and actor ID for DPDP consent toggles."""
    if actor["type"] == "patient":
        patient: Patient = actor["patient"]
        target_phone = patient.phone
        if req.phone and req.phone.strip():
            try:
                requested_clean = normalize_patient_phone_or_key(req.phone)
            except OTPError as exc:
                raise HTTPException(status_code=exc.status_code, detail=exc.message)
            if requested_clean != patient.phone:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access forbidden: patients may only modify their own notification preferences.",
                )
        return target_phone, patient.id

    if not req.phone or not req.phone.strip():
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="phone is required for staff actions")
    try:
        target_phone = normalize_patient_phone_or_key(req.phone)
    except OTPError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
    return target_phone, actor["user"].id


@notifications_router.post("/opt-out")
def opt_out_patient(
    req: PhoneRequest,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Registers patient notification opt-out under DPDP Act (authenticated patient self or authorized staff)."""
    target_phone, actor_id = _resolve_consent_target(req, actor)

    notification_service.opt_out_patient(db, target_phone, req.reason or "User requested opt-out")
    log_security_audit(
        db,
        actor_type=actor["role"],
        actor_id=actor_id,
        action="notification_opt_out",
        resource_type="notification_consent",
        resource_id=mask_phone(target_phone),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"status": "success", "message": "Notification opt-out updated."}


@notifications_router.post("/opt-in")
def opt_in_patient(
    req: PhoneRequest,
    request: Request,
    actor: dict = Depends(get_current_actor),
    db: Session = Depends(get_db),
):
    """Restores patient notification consent (authenticated patient self or authorized staff)."""
    target_phone, actor_id = _resolve_consent_target(req, actor)

    notification_service.opt_in_patient(db, target_phone)
    log_security_audit(
        db,
        actor_type=actor["role"],
        actor_id=actor_id,
        action="notification_opt_in",
        resource_type="notification_consent",
        resource_id=mask_phone(target_phone),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"status": "success", "message": "Notification consent restored."}


@notifications_router.post("/{id}/retry")
def retry_failed_notification(
    id: int,
    request: Request,
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Retries dispatching a failed notification (admin or receptionist only)."""
    if current_user.role not in ["admin", "receptionist"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: admin or receptionist privileges required to retry notifications.",
        )

    retried = notification_service.retry_notification(db, id)
    if not retried:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification log not found")

    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="retry_notification",
        resource_type="notification",
        resource_id=str(retried.id),
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {
        "status": "success",
        "notification_id": retried.id,
        "delivery_status": retried.delivery_status,
        "mode": retried.status,
    }
