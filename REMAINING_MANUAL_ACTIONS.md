# REMAINING MANUAL ACTIONS — HEALPATH / SANJEEVANCARE

Complete the following manual infrastructure, credential, and operational actions before merging `security/critical-remediation` into `main`.

---

## 1. Configure Production SMS OTP Gateway (Required for Patient Portal Login)

The backend disables mock OTP authentication permanently when `ENV=production` and returns HTTP `503` until a real SMS provider is configured in Render Dashboard (`healpath-2` -> **Environment**):

- **Option A — Twilio:**
  - Set `TWILIO_ACCOUNT_SID`
  - Set `TWILIO_AUTH_TOKEN`
  - Set `TWILIO_FROM_NUMBER` (E.164 verified Twilio SMS sender number)
- **Option B — Fast2SMS (India):**
  - Set `FAST2SMS_API_KEY` (DLT-registered Fast2SMS OTP API key)

---

## 2. Configure Render Production Security & Domain Environment Variables

In Render Dashboard -> **Environment**, verify and add (without committing secret values to Git):

1. `ENV=production`
2. `JWT_SECRET` — Replace any short secret with a cryptographic random string of **at least 32 characters** (eliminates RFC 7518 HMAC key-length warnings).
3. `OTP_HASH_SECRET` — Dedicated random 32+ char secret (distinct from `JWT_SECRET`).
4. `QR_SECRET` — Dedicated random 32+ char secret for HMAC-signed legacy QR passes.
5. `FRONTEND_BASE_URL=https://sanketlinganwar-glitch.github.io/HealPath`
6. `CORS_ALLOWED_ORIGINS=https://sanketlinganwar-glitch.github.io`
7. `TRUSTED_HOSTS=healpath-2.onrender.com,localhost,127.0.0.1`
8. `ENABLE_API_DOCS=false`
9. `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (if Meta WhatsApp webhook is enabled in production)
10. `HARDWARE_DEVICE_SECRET` (if standalone ESP32/Raspberry Pi displays poll `/api/hardware/display/*` via `X-Hardware-Key` without staff JWT login)

---

## 3. Provision Persistent Managed Database (Render PostgreSQL)

- Create a managed PostgreSQL instance on Render (or attach persistent storage) and set `DATABASE_URL` in Render Dashboard.
- Verify SQLAlchemy schema creation runs cleanly (`patient_otps` and `security_audit_logs` tables are created non-destructively on startup).
- Take a full database snapshot/backup before upgrading any production environment.

---

## 4. Rotate Default Seeded Staff Credentials & Review Local `.env`

- Immediately change default seeded staff passwords (`admin`, `reception`, `doctor1`..`doctor16`) from `admin123` / `reception123` / `doctor123` on production before sharing public URLs.
- Upgrade the local `JWT_SECRET` inside `backend/.env` to >= 32 characters if testing locally.
- Keep `VITE_ENABLE_DEMO_CREDENTIALS` unset (never enable it in GitHub Actions or production `.env.production`).

---

## 5. Git Branch Push & Pull Request Approval

Review all changes committed on `security/critical-remediation` and push when ready:

```bash
git push -u origin security/critical-remediation
```

After all Render environment variables above are configured, merge `security/critical-remediation` into `main` to deploy both Render (`healpath-2`) and GitHub Pages (`deploy.yml`).
