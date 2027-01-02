from typing import Optional
from fastapi import APIRouter, Depends, Query, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from backend.auth import require_staff, require_clinical_staff, require_admin, log_security_audit
from backend.db import get_db
from backend.models import User
from backend.rate_limit import get_client_ip
from backend.services.analytics_service import analytics_service
from backend.services.sla_analytics import build_sla_dashboard, render_sla_csv, render_sla_pdf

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


@router.get("/sla-dashboard")
def get_sla_dashboard(
    request: Request,
    range: str = Query("today", pattern="^(today|7d|30d)$"),
    target_sla_min: int = Query(15, ge=5, le=120),
    current_user: User = Depends(require_clinical_staff),
    db: Session = Depends(get_db),
):
    """Clinical-staff Queue SLA dashboard: hourly OPD load, avg wait vs SLA, no-show rate, top departments."""
    scoped_doctor_id = _scope_doctor_access(current_user, None)
    data = build_sla_dashboard(db, time_range=range, target_sla_min=target_sla_min, doctor_id=scoped_doctor_id)
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="read_sla_dashboard",
        resource_type="analytics",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return data


@router.get("/sla-export/csv")
def export_sla_csv(
    request: Request,
    range: str = Query("today", pattern="^(today|7d|30d)$"),
    target_sla_min: int = Query(15, ge=5, le=120),
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only CSV export of daily hospital OPD & Queue SLA summary."""
    data = build_sla_dashboard(db, time_range=range, target_sla_min=target_sla_min)
    csv_text = render_sla_csv(data)
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="export_sla_csv",
        resource_type="analytics",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return Response(
        content=csv_text.encode("utf-8-sig"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="HealPath_SLA_Summary_{data["end_date"]}.csv"',
            "Cache-Control": "no-cache, no-store, must-revalidate",
        },
    )


@router.get("/sla-export/pdf")
def export_sla_pdf(
    request: Request,
    range: str = Query("today", pattern="^(today|7d|30d)$"),
    target_sla_min: int = Query(15, ge=5, le=120),
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin-only A4 PDF export of daily hospital OPD & Queue SLA summary."""
    data = build_sla_dashboard(db, time_range=range, target_sla_min=target_sla_min)
    pdf_bytes = render_sla_pdf(data)
    log_security_audit(
        db,
        actor_type=current_user.role,
        actor_id=current_user.id,
        action="export_sla_pdf",
        resource_type="analytics",
        outcome="success",
        ip_address=get_client_ip(request),
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="HealPath_SLA_Summary_{data["end_date"]}.pdf"',
            "Cache-Control": "no-cache, no-store, must-revalidate",
        },
    )
