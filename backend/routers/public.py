import asyncio
import time
from datetime import date
from typing import Optional, List
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy.orm import Session

from backend.config import get_hospital_today
from backend.db import check_db_connection, get_db
from backend.rate_limit import rate_limiter
from backend.models import Department, Doctor, Token
from backend.schemas import DepartmentResponse, DoctorResponse, DisplayResponse, DisplayDepartment, DisplayServing
from backend.services.realtime import event_bus
from backend.services.queue import (
    get_avg_consult_minutes,
    get_active_doctors_count,
    get_waiting_queue_tokens,
    get_doctor_runtime_status,
)

router = APIRouter(prefix="/api", tags=["public"])


def _mask_public_patient_name(name: Optional[str]) -> Optional[str]:
    """Mask patient names server-side before returning public lobby display payloads."""
    if not name or not name.strip():
        return None
    parts = name.strip().split()
    if len(parts) == 1:
        token = parts[0]
        return f"{token[:2]}***" if len(token) > 2 else f"{token[0]}*"
    return f"{parts[0]} {parts[-1][0]}***"

@router.get("/health")
def health_check():
    """Health check endpoint verifying live database and rate-limiter backend connectivity."""
    db_ok, dialect = check_db_connection()
    rl_status = rate_limiter.status()
    redis_state = (
        "connected"
        if rl_status["redis_connected"]
        else ("unavailable" if rl_status["redis_configured"] else "unconfigured")
    )
    if not db_ok:
        return JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "database": "unreachable",
                "dialect": dialect,
                "redis": redis_state,
                "rate_limiter": rl_status,
            },
        )
    return {
        "status": "ok",
        "database": "connected",
        "dialect": dialect,
        "redis": redis_state,
        "rate_limiter": rl_status,
    }

@router.get("/departments", response_model=List[DepartmentResponse])
def get_departments(db: Session = Depends(get_db)):
    """List all hospital departments with today's active queue statistics."""
    today = get_hospital_today()
    departments = db.query(Department).all()
    result = []
    for dept in departments:
        waiting_count = db.query(Token).filter(
            Token.department_id == dept.id,
            Token.token_date == today,
            Token.status == "waiting"
        ).count()
        in_progress_count = db.query(Token).filter(
            Token.department_id == dept.id,
            Token.token_date == today,
            Token.status == "in_progress"
        ).count()
        active_docs = get_active_doctors_count(db, dept.id)
        avg_consult = get_avg_consult_minutes(db, dept.id)
        est_wait = round((waiting_count * avg_consult) / max(active_docs, 1)) if waiting_count > 0 else 0

        result.append({
            "id": dept.id,
            "name": dept.name,
            "code": dept.code,
            "waiting_count": waiting_count,
            "in_progress_count": in_progress_count,
            "active_doctors": active_docs,
            "avg_consult_min": avg_consult,
            "est_wait_min": est_wait,
        })
    return result

@router.get("/doctors", response_model=List[DoctorResponse])
def get_doctors(
    department_id: Optional[int] = Query(None, description="Filter by department ID"),
    db: Session = Depends(get_db)
):
    """List doctors with runtime status (available, busy, off)."""
    query = db.query(Doctor)
    if department_id:
        query = query.filter(Doctor.department_id == department_id)
    doctors = query.all()

    result = []
    for doc in doctors:
        rt_status = get_doctor_runtime_status(db, doc)
        result.append({
            "id": doc.id,
            "name": doc.name,
            "department_id": doc.department_id,
            "department_name": doc.department.name if doc.department else "",
            "specialization": doc.specialization,
            "room": doc.room,
            "status": rt_status,
            "duty_status": getattr(doc, "duty_status", "available"),
            "shift_start": getattr(doc, "shift_start", "09:00"),
            "shift_end": getattr(doc, "shift_end", "17:00"),
            "break_start": getattr(doc, "break_start", "13:00"),
            "break_end": getattr(doc, "break_end", "14:00"),
            "registration_number": getattr(doc, "registration_number", None),
            "qualification": getattr(doc, "qualification", None),
            "image_url": getattr(doc, "image_url", None),
        })
    return result

@router.get("/display", response_model=DisplayResponse)
def get_display_board(
    department_id: Optional[int] = Query(None, description="Optional department filter"),
    db: Session = Depends(get_db)
):
    """Full-screen digital display board data for waiting areas (today's active queue)."""
    today = get_hospital_today()
    dept_query = db.query(Department)
    if department_id:
        dept_query = dept_query.filter(Department.id == department_id)
    departments = dept_query.all()

    dept_displays = []
    total_waiting = 0
    total_in_progress = 0
    total_completed = 0
    total_active_docs = 0
    weighted_wait_sum = 0
    for dept in departments:
        # Currently in-progress consultations
        in_progress_tokens = db.query(Token).filter(
            Token.department_id == dept.id,
            Token.token_date == today,
            Token.status == "in_progress"
        ).all()

        now_serving = []
        for t in in_progress_tokens:
            now_serving.append({
                "token_number": t.token_number,
                "doctor_name": t.doctor.name if t.doctor else "Doctor",
                "room": t.doctor.room if t.doctor else "Consultation Room",
                "patient_name": _mask_public_patient_name(t.patient.name) if t.patient else None,
            })

        # Next waiting tokens
        waiting_tokens = get_waiting_queue_tokens(db, dept.id, target_date=today)
        next_up = [t.token_number for t in waiting_tokens[:5]]
        waiting_count = len(waiting_tokens)

        # Today's completed consultations count per department (non-PII telemetry)
        completed_count = db.query(Token).filter(
            Token.department_id == dept.id,
            Token.token_date == today,
            Token.status == "completed",
        ).count()

        active_docs = get_active_doctors_count(db, dept.id)
        avg_consult = get_avg_consult_minutes(db, dept.id)
        est_wait = round((waiting_count * avg_consult) / max(active_docs, 1)) if waiting_count > 0 else 0
        range_min = [max(0, int(round(est_wait * 0.8))), int(round(est_wait * 1.25 + 2))] if est_wait > 0 else [0, 0]

        total_waiting += waiting_count
        total_in_progress += len(now_serving)
        total_completed += completed_count
        total_active_docs += active_docs
        weighted_wait_sum += est_wait * waiting_count

        dept_displays.append({
            "department_id": dept.id,
            "department_name": dept.name,
            "now_serving": now_serving,
            "next_up": next_up,
            "waiting_count": waiting_count,
            "completed_count": completed_count,
            "active_doctors_count": active_docs,
            "est_wait_min": est_wait,
            "wait_time_range_min": range_min,
            "prediction_mode": "BASELINE",
        })

    avg_wait_overall = round(weighted_wait_sum / total_waiting) if total_waiting > 0 else 0
    return {
        "departments": dept_displays,
        "daily_stats": {
            "date": today.isoformat(),
            "total_tokens": total_waiting + total_in_progress + total_completed,
            "waiting_total": total_waiting,
            "in_progress_total": total_in_progress,
            "completed_total": total_completed,
            "active_doctors_total": total_active_docs,
            "avg_wait_min": avg_wait_overall,
        },
    }


@router.get("/events/display")
async def stream_display_events(
    request: Request,
    max_seconds: int = Query(110, ge=5, le=300),
):
    """Server-Sent Events (SSE) stream pushing non-PII queue & broadcast invalidation signals."""
    sub = event_bus.subscribe()
    if sub is None:
        return JSONResponse(
            status_code=503,
            content={"detail": "Real-time stream capacity reached; use polling fallback."},
        )
    _, queue = sub

    async def event_generator():
        started = time.monotonic()
        try:
            yield "retry: 3000\nevent: ready\ndata: {\"ok\":true}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                elapsed = time.monotonic() - started
                if elapsed >= max_seconds:
                    yield "event: rotate\ndata: {\"reconnect\":true}\n\n"
                    break
                wait_slice = min(15.0, max(0.5, max_seconds - elapsed))
                try:
                    event_name, encoded = await asyncio.wait_for(queue.get(), timeout=wait_slice)
                    yield f"event: {event_name}\ndata: {encoded}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            event_bus.unsubscribe(sub)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
