# PRODUCTION DEPLOYMENT CHECKLIST — HEALPATH / SANJEEVANCARE

**Target Branch:** `security/critical-remediation` -> (future PR to `main`)  
**Current Gate Status:** **`READY FOR PRODUCTION CONFIGURATION`** *(Pre-Deploy Items Below Required Before Production Sign-Off)*

---

## 1. Mandatory Production Environment Variables & Secrets Checklist

Verify all variables in Render Dashboard (`healpath-2` -> **Environment**). Never commit plaintext secret values into Git.

| Variable | Code Support Status | Action Required in Render / Repo | Current Status |
| --- | --- | --- | --- |
| `ENV=production` | **PASS** ([`render.yaml`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/render.yaml)) | Keep `production` | **PASS** *(config)* |
| `JWT_SECRET_KEY` / `JWT_SECRET` | **PASS** ([`config.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/config.py#L21) supports both) | Ensure value in Render is `>= 32` random characters (`generateValue: true` in `render.yaml`) | **BLOCKED** *(verify >=32 chars in Render Dashboard)* |
| `JWT_ISSUER` | **PASS** (default `healpath-api`) | Set explicitly or accept `healpath-api` | **PASS** *(config)* |
| `JWT_AUDIENCE` | **PASS** (default `healpath-clients`) | Set explicitly or accept `healpath-clients` | **PASS** *(config)* |
| `OTP_HASH_SECRET` | **PASS** (`render.yaml`) | Set distinct `>= 32` char random secret in Render | **BLOCKED** *(manual/blueprint sync)* |
| `QR_SECRET` | **PASS** (`render.yaml`) | Set distinct `>= 32` char random secret in Render | **BLOCKED** *(manual/blueprint sync)* |
| `FRONTEND_BASE_URL` | **PASS** (`render.yaml`) | Confirm `https://sanketlinganwar-glitch.github.io/HealPath` | **PASS** *(in `render.yaml`)* |
| `CORS_ALLOWED_ORIGINS` | **PASS** (`render.yaml`) | Confirm `https://sanketlinganwar-glitch.github.io` | **PASS** *(in `render.yaml`)* |
| `TRUSTED_HOSTS` | **PASS** (`render.yaml`) | Confirm `healpath-2.onrender.com,localhost,127.0.0.1` | **PASS** *(in `render.yaml`)* |
| `ENABLE_API_DOCS=false` | **PASS** (`render.yaml`) | Confirm `false` in production so `/docs` & `/openapi.json` stay disabled | **PASS** *(in `render.yaml`)* |
| SMS OTP Credentials (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` OR `FAST2SMS_API_KEY`) | **PASS** ([`otp_service.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/services/otp_service.py)) | **REQUIRED:** Provision external SMS gateway credentials on Render before deploy (otherwise `/api/patient/auth/otp/request` returns `503`) | **BLOCKED** *(external credentials unset)* |
| `WHATSAPP_APP_SECRET` (+ `WHATSAPP_WEBHOOK_VERIFY_TOKEN`) | **PASS** ([`webhook.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/webhook.py)) | Set Meta App Secret if WhatsApp inbound webhooks are used (`503` if unset) | **BLOCKED** *(external secret unset)* |
| `HARDWARE_DEVICE_SECRET` | **PASS** ([`hardware.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/hardware.py)) | Set shared secret header key (`X-Hardware-Key`) if standalone LED display devices poll hardware routes | **BLOCKED** *(optional if hardware kiosks deployed)* |
| `DATABASE_URL` & Postgres Driver | **PARTIAL / BLOCKED FOR POSTGRES** | 1) Provision Render Managed PostgreSQL URI.<br>2) **Add `psycopg2-binary>=2.9.9` to [`backend/requirements.txt`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/requirements.txt)** before switching `DATABASE_URL` to PostgreSQL (driver currently missing).<br>3) Notice [`db.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/db.py#L23-L27) safely skips SQLite `PRAGMA` on PostgreSQL (`test_15`), but live PostgreSQL connectivity is **NOT TESTED** locally. | **BLOCKED / NOT TESTED** |
| Shared Rate-Limiter Backend (`REDIS_URL` / multi-worker note) | **ARCH LIMITATION DOCUMENTED** | Current [`rate_limit.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/rate_limit.py) uses in-memory process-local buckets (does not share IP bursts across multiple workers or restarts; `redis` not in `requirements.txt`). Keep single-worker free tier OR add Redis-backed limiter prior to multi-worker horizontal scaling. Per-phone OTP limits/lockouts/reuse are DB-persisted in `patient_otps`. | **DOCUMENTED LIMITATION** |

---

## 2. Database Migration & Data Safety Audit

- **No destructive migrations present:** Diff introduces zero `DROP TABLE`, zero `TRUNCATE`, zero destructive `ALTER` statements.
- **`seed_database(..., force_reset=True)` locked:** Blocked at both API (`demo.py` returns `403` when `is_production()`) and DAL layer (`seed.py` raises `RuntimeError`).
- **One-time SQLite -> Postgres Script Note:** [`backend/migrate_sqlite_to_postgres.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/migrate_sqlite_to_postgres.py) was verified non-destructive (`ON CONFLICT DO NOTHING`), but if moving legacy SQLite data to PostgreSQL, reset PostgreSQL `SERIAL` sequences afterward and note that `patient_otps` / `security_audit_logs` tables are created fresh by `Base.metadata.create_all`.

---

## 3. Pre-Go-Live Verification Steps (After Merge to `main`)

1. Backup current production database snapshot (if persisting prior records).
2. Confirm default seeded passwords (`admin123`, `reception123`, `doctor123`) are rotated in DB.
3. Merge `security/critical-remediation` -> `main` (and verify Render + GitHub Pages deploy completion).
4. Execute **live post-deploy verification** against `https://healpath-2.onrender.com` and `https://sanketlinganwar-glitch.github.io/HealPath/`:
   - Verify `GET /api/health` -> `200`, `GET /docs` -> `404`
   - Verify `GET /api/patient/wallet` (unauthenticated) -> `401`
   - Verify `POST /api/demo/reset` (unauthenticated or admin) -> `401` / `403`
   - Verify `GET /api/display` masks patient names
   - Complete 1 real Patient OTP SMS login, Prescription PDF download, Appointment booking, and QR self-check-in flow in a live browser.
