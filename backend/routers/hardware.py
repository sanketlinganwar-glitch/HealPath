import hmac
import os
from typing import Optional
from fastapi import APIRouter, Depends, Header, Query, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from backend.auth import (
    _decode_jwt,
    get_current_user_optional,
    require_admin,
    require_staff,
    log_security_audit,
)
import backend.config as app_config
from backend.db import get_db
from backend.models import User
from backend.rate_limit import rate_limit, get_client_ip
from backend.services.hardware_gateway import hardware_gateway

router = APIRouter(prefix="/api/hardware", tags=["Hardware Gateway"])


def require_staff_or_hardware_device(
    x_hardware_key: Optional[str] = Header(None, alias="X-Hardware-Key"),
    current_user: Optional[User] = Depends(get_current_user_optional),
    request: Request = None,
) -> str:
    """
    Allow either authenticated hospital staff JWT or a provisioned hardware device secret
    (X-Hardware-Key matches HARDWARE_DEVICE_SECRET). Rejects unauthenticated callers and patient tokens.
    """
    configured_key = (os.getenv("HARDWARE_DEVICE_SECRET") or "").strip()
    if x_hardware_key and configured_key and hmac.compare_digest(x_hardware_key.strip(), configured_key):
        return f"hardware:{get_client_ip(request) if request else 'device'}"

    if current_user is not None:
        return f"staff:{current_user.role}:{current_user.id}"

    # Distinguish valid non-staff token (patient -> 403) vs expired/invalid staff Bearer JWT (-> 401)
    auth_header = request.headers.get("authorization", "") if request else ""
    if auth_header.lower().startswith("bearer "):
        raw_tok = auth_header.split(" ", 1)[1].strip()
        try:
            claims = _decode_jwt(raw_tok)
            if claims.get("token_type") == "patient":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access forbidden: staff authentication or valid hardware device key required.",
                )
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired hardware gateway token.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: staff authentication or valid hardware device key required.",
        )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required for hardware gateway access.",
        headers={"WWW-Authenticate": "Bearer"},
    )


class AckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_id: str = Field(..., min_length=1, max_length=120)
    device_id: str = Field(..., min_length=1, max_length=50)


class HeartbeatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    device_id: str = Field(..., min_length=1, max_length=50)
    cabin_id: Optional[str] = Field(default=None, max_length=30)
    department_id: Optional[int] = None
    ip_address: Optional[str] = Field(default=None, max_length=50)
    rssi: Optional[int] = -65
    firmware_version: Optional[str] = Field(default="v1.1.0", max_length=20)


class RegisterDeviceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    device_id: str = Field(..., min_length=1, max_length=50)
    cabin_id: str = Field(..., min_length=1, max_length=30)
    department_id: Optional[int] = None
    ip_address: Optional[str] = Field(default=None, max_length=50)
    firmware_version: Optional[str] = Field(default="v1.1.0", max_length=20)


class SimulateCallRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token_number: str = Field(..., min_length=1, max_length=20)
    cabin_id: str = Field(..., min_length=1, max_length=30)
    event_type: Optional[str] = Field(default="CALL_NEXT", max_length=40)
    department_id: Optional[int] = None


@router.get("/display/events", dependencies=[Depends(rate_limit(scope="hw_poll", max_requests=120, window_seconds=60))])
def poll_display_events(
    cabin_id: Optional[str] = Query(None, description="Cabin number (e.g. 101, 102)"),
    device_id: Optional[str] = Query(None, description="Hardware display unit device ID"),
    _caller: str = Depends(require_staff_or_hardware_device),
):
    """Microcontroller/staff polling endpoint returning pending LED display events."""
    events = hardware_gateway.poll_events(cabin_id=cabin_id, device_id=device_id)
    return {
        "status": "success",
        "count": len(events),
        "events": events,
    }


@router.post("/display/ack")
def acknowledge_display_event(
    req: AckRequest,
    _caller: str = Depends(require_staff_or_hardware_device),
):
    """Acknowledge display rendering of a calling event."""
    success = hardware_gateway.acknowledge_event(req.event_id, req.device_id)
    return {
        "status": "success" if success else "not_found",
        "event_id": req.event_id,
        "acknowledged": success,
    }


@router.post("/display/heartbeat")
def device_heartbeat(
    req: HeartbeatRequest,
    _caller: str = Depends(require_staff_or_hardware_device),
    db: Session = Depends(get_db),
):
    """Device heartbeat endpoint for authorized hospital display units."""
    result = hardware_gateway.record_heartbeat(
        db=db,
        device_id=req.device_id,
        department_id=req.department_id,
        cabin_id=req.cabin_id,
        ip_address=req.ip_address,
        rssi=req.rssi,
        firmware_version=req.firmware_version,
    )
    return {"status": "success", "device": result}


@router.get("/devices")
def list_hardware_devices(
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """List registered LED calling display units (admin only; matches AdminDashboard workflow)."""
    devices = hardware_gateway.get_registered_devices(db)
    return {
        "status": "success",
        "total_devices": len(devices),
        "devices": devices,
        "transport": hardware_gateway.get_mqtt_status(),
    }


@router.post("/devices/register")
def register_hardware_device(
    req: RegisterDeviceRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Register or update a cabin display device in the hospital network (admin only)."""
    res = hardware_gateway.record_heartbeat(
        db=db,
        device_id=req.device_id,
        department_id=req.department_id,
        cabin_id=req.cabin_id,
        ip_address=req.ip_address,
        firmware_version=req.firmware_version,
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="register_hardware_device",
        resource_type="hardware",
        resource_id=req.device_id,
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {"status": "success", "device": res}


@router.get("/events/history")
def get_hardware_event_history(current_user: User = Depends(require_admin)):
    """Return the last 50 calling events dispatched to physical displays (admin only)."""
    return {
        "status": "success",
        "history": hardware_gateway.get_event_history(),
    }


@router.post("/simulate-call")
def simulate_hardware_call(
    req: SimulateCallRequest,
    request: Request,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Dispatch a simulated hardware display call event (admin only; disabled in production)."""
    if app_config.is_production():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hardware simulation endpoint is disabled in production.",
        )
    event = hardware_gateway.dispatch_display_event(
        event_type=req.event_type or "CALL_NEXT",
        token_number=req.token_number,
        cabin_id=req.cabin_id,
        department_id=req.department_id,
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="simulate_hardware_call",
        resource_type="hardware",
        resource_id=req.cabin_id,
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {
        "status": "dispatched",
        "event": event,
    }
