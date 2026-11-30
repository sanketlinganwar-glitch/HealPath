# STAGING DEPLOYMENT CHECKLIST — HEALPATH / SANJEEVANCARE

**Target Branch for Staging Testing:** `security/critical-remediation`  
**Rule:** Do **NOT** merge into `main` or promote to production until every staging item below is `PASS`.

---

## 1. Infrastructure & Database Provisioning

- [ ] **Provision Managed PostgreSQL Database** (Render PostgreSQL / Neon / Supabase) in staging region (`singapore` matching [render.yaml](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/render.yaml)).
- [ ] **Set `DATABASE_URL`** in staging backend environment variables (`postgresql://user:pass@host:5432/db?sslmode=require` or Render `postgres://...` URI; normalized automatically to `postgresql+psycopg2://`).
- [ ] **Verify Schema Initialization / Data Migration:**
  - Fresh staging DB: boot app so `Base.metadata.create_all` and non-destructive `migrate_db()` create all 17 tables cleanly.
  - Existing dataset migration: run `python backend/migrate_sqlite_to_postgres.py <STAGING_DATABASE_URL>` against synthetic/staging data (never wipe production).
- [ ] **Verify `check_db_connection()`:** Confirm `SELECT 1` succeeds over TLS and verify zero connection errors in Render logs.

---

## 2. Distributed Rate Limiting Provisioning

- [ ] **Provision Managed Redis Instance** (Render Key Value / Upstash) for staging.
- [ ] **Set `REDIS_URL`** (`rediss://...` recommended in cloud staging).
- [ ] **Set `RATE_LIMIT_FAIL_CLOSED`:** Use `"false"` during graceful fallback testing or `"true"` to enforce strict `503` fail-closed protection across multi-worker staging.
- [ ] **Verify Distributed Limiter Activation:** Confirm application startup logs `"Connected to shared Redis rate limiter backend."` and `HybridRateLimiter.status()` reports `"distributed": true, "backend": "redis"`.
- [ ] **Verify `429` + `Retry-After` Header:** Confirm rapid requests to `/api/auth/login` or OTP endpoints trigger `429` with `Retry-After` across workers.

---

## 3. Mandatory Staging Environment Variables (`render.yaml` / Service Env)

Never commit actual secret values into Git. Generate fresh random `>= 32`-character secrets for staging:

- [ ] `ENV=production` *(or `staging` — use `ENV=production` on final staging clone to verify fail-closed SMS & HSTS)*
- [ ] `JWT_SECRET_KEY` *(32+ char random string)*
- [ ] `JWT_ISSUER=healpath-api`
- [ ] `JWT_AUDIENCE=healpath-clients`
- [ ] `OTP_HASH_SECRET` *(32+ char random string)*
- [ ] `QR_SECRET` *(32+ char random string)*
- [ ] `FRONTEND_BASE_URL` *(exact staging/preview frontend origin without trailing slash)*
- [ ] `CORS_ALLOWED_ORIGINS` *(comma-separated exact origins; no `*`)*
- [ ] `TRUSTED_HOSTS` *(staging API hostname, e.g. `healpath-staging.onrender.com`)*
- [ ] `ENABLE_API_DOCS=false`
- [ ] **SMS OTP Credentials (Mandatory when testing `ENV=production` Patient OTP login):**
  - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` **OR** `FAST2SMS_API_KEY`
- [ ] **WhatsApp Webhook Secret (Mandatory for webhook POSTs):**
  - `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
- [ ] **Hardware LED Kiosk Secret (Mandatory if kiosks enabled):**
  - `HARDWARE_DEVICE_SECRET` *(>= 24 chars)*
- [ ] **Optional AI Enhancement:**
  - `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`

---

## 4. Frontend Staging Build Verification

- [ ] Set build environment variables: `VITE_API_URL=https://<staging-backend-host>` and `VITE_BASE` (e.g. `/HealPath/` or `/`).
- [ ] Confirm `VITE_ENABLE_DEMO_CREDENTIALS` is **UNSET / not `"true"`** so dev quick-fill never compiles into production bundles.
- [ ] Run `npm run --prefix frontend build` cleanly and confirm service worker + bundle build cleanly.

---

## 5. Pre-Promotion Functional & Browser Gate

- [ ] Enable Google Chrome remote debugging (`chrome://inspect/#remote-debugging`) on QA workstation.
- [ ] Execute full Desktop (`1440x900`) and Mobile (`375x812`) browser regression across all 13 workflows, language switches (`EN`/`HI`/`MR`), and unauthenticated route guards.
- [ ] Test Patient OTP delivery end-to-end with real staging SMS credentials (`TWILIO_*` or `FAST2SMS_API_KEY`).
- [ ] Test Staff password rotation (`/api/auth/change-password`), logout (`/api/auth/logout`), and account deactivation (`/api/staff/users/{id}/deactivate`) against live staging PostgreSQL.
- [ ] Confirm **zero** PII/OTPs/JWTs appear in Render server logs.

---

## 6. Sign-Off Gate

- [ ] All checklist sections verified `PASS` on staging.
- [ ] Explicit user/owner approval received before merging `security/critical-remediation` into `main`.
