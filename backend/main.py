import asyncio
import logging
import threading
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError

import backend.config as app_config
from backend.db import engine, Base, SessionLocal, migrate_db
from backend.seed import seed_database
from backend.routers import (
    auth,
    public,
    tokens,
    staff,
    ai,
    demo,
    appointments,
    prescriptions,
    feedback,
    queue,
    patient,
    webhook,
    analytics,
    hardware,
    checkin,
    reports,
    finance,
    alerts,
    broadcasts,
    beds,
    labs,
    pharmacy,
    insurance,
    ambulance,
    payments,
    ipd_docs,
    scheduler,
)
from backend.services.scheduler import scheduler_loop

logger = logging.getLogger("healpath.main")


def validate_security_config():
    jwt_sec = (os.getenv("JWT_SECRET") or os.getenv("JWT_SECRET_KEY") or "").strip()
    otp_sec = (os.getenv("OTP_HASH_SECRET") or "").strip()
    qr_sec = (os.getenv("QR_SECRET") or "").strip()

    for label, val in (("JWT_SECRET", jwt_sec), ("OTP_HASH_SECRET", otp_sec), ("QR_SECRET", qr_sec)):
        if not val or len(val) < 32:
            if app_config.is_production():
                logger.critical(
                    "[Security] %s missing or under 32 bytes in ENV=production; minimum 32-byte key required.",
                    label,
                )
            elif val:
                logger.warning("[Security] %s is shorter than 32 bytes; upgrade recommended.", label)
            else:
                logger.warning("[Security] %s not explicitly set; using development fallback.", label)
        else:
            logger.info("[Security] %s loaded and compliant (>=32 bytes).", label)

    gemini_key = os.getenv("GEMINI_API_KEY")
    if not gemini_key:
        logger.info("[AI Engine] GEMINI_API_KEY is unset; running in rule-based symptom triage mode.")
    else:
        logger.info("[AI Engine] Google Gemini API key configured.")


_db_initialized = False
_init_db_lock = threading.Lock()


def init_db():
    global _db_initialized
    if _db_initialized:
        return
    with _init_db_lock:
        if _db_initialized:
            return
        Base.metadata.create_all(bind=engine)
        migrate_db(engine)
        db = SessionLocal()
        try:
            seed_database(db, force_reset=False)
        finally:
            db.close()
        validate_security_config()
        _db_initialized = True


if app_config.is_production():
    app_config.assert_production_secrets()
init_db()


@asynccontextmanager
async def lifespan(app: FastAPI):
    if app_config.is_production():
        app_config.assert_production_secrets()
    init_db()
    stop_event = asyncio.Event()
    sched_task = None
    if os.getenv("DISABLE_BACKGROUND_SCHEDULER") != "1":
        sched_task = asyncio.create_task(scheduler_loop(stop_event))
    try:
        yield
    finally:
        if sched_task:
            stop_event.set()
            try:
                await asyncio.wait_for(sched_task, timeout=5)
            except Exception:
                sched_task.cancel()


app = FastAPI(
    title="HealPath 2.0 - Hospital Queue & Appointment Management API",
    description="Smart token generation, live queue tracking, appointments, digital prescriptions, and staff dashboard",
    version="2.0.0",
    lifespan=lifespan,
    docs_url="/docs" if app_config.ENABLE_API_DOCS else None,
    redoc_url="/redoc" if app_config.ENABLE_API_DOCS else None,
    openapi_url="/openapi.json" if app_config.ENABLE_API_DOCS else None,
)

_SENSITIVE_NO_STORE_PREFIXES = (
    "/api/patient/",
    "/api/prescriptions/",
    "/api/lab-reports/",
    "/api/finance/",
    "/api/alerts/",
    "/api/auth/",
    "/api/analytics/",
    "/api/staff/",
    "/api/admin/",
    "/api/notifications/",
    "/api/hardware",
    "/api/ot-schedule",
    "/api/stats",
    "/api/tokens",
    "/api/appointments",
    "/api/queue",
    "/api/checkin",
    "/api/chat",
)


def _apply_security_headers(response: JSONResponse, path: str = "") -> JSONResponse:
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=()"
    response.headers["Content-Security-Policy"] = "default-src 'self'; frame-ancestors 'none'; base-uri 'self'"
    if app_config.is_production():
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if any(path.startswith(prefix) for prefix in _SENSITIVE_NO_STORE_PREFIXES) or (
        path.startswith("/api/doctors/") and path.endswith("/current")
    ):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        response.headers["Pragma"] = "no-cache"
    return response


@app.middleware("http")
async def security_and_size_middleware(request: Request, call_next):
    path = request.url.path or ""
    # Enforce request body limit cleanly for both strict Content-Length and chunked transfers
    content_length = request.headers.get("content-length")
    if content_length is not None:
        cl_stripped = content_length.strip()
        if not cl_stripped.isascii() or not cl_stripped.isdigit():
            return _apply_security_headers(
                JSONResponse(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    content={"detail": "Invalid Content-Length header."},
                ),
                path,
            )
        if int(cl_stripped) > app_config.MAX_REQUEST_BODY_BYTES:
            return _apply_security_headers(
                JSONResponse(
                    status_code=413,
                    content={"detail": "Request payload exceeds maximum allowed size."},
                ),
                path,
            )
    elif request.method in {"POST", "PUT", "PATCH"}:
        orig_receive = request._receive
        total_bytes = 0
        body_chunks = []
        more_body = True
        disconnected = False
        while more_body:
            message = await orig_receive()
            if message.get("type") == "http.request":
                chunk = message.get("body", b"")
                total_bytes += len(chunk)
                if total_bytes > app_config.MAX_REQUEST_BODY_BYTES:
                    return _apply_security_headers(
                        JSONResponse(
                            status_code=413,
                            content={"detail": "Request payload exceeds maximum allowed size."},
                        ),
                        path,
                    )
                body_chunks.append(chunk)
                more_body = bool(message.get("more_body", False))
            else:
                disconnected = True
                break
        if disconnected:
            return _apply_security_headers(
                JSONResponse(
                    status_code=499,
                    content={"detail": "Client disconnected before request body completed."},
                ),
                path,
            )
        cached_body = b"".join(body_chunks)
        replayed = False

        async def _replay_receive():
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": cached_body, "more_body": False}
            return await orig_receive()

        request._receive = _replay_receive

    response = await call_next(request)
    return _apply_security_headers(response, path)


# Starlette middleware runs LIFO: register CORSMiddleware then TrustedHostMiddleware last
# so TrustedHostMiddleware is outermost (first) and CORS wraps body-limit responses cleanly.
app.add_middleware(
    CORSMiddleware,
    allow_origins=app_config.CORS_ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Requested-With", "X-Hardware-Key"],
)

app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=app_config.TRUSTED_HOSTS,
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    errors = exc.errors()
    msg = errors[0].get("msg", "Validation failed") if errors else "Validation failed"
    loc = errors[0].get("loc", []) if errors else []
    field_name = loc[-1] if loc else "input"
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": f"{field_name}: {msg}"},
    )


@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled internal error on %s %s: %s", request.method, request.url.path, type(exc).__name__)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Internal server error"},
    )


# Include all route modules
app.include_router(auth.router)
app.include_router(public.router)
app.include_router(tokens.router)
app.include_router(appointments.router)
app.include_router(prescriptions.router)
app.include_router(feedback.router)
app.include_router(staff.router)
app.include_router(ai.router)
app.include_router(demo.router)
app.include_router(queue.router)
app.include_router(patient.router)
app.include_router(webhook.router)
app.include_router(webhook.notifications_router)
app.include_router(analytics.router)
app.include_router(hardware.router)
app.include_router(checkin.router)
app.include_router(reports.router)
app.include_router(finance.router)
app.include_router(alerts.router)
app.include_router(broadcasts.router)
app.include_router(beds.router)
app.include_router(labs.router)
app.include_router(pharmacy.router)
app.include_router(insurance.router)
app.include_router(ambulance.router)
app.include_router(payments.router)
app.include_router(ipd_docs.router)
app.include_router(scheduler.router)

if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", 8000))
    reload = not app_config.is_production()
    uvicorn.run("backend.main:app", host="0.0.0.0", port=port, reload=reload)
