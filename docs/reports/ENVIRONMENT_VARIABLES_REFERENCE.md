# ENVIRONMENT VARIABLES REFERENCE — HEALPATH / SANJEEVANCARE

Complete reference of backend and frontend environment variables required for controlled staging and production configuration. **Never commit or print actual secret values.**

---

## 1. Backend Environment Variables (`backend/` / Render)

| Variable Name | Expected Format | Mandatory in Staging/Prod | Default (Dev) | Purpose & Security Notes |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | URI: `postgresql://user:pass@host:5432/db?sslmode=require` (`postgres://` normalized automatically) | **Yes** *(recommended over ephemeral SQLite)* | `sqlite:///backend/queuecare.db` | Database connection URI. Uses SQLAlchemy `QueuePool` (`pool_pre_ping=True`, `pool_recycle=300`) when PostgreSQL is configured |
| `JWT_SECRET_KEY` | Random opaque string, `>= 32` characters (base64/hex) | **Yes** | Dev fallback string | Signs HS256 JWTs. [`config.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/config.py) accepts `JWT_SECRET` or `JWT_SECRET_KEY`; generates ephemeral key if weak/unset in `ENV=production` |
| `JWT_ISSUER` | URI or identifier string (e.g. `healpath-api`) | Recommended (`healpath-api`) | `healpath-api` | Enforced `iss` claim embedded and validated on every Staff & Patient JWT |
| `JWT_AUDIENCE` | Identifier string (e.g. `healpath-clients`) | Recommended (`healpath-clients`) | `healpath-clients` | Enforced `aud` claim embedded and validated on every Staff & Patient JWT |
| `ACCESS_TOKEN_EXPIRE_HOURS` | Positive integer (e.g. `12`) | Optional | `12` | JWT expiration lifetime (`exp` claim) in hours |
| `OTP_HASH_SECRET` | Random opaque string, `>= 32` characters | **Yes** | Falls back to JWT secret | Keyed HMAC-SHA256 secret for hashing 6-digit OTP codes in `patient_otps` |
| `QR_SECRET` | Random opaque string, `>= 32` characters | Recommended | Dev fallback / ephemeral in prod | HMAC-SHA256 key for verifying signed QR passes (`checkin.py`) |
| `FRONTEND_BASE_URL` | `https://<domain>` without trailing slash (`https://sanketlinganwar-glitch.github.io/HealPath`) | **Yes** | `http://localhost:5173` | Trusted base origin for prescription PDF verification QR links and notification links |
| `CORS_ALLOWED_ORIGINS` | Comma-separated origins (`https://sanketlinganwar-glitch.github.io` or staging URL) | **Yes** | Local dev + GitHub Pages | Explicit CORS origin allowlist (`*` stripped; `allow_credentials=False`) |
| `ENV` | `development` \| `staging` \| `production` | **Yes** (`production` or `staging`) | `development` | `production` disables mock OTP fallback (`503`), disables `/api/demo/*` (`403`), disables Swagger `/docs`, and enables HSTS |
| `TWILIO_ACCOUNT_SID` | Twilio SID (`ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`) | **Yes** *(if Twilio SMS)* | Unset | Twilio Account SID for Patient OTP SMS delivery |
| `TWILIO_AUTH_TOKEN` | 32-char Twilio Auth Token | **Yes** *(if Twilio SMS)* | Unset | Twilio Auth Token |
| `TWILIO_FROM_NUMBER` | E.164 phone number (`+15551234567`) | **Yes** *(if Twilio SMS)* | Unset | Verified Twilio SMS sender number |
| `FAST2SMS_API_KEY` | Fast2SMS authorization token string | **Yes** *(if Fast2SMS instead of Twilio)* | Unset | Fast2SMS OTP delivery key (used when Twilio credentials are unset) |
| `WHATSAPP_APP_SECRET` | Meta App Secret string | **Yes** *(for WhatsApp webhook)* | Unset | Mandatory HMAC-SHA256 verification key for `X-Hub-Signature-256` on `POST /api/webhook/whatsapp` (`503` if unset) |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Secret string | **Yes** *(for webhook challenge)* | Dev fallback in non-prod | Constant-time challenge token verified on `GET /api/webhook/whatsapp` |
| `WHATSAPP_ACCESS_TOKEN` | Meta Graph API Bearer token | Optional | Unset (simulated fallback) | Outbound WhatsApp Cloud API notification token |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta numeric Phone ID string | Optional | Unset | Outbound WhatsApp Business sender ID |
| `HARDWARE_DEVICE_SECRET` | High-entropy shared secret string (`>= 24` chars) | Optional *(Yes if LED kiosks use `X-Hardware-Key`)* | Unset | Authenticates microcontroller LED `/api/hardware/display/*` calls without human staff JWT |
| `REDIS_URL` | Redis URI: `redis://...` or `rediss://user:pass@host:6379/0` | Optional *(Yes if multi-worker/distributed)* | Unset (process-local memory) | Enables distributed atomic Redis Lua rate limiting in [`rate_limit.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/rate_limit.py) |
| `RATE_LIMIT_FAIL_CLOSED` | `"true"` \| `"false"` | Optional | `"false"` | If `"true"` and `REDIS_URL` is configured but unreachable, returns `503` instead of falling back to local memory |
| `TRUSTED_HOSTS` | Comma-separated hostnames (`healpath-2.onrender.com,localhost,127.0.0.1`) | Recommended | Production domain + localhost | Hostnames accepted by `TrustedHostMiddleware` |
| `ENABLE_API_DOCS` | `"true"` \| `"false"` | Optional (`"false"` in prod) | `"false"` in prod / `"true"` in dev | Controls Swagger `/docs`, `/redoc`, and `/openapi.json` routes |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | Positive integers (e.g. `5` / `10`) | Optional | `5` / `10` | SQLAlchemy PostgreSQL `QueuePool` sizing |
| `MAX_REQUEST_BODY_BYTES` | Integer bytes (`2097152`) | Optional | `2097152` (2 MB) | HTTP request `Content-Length` limit (`413` above limit) |
| `GEMINI_API_KEY` | Google AI Studio API key (`AIza...`) | Optional | Unset (rule-based fallback) | Gemini AI symptom triage & voice assistant enhancement |
| `GEMINI_MODEL` | Model ID (`gemini-2.5-flash`) | Optional | `gemini-2.5-flash` | Gemini model selection |

---

## 2. Frontend Build Environment Variables (`frontend/` / Vite)

| Variable Name | Expected Format | Mandatory in Staging/Prod | Production Value |
| --- | --- | --- | --- |
| `VITE_BASE` | URL path prefix (`/HealPath/` or `/`) | **Yes** | `/HealPath/` |
| `VITE_API_URL` | `https://<backend-host>` (no trailing slash) | **Yes** | `https://healpath-2.onrender.com` |
| `VITE_ENABLE_DEMO_CREDENTIALS` | `"false"` or unset | Must remain **UNSET / `"false"`** | **Unset** (gates dev sandbox quick-fill out of production JS) |
