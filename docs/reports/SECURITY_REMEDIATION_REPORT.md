# SECURITY REMEDIATION REPORT — HEALPATH / SANJEEVANCARE

**Branch:** `security/critical-remediation`  
**Baseline Tag:** `baseline-pre-remediation-dcecedf` (branched from `dcecedf`)  
**Audit & Remediation Date:** 2026-11-29  
**Backend Stack:** FastAPI / Python / SQLAlchemy  
**Frontend Stack:** React / Vite (HashRouter SPA)

---

## 1. Executive Summary

A full-stack application security audit and remediation was conducted across the HealPath (SanjeevanCare) repository. Baseline reproduction testing confirmed 9 critical authentication, horizontal/vertical authorization (IDOR), destructive endpoint, webhook verification, and CORS vulnerabilities prior to remediation. All identified vulnerabilities have been remediated in code on branch `security/critical-remediation`, verified with a dedicated 12-test security regression suite alongside all 7 existing backend functional suites and the Vite production frontend build.

| Status | Scope | Notes |
| --- | --- | --- |
| **PASS** | Code Remediation & Hardening (Phases 1–7) | Auth, OTP, IDOR, RBAC, Demo lock, Analytics/Hardware, Webhook HMAC, CORS/Headers, Frontend OTP + Blob PDF |
| **PASS** | Automated Security & Regression Testing (Phase 8) | All 8 backend suites passed (`12` security tests + `7` regression suites); Vite production build passed |
| **BLOCKED** | Live Production Deployment to `main` / Render | External SMS OTP provider credentials (`TWILIO_*` or `FAST2SMS_API_KEY`), `WHATSAPP_APP_SECRET`, `HARDWARE_DEVICE_SECRET`, and managed `DATABASE_URL` require manual provisioning in Render |

---

## 2. Re-Verified Vulnerabilities & Remediations

### 2.1 Patient Authentication & OTP Lifecycle (Phase 1A / 1D)
- **Previous Risk:** `POST /api/patient/auth/login` accepted any 10-digit phone number (with optional default `pin="1234"`), bypassed credential verification, auto-created/looked up patient accounts, and minted 12-hour JWTs without verifying possession of the phone number. `backend/auth.py` lacked `iss`, `aud`, `iat`, `jti`, and `token_type` claim validation and allowed phone-claim fallback lookup in `get_current_patient`.
- **Remediation:**
  - Centralized hardened runtime configuration in [`backend/config.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/config.py): ephemeral high-entropy fallback in `ENV=production` if `JWT_SECRET` is missing/weak, strict `JWT_ISSUER`, `JWT_AUDIENCE`, `OTP_HASH_SECRET`, and `QR_SECRET`.
  - Implemented [`backend/services/otp_service.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/services/otp_service.py): `OTPProvider` interface with `TwilioOTPProvider`, `Fast2SMSOTPProvider`, and `DevMockOTPProvider` (strictly blocked when `ENV=production`, returning HTTP `503`).
  - Added [`PatientOTP`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/models.py#L299-L312) and [`SecurityAuditLog`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/models.py#L315-L326) SQLAlchemy models.
  - Enforced 6-digit `secrets.randbelow` OTPs stored only as HMAC-SHA256 digests (`otp_hash`), 300s TTL, 30s resend cooldown, 5 failed verification attempts lockout (`429`), 5 requests per 15-minute phone quota (`429`), atomic single-use invalidation (`is_used`), and zero OTP leakage in HTTP responses or logs.
  - Updated [`backend/routers/patient.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/patient.py): added `POST /api/patient/auth/otp/request` and `POST /api/patient/auth/otp/verify`; hardened `POST /api/patient/auth/login` to require verified 6-digit OTP; removed static `"1234"` bypass.
  - Updated [`backend/auth.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/auth.py) and [`backend/routers/auth.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/auth.py): embedded and validated `iss`, `aud`, `exp`, `iat`, `jti`, and `token_type` (`"patient"` vs `"staff"`), constant-time `hmac.compare_digest` in `verify_password`, removed phone fallback lookup in `get_current_patient`, and enforced HTTP `401` (unauthenticated/expired/invalid) vs `403` (role/token_type mismatch).

### 2.2 Patient PII & Profile Mass Assignment (Phase 1B / 1C)
- **Previous Risk:** `GET /api/patient/wallet`, `GET /api/patient/profile`, and `PUT /api/patient/profile` relied on unauthenticated `?phone=` query parameters, allowing trivial horizontal IDOR and arbitrary modification of `medical_history` or unexpected fields.
- **Remediation:**
  - Enforced `Depends(get_current_patient)` on `GET /api/patient/profile`, `PUT /api/patient/profile`, `GET /api/patient/wallet`, `GET /api/patient/tokens`, and `GET /api/patient/appointments`.
  - Identity is derived exclusively from the verified `patient_id` in the JWT; passing another patient's phone in query params raises HTTP `403 Forbidden`.
  - Updated [`PatientProfileUpdateRequest`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/schemas.py) with `ConfigDict(extra="forbid")`, constrained `Literal` blood groups (`A+` through `O-`), field length limits, and removal of patient-writable `medical_history` (clinical history remains read-only for patients), rejecting disallowed/unexpected fields (`id`, `role`, `medical_history`) with HTTP `422`.

### 2.3 Prescription & Clinical PDF Security (Phase 2)
- **Previous Risk:** `GET /api/prescriptions/patient/my` (dumped recent prescriptions globally when `phone` omitted), `GET /api/prescriptions/{id}`, `GET /api/prescriptions/{id}/pdf`, and `GET /api/prescriptions/token/{token_id}` had zero authentication; `/{id}/pdf` built QR verification links from the spoofable HTTP `Host` header (`localhost:5173` default).
- **Remediation:**
  - Updated [`backend/routers/prescriptions.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/prescriptions.py): removed unauthenticated global listing, enforced `Depends(get_current_actor)` on `/patient/my`, `/token/{token_id}`, `/{id}`, and `/{id}/pdf`.
  - Scoped permissions cleanly: Patients access only `rx.patient_id == current_patient.id`; Receptionists receive HTTP `403` on clinical prescription reads/writes; Doctors can only issue under their own `doctor_id` and view prescriptions for patients with whom they have an existing care/appointment/token/prescription relationship; Admins have audited oversight access.
  - Replaced untrusted `Host` header concatenation with `app_config.FRONTEND_BASE_URL` for PDF verification URLs.
  - Preserved zero-PII public verification endpoint `GET /api/prescriptions/verify/{verification_token}` with sliding-window rate limiting (`40/min/IP`).

### 2.4 Appointments, Tokens & QR Self Check-In (Phase 3)
- **Previous Risk:** `GET /api/appointments/search`, `GET /api/appointments/my`, `GET /api/appointments/{id}`, `POST /api/appointments/{id}/reschedule`, `POST /api/appointments/{id}/cancel`, `POST /api/tokens/{id}/reschedule`, and `GET /api/tokens/{id}/messages` allowed unauthenticated cross-patient reads and modifications. Unauthenticated QR check-in exposed full phone numbers, clinical symptoms, allowed sequential numeric ID guesses, and restored skipped tokens without ownership proof.
- **Remediation:**
  - Updated [`backend/routers/appointments.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/appointments.py): restricted `/search` to `require_staff` (with doctor scoping), required `get_current_actor` and ownership/role validation on `/my`, `/{id}`, `/{id}/reschedule`, and `/{id}/cancel` (preserving `409 Conflict` duplicate cancel prevention).
  - Updated [`backend/routers/tokens.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/tokens.py): required `get_current_actor` ownership/staff authorization on `POST /{id}/reschedule`, required auth or constant-time `?secure=` hash match on `GET /{id}/messages`, masked phone (`******XXXX`) and stripped `symptoms` on public unauthenticated token views, and updated `PatientResponse.validate_phone` in [`backend/schemas.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/schemas.py) to serialize masked phone outputs cleanly while keeping strict 10-digit input validation on request schemas.
  - Updated [`backend/routers/checkin.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/checkin.py): switched to `app_config.QR_SECRET`, blocked unauthenticated sequential integer `appointment_id`/`token_id` enumeration (`403`), required cryptographic `secure_hash`, verified HMAC `sig`, confirmed phone match, or staff/owner JWT before restoring skipped tokens, masked phone numbers and scrubbed `symptoms`/`notes` on public kiosk responses, and added rate limiting (`30/min/IP`).

### 2.5 Demo Reset & Production DB Protection (Phase 4)
- **Previous Risk:** `POST /api/demo/reset` and `POST /api/demo/simulate` were completely public and unconditionally wiped all clinical tables via `seed_database(force_reset=True)`.
- **Remediation:**
  - Updated [`backend/routers/demo.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/demo.py) and [`backend/seed.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/seed.py): enforced `Depends(require_admin)` in non-production environments and permanently disabled both HTTP endpoints (`403 Forbidden`) and `seed_database(force_reset=True)` (`RuntimeError`) when `is_production()` is `True`.
  - Updated [`frontend/src/pages/DemoControlsPage.jsx`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/pages/DemoControlsPage.jsx) and [`frontend/src/App.jsx`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/App.jsx) to restrict `/demo` to `admin` and show a production safeguard notice in production builds (`import.meta.env.PROD`).

### 2.6 Analytics, Hardware Gateway, Notifications & Webhooks (Phase 5)
- **Previous Risk:** All `/api/analytics/*`, `/api/hardware/*`, and `/api/notifications/*` routes were public. `POST /api/webhook/whatsapp` skipped signature verification when `WHATSAPP_APP_SECRET` was unset and lacked replay/payload-size guards.
- **Remediation:**
  - Updated [`backend/routers/analytics.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/analytics.py): enforced `require_staff` and doctor workload scoping across `/department-heatmap`, `/consultation-velocity`, and `/summary`.
  - Updated [`backend/routers/hardware.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/hardware.py): enforced `require_staff` on `/devices` and `/events/history`, `require_admin` on `/devices/register` and `/simulate-call`, and `require_staff_or_hardware_device` (`require_staff` or constant-time `X-Hardware-Key` matching `HARDWARE_DEVICE_SECRET`) on `/display/events`, `/display/ack`, and `/display/heartbeat`.
  - Updated [`backend/routers/webhook.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/webhook.py): `POST /api/webhook/whatsapp` now fails closed (`503`) if `WHATSAPP_APP_SECRET` is unset, enforces `256 KB` payload cap (`413`), mandatory HMAC-SHA256 `X-Hub-Signature-256` (`401`), `X-Webhook-Timestamp` 300s freshness (`401`), and in-memory sliding-window duplicate digest replay protection (`409`). Secured `/api/notifications/status` (`require_staff`), `/opt-out` and `/opt-in` (`get_current_actor` scoped to own phone for patients), and `/{id}/retry` (`admin`/`receptionist`).
  - Updated [`backend/services/notification.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/services/notification.py): replaced hardcoded `http://localhost:5173` and `?phone=` URL query leaks with `app_config.FRONTEND_BASE_URL` and `#/patient/dashboard` / `?secure=...`.

### 2.7 Infrastructure, CORS, Headers, Rate Limiting & Frontend Hardening (Phases 6–7)
- **Previous Risk:** Open CORS `allow_origins=["*"]` with `allow_credentials=True`, unbounded request bodies, Swagger UI enabled by default, missing CSP/HSTS/no-store headers, frontend `LoginPage.jsx` shipped default `9876543210`/`1234` and quick-fill staff passwords into production JS bundles, and `PatientDashboard.jsx` fell back to `'9876543210'` when logged out and opened PDFs without Authorization headers.
- **Remediation:**
  - Created [`backend/rate_limit.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/rate_limit.py) (`SlidingWindowRateLimiter`, IP + scope throttling returning HTTP `429` + `Retry-After`).
  - Hardened [`backend/main.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/main.py): strict `CORS_ALLOWED_ORIGINS` allowlist with `allow_credentials=False`, `TrustedHostMiddleware`, request size limit (`413`), `/docs`/`/redoc` disabled when `ENABLE_API_DOCS=false`, sanitized `500` error handler, and hardened headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `CSP`, `Permissions-Policy`, production `HSTS`, and `Cache-Control: no-store` on sensitive prefixes).
  - Updated [`frontend/src/api/client.js`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/api/client.js), [`frontend/src/context/AuthContext.jsx`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/context/AuthContext.jsx), [`frontend/src/pages/LoginPage.jsx`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/pages/LoginPage.jsx), [`frontend/src/pages/PatientDashboard.jsx`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/pages/PatientDashboard.jsx), [`frontend/src/pages/PatientTrackPage.jsx`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/pages/PatientTrackPage.jsx), and [`frontend/src/App.jsx`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/App.jsx):
    - Replaced passwordless patient login with 2-step OTP request + verify UI.
    - Gated dev quick-fill strictly behind `import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_CREDENTIALS === 'true'` and verified zero demo passwords in `frontend/dist/assets/*.js`.
    - Removed `9876543210` unauthenticated dashboard fallback and wrapped `/patient/dashboard` and `/demo` in `<ProtectedRoute>`.
    - Replaced `window.open(...)` PDF links with authenticated Axios `responseType: 'blob'` downloads (`downloadPrescriptionPdf`).

---

## 3. Non-Invasive Database Schema Additions

No destructive schema migrations were executed. Two additive tables are created automatically by SQLAlchemy `Base.metadata.create_all`:
- `patient_otps` (`PatientOTP` model) — hashed OTP verification state, TTL, attempt counters, and single-use flags.
- `security_audit_logs` (`SecurityAuditLog` model) — non-PII authentication, clinical access, check-in, and admin audit events.
