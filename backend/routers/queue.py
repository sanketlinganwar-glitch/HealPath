"""
HACKBYTE (HealPath / QueueCare) - Stage 6: Predictive Queue Waiting Time AI Endpoints
Provides real-time multi-factor waiting time forecasts, statistical ranges,
doctor queue clearance predictions, and department throughput analysis.
"""

import hmac
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from backend.auth import get_current_actor_optional
from backend.db import get_db
from backend.models import Token, Doctor, Department
from backend.rate_limit import rate_limit
from backend.schemas import (
    QueuePredictionResponse,
    DoctorQueuePredictionResponse,
    DepartmentQueuePredictionResponse
)
from backend.services.queue_prediction import queue_prediction_service

router = APIRouter(prefix="/api/queue", tags=["queue-prediction"])


@router.get(
    "/prediction/{token_id}",
    response_model=QueuePredictionResponse,
    dependencies=[Depends(rate_limit(scope="queue_pred", max_requests=60, window_seconds=60))],
)
def get_token_queue_prediction(
    token_id: int,
    phone: Optional[str] = Query(None, description="Optional phone validation (retained for compatibility)"),
    secure_hash: Optional[str] = Query(None, description="QR secure_hash capability proof"),
    actor: Optional[dict] = Depends(get_current_actor_optional),
    db: Session = Depends(get_db)
):
    """
    Returns AI/Baseline estimated wait time, dynamic uncertainty range [min, max],
    confidence tier, and explanation for an individual patient token.
    Enforces authenticated owner/staff JWT OR cryptographic secure_hash proof.
    """
    token = db.query(Token).filter(Token.id == token_id).first()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Token not found"
        )

    authorized = False
    if actor:
        if actor["type"] == "staff":
            authorized = True
        elif actor["type"] == "patient":
            if token.patient_id == actor["patient"].id:
                authorized = True
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Unauthorized: token does not belong to authenticated patient",
                )
    elif secure_hash and token.secure_hash:
        if hmac.compare_digest(token.secure_hash, secure_hash.strip()):
            if phone and token.patient and token.patient.phone != "".join(filter(str.isdigit, phone))[-10:]:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Unauthorized: Phone number does not match registered token",
                )
            authorized = True
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized: Invalid secure token hash",
            )

    if not authorized:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication or valid QR secure_hash is required for token prediction.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    prediction = queue_prediction_service.predict_token_waiting_time(db, token)
    return prediction


@router.get(
    "/doctor-predictions/{doctor_id}",
    response_model=DoctorQueuePredictionResponse,
    dependencies=[Depends(rate_limit(scope="queue_pred", max_requests=60, window_seconds=60))],
)
def get_doctor_queue_prediction(
    doctor_id: int,
    db: Session = Depends(get_db)
):
    """
    Returns doctor-specific queue workload, active consultation elapsed time,
    historical consultation velocity, and estimated queue clearance time.
    """
    doctor = db.query(Doctor).filter(Doctor.id == doctor_id).first()
    if not doctor:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Doctor not found"
        )

    try:
        prediction = queue_prediction_service.predict_doctor_queue(db, doctor_id)
        return prediction
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to compute doctor queue prediction"
        )


@router.get(
    "/department-predictions/{department_id}",
    response_model=DepartmentQueuePredictionResponse,
    dependencies=[Depends(rate_limit(scope="queue_pred", max_requests=60, window_seconds=60))],
)
def get_department_queue_prediction(
    department_id: int,
    db: Session = Depends(get_db)
):
    """
    Returns department-wide queue velocity, rush-hour factors,
    and estimated wait time for an incoming patient registering now.
    """
    dept = db.query(Department).filter(Department.id == department_id).first()
    if not dept:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Department not found"
        )

    try:
        prediction = queue_prediction_service.predict_department_queue(db, department_id)
        return prediction
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to compute department queue prediction"
        )
