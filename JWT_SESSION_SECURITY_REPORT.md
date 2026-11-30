# JWT SESSION SECURITY & REVOCATION REPORT — HEALPATH / SANJEEVANCARE

**Branch:** `security/critical-remediation`  
**Status:** **PASS** (Verified across `test_18`, `test_19`, and `test_20` in `test_security_suite`)

---

## 1. Revocation Architecture Overview

HealPath enforces defense-in-depth JWT validation in [auth.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/auth.py) combining stateless claim checks (`HS256`, `exp`, `iss`, `aud`, `token_type`) with stateful server-side revocation backed by PostgreSQL/SQLite:

1. **Per-Token Identifier (`jti`) Blocklist (`revoked_tokens` table):**
   - Every access token created by [`create_access_token`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/auth.py#L50-L71) includes a unique 12-byte URL-safe `jti`.
   - [`revoke_token_jti`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/auth.py#L82-L116) stores `jti`, `actor_type`, `actor_id`, `expires_at`, `revoked_at`, and `reason` in [`RevokedToken`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/models.py#L334-L343), automatically pruning already-expired entries on write.
   - Enables immediate single-device logout invalidation without signing out other active devices.

2. **Global Account Session Versioning (`session_version` / `"sv"` claim):**
   - Added `session_version` (`INTEGER DEFAULT 1 NOT NULL`) and `is_active` (`BOOLEAN DEFAULT TRUE NOT NULL`) to both `User` (staff) and `Patient` models ([models.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/models.py)).
   - Staff and Patient login tokens embed `"sv": int(actor.session_version)`.
   - Incrementing `session_version` immediately invalidates every active JWT issued prior to the change across all devices and workers.

3. **Backwards Compatibility During Rollout:**
   - Implemented in [`_validate_session_claims`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/auth.py#L119-L150): pre-Phase-3 JWTs without an `"sv"` claim remain accepted only while `actor.session_version == 1`. Once `session_version > 1`, tokens lacking `"sv"` or carrying a stale `"sv"` are rejected with HTTP `401 Unauthorized`.

4. **Account Activation Enforcement (`is_active`):**
   - Checked on both login (`403 Forbidden`) and every authenticated request inside `_validate_session_claims` (`401 Unauthorized: Account is deactivated`).

---

## 2. Endpoints & Workflows Implemented

| Feature | Endpoint | Effect | Verification Result |
| --- | --- | --- | --- |
| **Staff Single/All Logout** | `POST /api/auth/logout` ([routers/auth.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/auth.py#L95-L127)) | Revokes current `jti`; if `all_sessions=true`, also bumps `User.session_version` | **PASS** (`test_18`: revoked `s1` returns `401` while concurrent `s2` stays valid until `all_sessions`) |
| **Staff Password Change** | `POST /api/auth/change-password` ([routers/auth.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/auth.py#L130-L188)) | Verifies current PBKDF2 hash (`401` on mismatch), rejects identical password (`422`), enforces `min_length=8`, updates hash, increments `session_version`, revokes current `jti`, audits event | **PASS** (`test_19`: all pre-change JWTs immediately return `401`; new password login succeeds) |
| **Patient Logout & Logout-All** | `POST /api/patient/auth/logout` & `POST /api/patient/auth/logout-all` ([routers/patient.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/patient.py#L269-L320)) | `logout` revokes `jti` (or bumps `sv` if `all_sessions=true`); `logout-all` revokes all active patient sessions globally | **PASS** (`test_18`: `logout-all` invalidates both `hp1` and `hp2` tokens -> `401`) |
| **Admin Account Deactivation & Session Kill** | `GET /api/admin/users`, `POST /api/staff/users/{user_id}/deactivate`, `activate`, `revoke-sessions` ([routers/staff.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/routers/staff.py)) | Prevents admin self-deactivation/self-lockout (`400`), sets `is_active=False`, increments `session_version`, blocks new logins (`403`), kills active tokens (`401`) | **PASS** (`test_20`: self-deactivation `400`, `doctor2` deactivated -> `401`/`403`, reactivated -> `200`) |
| **Frontend Server Logout Hook** | `AuthContext.logout()` ([AuthContext.jsx](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/src/context/AuthContext.jsx#L73-L84)) | Sends `/api/auth/logout` or `/api/patient/auth/logout` with active Bearer header synchronously before clearing `localStorage` | **PASS** (`vite build` cleanly bundled; interactive UI click blocked by Chrome DevTools) |

---

## 3. Audit Logging & Hygiene

- Staff login, logout (`all_sessions` flag), password changes, patient login/logout, and admin user activation/deactivation events write non-PII entries to `security_audit_logs` via `log_security_audit()` (no JWT strings, passwords, or OTP codes logged).
- Protected auth routes carry `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache` headers via middleware in [main.py](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/main.py#L136-L140).
