# PRE-MERGE SECURITY REVIEW — HEALPATH / SANJEEVANCARE

**Review Gate:** Phase 2 — Pre-Production Security Gate  
**Branch Under Review:** `security/critical-remediation`  
**Baseline Tag:** `baseline-pre-remediation-dcecedf` (`dcecedf`)  
**Production `main`:** Untouched for backend (`dcecedf` + cherry-picked frontend slot fix `673fb92`)  
**Review Date:** 2026-11-29  
**Final Decision:** **`READY FOR PRODUCTION CONFIGURATION`** *(Code-level security checks PASS; live production deployment and runtime verification in Render remain pending external secret/SMS/PostgreSQL configuration — do not claim production security until deployed and independently verified.)*

---

## 1. Executive Gate Summary

| Audit Domain | Status | Evidence & Notes |
| --- | --- | --- |
| Task 1 — Git Diff, Secrets & Schema Safety | **PASS** | Full diff vs `baseline-pre-remediation-dcecedf` verified; zero committed credentials/secrets; additive-only ORM models (`patient_otps`, `security_audit_logs`); SQLite-guarded `migrate_db` in [`db.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/db.py#L23-L27) |
| Task 2 — Authentication, OTP & IDOR | **PASS** *(with noted arch limits)* | Hardened JWT (`iss`, `aud`, `exp`, `iat`, `jti`, `token_type`), HMAC-hashed single-use OTPs, fail-closed prod SMS (`503`), strict cross-patient `403` isolation. Architecture notes: IP rate limiter is process-local RAM; JWTs are stateless without server-side revocation table |
| Task 3 — API Endpoint Security Matrix | **PASS** | 15/15 security tests passed in [`test_security_suite.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/test_security_suite.py); 6-state matrix executed (`test_15` + route-specific suites) — details in [`PRE_MERGE_ENDPOINT_MATRIX.md`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/PRE_MERGE_ENDPOINT_MATRIX.md) |
| Task 4 — Functional Regression | **PASS** *(API/build)* / **NOT TESTED** *(post-fix browser DOM)* | All 8 backend test suites + `vite build` passed after final edit; kiosk/QR/appointments/AI/voice/analytics workflows verified via API tests |
| Task 5 — Production Config & Postgres Readiness | **BLOCKED** *(external env & Postgres driver)* | `render.yaml` & `config.py` (`JWT_SECRET`/`JWT_SECRET_KEY`) prepared; `backend/requirements.txt` lacks `psycopg2-binary` for PostgreSQL `DATABASE_URL`; external Render SMS/webhook/DB credentials unset |
| Task 6 — Production Privacy & Logging Verification | **PASS** | Fixed 2 Phase-2 audit findings: added server-side display masking in [`public.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/public.py#L17-L26) (`test_13`) and redacted raw phone numbers/names/bodies in [`notification.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/services/notification.py) logs (`test_14`) |

---

## 2. Independent Findings Fixed During Phase 2 Review

Independent line-by-line inspection during this review uncovered **4 issues** beyond Phase 1 remediation; all 4 were remediated and verified in code on `security/critical-remediation`:

1. **Public Display Board Server-Side PII Exposure (`backend/routers/public.py`):**
   - **Finding:** `GET /api/display` previously returned unmasked `patient_name` (`t.patient.name`) in JSON, relying solely on client-side masking in `DisplayBoard.jsx`.
   - **Fix:** Added `_mask_public_patient_name` in [`backend/routers/public.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/public.py#L17-L26) and covered by `test_13_public_display_board_masks_patient_names` (**PASS**).
2. **Notification Log Phone & Content Exposure (`backend/services/notification.py`):**
   - **Finding:** Logger statements (`opt_out_patient`, `opt_in_patient`, deduplication, simulated SMS/WhatsApp) logged full 10-digit phone numbers, patient names, and message text.
   - **Fix:** Masked phones with `mask_phone(...)` and removed raw names/message text from logger calls across [`backend/services/notification.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/services/notification.py), verified by `test_14_sensitive_logs_omit_otps_jwts_and_phones` (**PASS**).
3. **PostgreSQL Startup Failure in `migrate_db` (`backend/db.py`):**
   - **Finding:** `migrate_db(eng)` executed SQLite-specific `PRAGMA table_info(...)` unconditionally during `init_db()`, which would fail on PostgreSQL (`DATABASE_URL`).
   - **Fix:** Added `if eng.dialect.name != "sqlite": return` in [`backend/db.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/db.py#L23-L27), verified by `test_15` (**PASS**).
4. **Checklist Key Alias Compatibility (`backend/config.py`):**
   - **Finding:** Code read `JWT_SECRET` only, while checklists often reference `JWT_SECRET_KEY`.
   - **Fix:** Updated [`backend/config.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/config.py#L21) to accept `JWT_SECRET` or fallback `JWT_SECRET_KEY`.

---

## 3. Task 1 — Git Diff Audit Summary

Verified diff from `baseline-pre-remediation-dcecedf` (`dcecedf`) to `HEAD` on `security/critical-remediation`:
- **No unrelated features dropped:** Doctor directory (`16` doctors, `5` departments), booking wizard (plus bugfix `337ca92` for `is_available`), QR self check-in, AI triage, trilingual voice assistant, queue prediction, digital display board, and staff consoles remain intact and verified by existing test suites.
- **No auth bypasses introduced:** Removed legacy patient static-PIN `"1234"` auto-login and phone-query fallback; `DevMockOTPProvider` refuses operation when `is_production()` is `True`.
- **No secrets committed:** `.env` files remain untracked; diff scan and Vite bundle scan (`frontend/dist/assets/*.js`) found zero live secrets or hardcoded staff demo credentials (`admin123`, `reception123`, `doctor123` gated behind `import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_CREDENTIALS === 'true'`).
- **Schema safety:** Only two additive tables (`patient_otps`, `security_audit_logs`) created safely via `Base.metadata.create_all`; `seed_database(..., force_reset=True)` raises `RuntimeError` when `is_production()` is `True`.

---

## 4. Task 2 — Authentication, OTP & Distributed Rate-Limiting Analysis

| Control | Implementation Status | Multi-Worker / Restart Behavior |
| --- | --- | --- |
| Patient & Staff JWT signature (`HS256`), `exp`, `iss`, `aud`, `token_type` | **PASS** | Stateless cryptographic verification across workers |
| Strict `Patient.id` identity binding (`sub="patient:<id>"`) | **PASS** | No phone fallback; horizontal IDOR blocked (`403`) |
| Token expiration & revocation strategy | **PARTIAL / DOCUMENTED LIMIT** | Tokens include `jti` and `12h` `exp` ([`config.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/config.py#L37)); **no server-side revocation blocklist** exists yet (client logout clears `localStorage`, tokens remain valid until `exp`) |
| Per-phone OTP cooldown (`30s`), 15-min quota (`5`), max guesses (`5`), single-use (`is_used`) | **PASS** | Persisted in SQL `patient_otps` table (`PatientOTP`); works across restarts & multiple workers sharing PostgreSQL |
| Per-IP sliding-window throttling (`SlidingWindowRateLimiter`) | **PROCESS-LOCAL ONLY** | Stored in RAM (`defaultdict(deque)`) inside [`rate_limit.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/rate_limit.py); resets on restart and is **not shared across multiple workers**. `redis` is not in [`requirements.txt`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/requirements.txt), so single-worker Render (`free`/`starter` single instance) or future Redis upgrade is required for cluster-wide IP limits |

---

## 5. Task 5 & Task 6 — Production Database & Privacy Sign-Off Gaps

- **PostgreSQL Driver Gap (`BLOCKED` until resolved for Postgres):** [`backend/requirements.txt`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/requirements.txt) currently omits `psycopg2-binary` (or `psycopg[binary]`). Additionally, [`migrate_sqlite_to_postgres.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/migrate_sqlite_to_postgres.py#L37-L52) lists only the original 14 tables (omitting `patient_otps` and `security_audit_logs`) and does not reset Postgres `SERIAL` sequences after explicit-ID inserts. Render PostgreSQL connectivity itself has **NOT TESTED** against a live Postgres instance locally.
- **Privacy & Security Headers (`PASS`):** Sensitive prefixes (`/api/patient/`, `/api/prescriptions/`, `/api/auth/`, `/api/analytics/`, `/api/staff/`, `/api/admin/`) emit `Cache-Control: no-store, no-cache, must-revalidate, private`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `CSP`, `Permissions-Policy`, and production `HSTS`. Public `/api/prescriptions/verify/{token}` exposes cryptographic validity metadata without patient phone, diagnosis, or medicines.

---

## 6. Gate Decision Rationale

**Decision: `READY FOR PRODUCTION CONFIGURATION`**

- Every critical code-level vulnerability audited across Phases 1–6 is remediated and verified passing in code and tests on `security/critical-remediation`.
- Production security **cannot yet be claimed** because this branch has not been deployed or independently smoke-tested against Render production, and external Render configuration (SMS OTP gateway, secrets, CORS origins, PostgreSQL driver/URL, staff password rotation) remains incomplete. Complete [`PRODUCTION_DEPLOYMENT_CHECKLIST.md`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/PRODUCTION_DEPLOYMENT_CHECKLIST.md) before merging into `main`.
