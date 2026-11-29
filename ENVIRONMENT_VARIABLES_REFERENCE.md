# ENVIRONMENT VARIABLES REFERENCE — HEALPATH / SANJEEVANCARE

Reference of all backend and frontend environment variables (no secret values included).

---

## 1. Backend Environment Variables (`backend/` / Render)

| Variable | Required in Prod | Default (Dev) | Purpose & Security Notes |
| --- | --- | --- | --- |
| `ENV` | **Yes** (`production`) | `development` | Enables fail-closed OTP SMS enforcement, HSTS, and permanent `/api/demo/*` & `force_reset` lockout |
| `PORT` | Yes (Render injects) | `8000` | Uvicorn listening port |
| `DATABASE_URL` | Recommended | Local SQLite (`healpath.db`) | SQLAlchemy database connection URI (use Render PostgreSQL in production) |
| `JWT_SECRET` | **Yes** (>= 32 chars) | Dev fallback string | Signs HS256 JWT tokens; ephemeral cryptographic key generated if unset/weak in prod |
| `JWT_ISSUER` | Optional | `healpath-api` | Expected `iss` claim in JWT tokens |
| `JWT_AUDIENCE` | Optional | `healpath-clients` | Expected `aud` claim in JWT tokens |
| `ACCESS_TOKEN_EXPIRE_HOURS` | Optional | `12` | JWT expiration lifetime in hours |
| `OTP_HASH_SECRET` | **Yes** (>= 32 chars) | Falls back to `JWT_SECRET` | Keyed HMAC-SHA256 secret for hashing OTP codes in `patient_otps` |
| `QR_SECRET` | Recommended | Dev fallback / ephemeral in prod | HMAC-SHA256 signing key for legacy QR pass verification (`checkin.py`) |
| `TWILIO_ACCOUNT_SID` | Yes (if Twilio SMS) | Unset | Twilio Account SID for Patient OTP SMS delivery |
| `TWILIO_AUTH_TOKEN` | Yes (if Twilio SMS) | Unset | Twilio Auth Token |
| `TWILIO_FROM_NUMBER` | Yes (if Twilio SMS) | Unset | Verified Twilio sender phone number |
| `FAST2SMS_API_KEY` | Yes (if Fast2SMS) | Unset | Fast2SMS API key (used if Twilio credentials are not set) |
| `WHATSAPP_APP_SECRET` | Yes (for webhooks) | Unset | Meta App Secret for mandatory `X-Hub-Signature-256` verification (`503` if unset) |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Yes (for webhook handshake) | Dev fallback in non-prod | Meta webhook GET `hub.verify_token` challenge secret |
| `WHATSAPP_ACCESS_TOKEN` | Optional (Meta WA API) | Unset | Meta Graph API bearer token for outbound WhatsApp notifications (simulation fallback if unset) |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional (Meta WA API) | Unset | Meta WhatsApp Business phone number ID |
| `HARDWARE_DEVICE_SECRET` | Optional (ESP32 kiosks) | Unset | Shared device header secret (`X-Hardware-Key`) for microcontroller LED polling |
| `FRONTEND_BASE_URL` | **Yes** | `https://sanketlinganwar-glitch.github.io/HealPath` (prod) / `http://localhost:5173` (dev) | Trusted base URL for prescription PDF verification QR codes & notification links |
| `CORS_ALLOWED_ORIGINS` | **Yes** | `https://sanketlinganwar-glitch.github.io` (prod) | Comma-separated origin allowlist (`*` stripped; `allow_credentials=False`) |
| `TRUSTED_HOSTS` | Recommended | `healpath-2.onrender.com,localhost,127.0.0.1,testserver` | Allowed `Host` header list enforced by `TrustedHostMiddleware` |
| `ENABLE_API_DOCS` | Optional | `false` (prod) / `true` (dev) | Controls `/docs`, `/redoc`, and `/openapi.json` exposure |
| `MAX_REQUEST_BODY_BYTES` | Optional | `2097152` (2 MB) | Global HTTP request `Content-Length` ceiling (`413` when exceeded) |
| `GEMINI_API_KEY` | Optional | Unset (rule-based fallback) | Google Gemini API key for AI symptom triage & assistant |
| `GEMINI_MODEL` | Optional | `gemini-2.5-flash` | Gemini model identifier (`render.yaml` / `.env`) |

---

## 2. Frontend Build Environment Variables (`frontend/` / Vite)

| Variable | Production Value | Notes |
| --- | --- | --- |
| `VITE_BASE` | `/HealPath/` | Base public path configured in GitHub Actions `.github/workflows/deploy.yml` |
| `VITE_API_URL` | `https://healpath-2.onrender.com` | Backend API origin for production builds |
| `VITE_ENABLE_DEMO_CREDENTIALS` | **UNSET** (`false`) | Must NEVER be set to `true` outside local development; gates dev sandbox patient helper buttons |
