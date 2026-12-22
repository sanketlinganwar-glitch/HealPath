"""Admin endpoints for monitoring and triggering HealPath background scheduler (#16)."""

from fastapi import APIRouter, Depends

from backend.auth import require_admin
from backend.db import get_db
from backend.models import User
from backend.rate_limit import rate_limit
from backend.services.scheduler import get_scheduler_status, run_scheduler_cycle
from sqlalchemy.orm import Session

router = APIRouter(prefix="/api/admin/scheduler", tags=["scheduler"])


@router.get("/status")
def scheduler_status(current_user: User = Depends(require_admin)):
    """Return runtime status and last cycle counts for the appointment hold/reminder scheduler."""
    return get_scheduler_status()


@router.post(
    "/run",
    dependencies=[Depends(rate_limit(scope="admin_scheduler_run", max_requests=10, window_seconds=60))],
)
def scheduler_run_now(
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Trigger one idempotent maintenance cycle on demand (admin only)."""
    return run_scheduler_cycle(db_session=db)
