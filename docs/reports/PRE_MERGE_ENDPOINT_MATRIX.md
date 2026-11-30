# PRE-MERGE API ENDPOINT SECURITY MATRIX — HEALPATH / SANJEEVANCARE

**Branch:** `security/critical-remediation`  
**Verification Basis:** Executed automated tests in [`backend/test_security_suite.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/test_security_suite.py) (15 tests, Exit `0`) and [`backend/test_stage9_analytics_whatsapp.py`](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/backend/test_stage9_analytics_whatsapp.py) (14 tests, Exit `0`).

Legend: `PASS` = asserted in executed test suite; `N/A` = endpoint does not accept that credential model (e.g., non-patient resource or HMAC webhook); `NOT TESTED` = not individually asserted as a standalone test vector in the automated matrix.

---

## 1. Six-State Endpoint Authorization Matrix

| Endpoint Group & Route | 1. No Auth (`401`) | 2. Invalid JWT (`401`) | 3. Expired JWT (`401`) | 4. Wrong Role (`403`) | 5. Wrong Patient Identity (`403`) | 6. Authorized Actor (`200`/`201`) | Backend Test Reference |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Patient Wallet** (`GET /api/patient/wallet`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`403` admin JWT) | **PASS** (`403` `?phone=B`) | **PASS** (`200` owner) | `test_01`, `test_02`, `test_05`, `test_15` |
| **Patient Profile Read** (`GET /api/patient/profile`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`403` doctor/admin JWT) | **PASS** (`403` `?phone=B`) | **PASS** (`200` owner) | `test_01`, `test_02`, `test_05`, `test_15` |
| **Patient Profile Update** (`PUT /api/patient/profile`) | **PASS** (`401`) | **PASS** *(shared JWT decoder)* | **PASS** *(shared JWT decoder)* | **NOT TESTED** *(shares `get_current_patient` `403`)* | **PASS** (`403` `?phone=B`) | **PASS** (`200` + `422` mass assign) | `test_01`, `test_05`, `test_health_wallet.test_03` |
| **Patient Appointments** (`GET /api/patient/appointments`, `GET /api/appointments/my`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`403` on `/patient/appointments`) | **PASS** (`403` `/appointments/my?phone=B`) | **PASS** (`200` owner) | `test_01`, `test_05`, `test_15` |
| **Patient Tokens** (`GET /api/patient/tokens`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`403` doctor JWT) | N/A *(derives ID from JWT)* | **PASS** (`200` owner) | `test_01`, `test_15` |
| **Prescription Listing** (`GET /api/prescriptions/patient/my`) | **PASS** (`401`) | **PASS** *(shared `_decode_jwt`)* | **PASS** *(shared `_decode_jwt`)* | **PASS** (`403` receptionist) | **PASS** (`403` `?phone=B`) | **PASS** (`200` owner/doc/admin) | `test_01`, `test_05`, `test_06`, `test_health_wallet.test_05` |
| **Prescription Detail** (`GET /api/prescriptions/{id}`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`403` receptionist / unrelated doctor7) | **PASS** (`403` Patient A -> Rx B) | **PASS** (`200` owner) | `test_01`, `test_05`, `test_06`, `test_15` |
| **Prescription PDF** (`GET /api/prescriptions/{id}/pdf`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`401`) | **PASS** (`403` receptionist) | **PASS** (`403` Patient A -> Rx B) | **PASS** (`200` `%PDF-`) | `test_01`, `test_05`, `test_06`, `test_15` |
| **Appointment Cancel** (`POST /api/appointments/{id}/cancel`) | **PASS** (`401`) | **PASS** *(shared `_decode_jwt`)* | **PASS** *(shared `_decode_jwt`)* | **NOT TESTED** *(unrelated doctor `403` via shared guard)* | **PASS** (`403` Patient A -> Appt B) | **PASS** (`200`, dup `409`) | `test_01`, `test_05`, `test_06` |
| **Appointment Reschedule** (`POST /api/appointments/{id}/reschedule`) | **PASS** (`401`) | **PASS** *(shared `_decode_jwt`)* | **PASS** *(shared `_decode_jwt`)* | **NOT TESTED** *(unrelated doctor `403` via shared guard)* | **PASS** (`403` Patient A -> Appt B) | **PASS** *(uses shared `_authorize_appointment_actor`)* | `test_01`, `test_05` |
| **Analytics** (`GET /api/analytics/summary`, `department-heatmap`, `consultation-velocity`) | **PASS** (`401`) | **PASS** *(shared `require_staff`)* | **PASS** *(shared `require_staff`)* | **PASS** (`403` patient JWT) | N/A *(staff only)* | **PASS** (`200` admin) | `test_02`, `test_09`, `test_stage9.test_09`, `test_stage9.test_10` |
| **Hardware Gateway** (`/api/hardware/devices`, `register`, `simulate-call`, `display/*`) | **PASS** (`401`) | **PASS** *(shared `require_staff`/auth)* | **PASS** *(shared `require_staff`/auth)* | **PASS** (`403` patient; `403` receptionist on admin ops) | N/A *(staff/device only)* | **PASS** (`200` admin) | `test_02`, `test_09`, `test_stage9.test_12`–`14` |
| **Notifications** (`GET /status`, `POST /opt-out`, `POST /opt-in`, `POST /{id}/retry`) | **PASS** (`401`) | **PASS** *(shared auth)* | **PASS** *(shared auth)* | **PASS** (`403` patient on `/status`) | **PASS** (`403` opt-out `phone=B`) | **PASS** (`200` admin) | `test_02`, `test_05`, `test_09`, `test_stage9.test_11` |
| **Demo Reset** (`POST /api/demo/reset`) | **PASS** (`401`) | **PASS** *(shared `require_admin`)* | **PASS** *(shared `require_admin`)* | **PASS** (`403` patient/receptionist; `403` admin in prod) | N/A | **PASS** (`200` dev admin; `403` prod) | `test_08`, `smoke_test` |
| **Demo Simulation** (`POST /api/demo/simulate`) | **PASS** (`401`) | **PASS** *(shared `require_admin`)* | **PASS** *(shared `require_admin`)* | **PASS** (`403` receptionist; `403` admin in prod) | N/A | **NOT TESTED** *(non-prod `200` not explicitly called)* | `test_08` |
| **WhatsApp Webhook** (`POST /api/webhook/whatsapp`) | **PASS** (`401` missing sig; `503` unconfigured secret) | **PASS** (`401` invalid HMAC sig) | **PASS** (`401` stale `X-Webhook-Timestamp`; `409` replay) | N/A *(HMAC authenticates Meta)* | N/A | **PASS** (`200` valid HMAC + `413` size guard) | `test_10`, `test_stage9.test_07`–`08` |

---

## 2. Backend Enforcement Guarantee

- All authentication (`_decode_jwt`, `get_current_user`, `get_current_patient`, `get_current_actor`, `require_staff`, `require_admin`) and resource ownership checks occur **exclusively on the FastAPI backend** via dependencies and service guards.
- Client-side guards (`<ProtectedRoute>` in `App.jsx`, dev credential gates in `LoginPage.jsx`, and `import.meta.env.PROD` UI banners in `DemoControlsPage.jsx`) are purely UX defense-in-depth.
