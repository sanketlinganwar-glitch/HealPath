import logging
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
)

logger = logging.getLogger("healpath.main")


def validate_security_config():
    jwt_sec = os.getenv("JWT_SECRET")
    if not jwt_sec or len(jwt_sec.strip()) < 16:
        if app_config.is_production():
            logger.critical("[Security] JWT_SECRET missing or short in production; ephemeral secret generated.")
        else:
            logger.warning("[Security] JWT_SECRET not configured; using development secret fallback.")
    else:
        logger.info("[Security] JWT_SECRET loaded and active.")

    gemini_key = os.getenv("GEMINI_API_KEY")
    if not gemini_key:
        logger.info("[AI Engine] GEMINI_API_KEY is unset; running in rule-based symptom triage mode.")
    else:
        logger.info("[AI Engine] Google Gemini API key configured.")


_db_initialized = False


def init_db():
    global _db_initialized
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


init_db()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="HealPath 2.0 - Hospital Queue & Appointment Management API",
    description="Smart token generation, live queue tracking, appointments, digital prescriptions, and staff dashboard",
    version="2.0.0",
    lifespan=lifespan,
    docs_url="/docs" if app_config.ENABLE_API_DOCS else None,
    redoc_url="/redoc" if app_config.ENABLE_API_DOCS else None,
    openapi_url="/openapi.json" if app_config.ENABLE_API_DOCS else None,
)

# Restrict trusted Host headers to approved domains
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=app_config.TRUSTED_HOSTS,
)

# Hardened CORS configuration - explicit allowlist, Bearer token model (no wildcard with credentials)
app.add_middleware(
    CORSMiddleware,
    allow_origins=app_config.CORS_ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Requested-With", "X-Hardware-Key"],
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
)


@app.middleware("http")
async def security_and_size_middleware(request: Request, call_next):
    # Enforce request body limit before endpoint body buffering
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > app_config.MAX_REQUEST_BODY_BYTES:
                return JSONResponse(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    content={"detail": "Request payload exceeds maximum allowed size."},
                )
        except ValueError:
            pass

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=()"
    response.headers["Content-Security-Policy"] = "default-src 'self'; frame-ancestors 'none'; base-uri 'self'"
    if app_config.is_production():
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

    path = request.url.path or ""
    if any(path.startswith(prefix) for prefix in _SENSITIVE_NO_STORE_PREFIXES):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        response.headers["Pragma"] = "no-cache"

    return response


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

if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", 8000))
    reload = not app_config.is_production()
    uvicorn.run("backend.main:app", host="0.0.0.0", port=port, reload=reload)
