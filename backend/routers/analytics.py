from typing import Optional
from fastapi import APIRouter, Depends, Query, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.auth import require_staff, log_security_audit
from backend.db import get_db
from backend.models import User
from backend.rate_limit import get_client_ip
from backend.services.analytics_service import analytics_service

router = APIRouter(prefix="/api/analytics", tags=["Advanced Analytics"])


def _scope_doctor_access(current_user: User, doctor_id: Optional[int]) -> Optional[int]:
    """Ensure doctors only query their own individual workload analytics (block unlinked doctors)."""
    if current_user.role == "doctor":
        if not current_user.doctor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: doctor profile not linked.",
            )
        if doctor_id is not None and doctor_id != current_user.doctor_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access forbidden: doctors can only query their own workload metrics.",
            )
        return current_user.doctor_id
    return doctor_id


@router.get("/department-heatmap")
def get_department_heatmap(
    request: Request,
    range: str = Query("today", description="Time range: today, 7d, 30d, custom"),
    start_date: Optional[str] = Query(None, description="Start date YYYY-MM-DD for custom range"),
    end_date: Optional[str] = Query(None, description="End date YYYY-MM-DD for custom range"),
    department_id: Optional[int] = Query(None, description="Filter by department ID"),
    doctor_id: Optional[int] = Query(None, description="Filter by doctor ID"),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """
    Staff-only endpoint returning hourly OPD arrival, completion, and congestion heatmaps.
    """
    scoped_doctor_id = _scope_doctor_access(current_user, doctor_id)
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="read_analytics_heatmap",
        resource_type="analytics",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return analytics_service.get_department_bottleneck_heatmap(
        db=db,
        time_range=range,
        start_date=start_date,
        end_date=end_date,
        department_id=department_id,
        doctor_id=scoped_doctor_id,
    )


@router.get("/consultation-velocity")
def get_consultation_velocity(
    request: Request,
    range: str = Query("today", description="Time range: today, 7d, 30d, custom"),
    start_date: Optional[str] = Query(None, description="Start date YYYY-MM-DD for custom range"),
    end_date: Optional[str] = Query(None, description="End date YYYY-MM-DD for custom range"),
    department_id: Optional[int] = Query(None, description="Filter by department ID"),
    doctor_id: Optional[int] = Query(None, description="Filter by doctor ID"),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """
    Staff-only endpoint returning consultation velocity, durations, and workload balance.
    """
    scoped_doctor_id = _scope_doctor_access(current_user, doctor_id)
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="read_analytics_velocity",
        resource_type="analytics",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return analytics_service.get_consultation_velocity(
        db=db,
        time_range=range,
        start_date=start_date,
        end_date=end_date,
        department_id=department_id,
        doctor_id=scoped_doctor_id,
    )


@router.get("/summary")
def get_analytics_summary(
    request: Request,
    range: str = Query("today"),
    department_id: Optional[int] = Query(None),
    current_user: User = Depends(require_staff),
    db: Session = Depends(get_db),
):
    """Combined analytics summary strictly restricted to authenticated hospital staff."""
    scoped_doctor_id = _scope_doctor_access(current_user, None)
    heatmap = analytics_service.get_department_bottleneck_heatmap(
        db,
        time_range=range,
        department_id=department_id,
        doctor_id=scoped_doctor_id,
    )
    velocity = analytics_service.get_consultation_velocity(
        db,
        time_range=range,
        department_id=department_id,
        doctor_id=scoped_doctor_id,
    )
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="read_analytics_summary",
        resource_type="analytics",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return {
        "heatmap": heatmap,
        "velocity": velocity,
    }
