# SECURITY ENDPOINT INVENTORY — HEALPATH / SANJEEVANCARE

Complete inventory of FastAPI backend routes after remediation on branch `security/critical-remediation`.

| Method | Full Path | Auth / Access Control | Scoping & Safeguards |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns service health only |
| `GET` | `/api/departments` | Public | Non-PII operational department summary |
| `GET` | `/api/doctors` | Public | Non-PII doctor directory & duty status |
| `GET` | `/api/display` | Public | Public lobby display board (token numbers & rooms only) |
| `POST` | `/api/auth/login` | Public (Staff credentials) | Rate limit `20/min/IP`; PBKDF2-SHA256 `hmac.compare_digest`; issues `token_type="staff"` JWT; audit logged |
| `POST` | `/api/patient/auth/otp/request` | Public | Rate limits: `15/min/IP`, `5/15min/phone`, `30s` resend cooldown; `503` in prod without SMS gateway; never returns OTP |
| `POST` | `/api/patient/auth/otp/verify` | Public (OTP required) | Rate limit `20/min/IP`; HMAC-SHA256 OTP hash check, max 5 attempts, single-use invalidation; issues `token_type="patient"` JWT |
| `POST` | `/api/patient/auth/login` | Public (OTP required) | Legacy PIN bypass removed; requires valid `otp` via `verify_patient_otp` |
| `GET` | `/api/patient/profile` | Patient JWT (`get_current_patient`) | JWT `patient_id` scoped; `403` on mismatched `?phone=`; `Cache-Control: no-store` |
| `PUT` | `/api/patient/profile` | Patient JWT (`get_current_patient`) | `ConfigDict(extra="forbid")`; allowlist (`name`, `blood_group`, `allergies`); blocks `id`/`role`/`medical_history` (`422`) |
| `GET` | `/api/patient/tokens` | Patient JWT (`get_current_patient`) | Scoped strictly to `Token.patient_id == current_patient.id` |
| `GET` | `/api/patient/appointments` | Patient JWT (`get_current_patient`) | Scoped strictly to `Appointment.patient_id == current_patient.id` |
| `GET` | `/api/patient/wallet` | Patient JWT (`get_current_patient`) | Scoped strictly to `current_patient.id`; `403` on mismatched `?phone=` |
| `POST` | `/api/prescriptions` | Staff JWT (`doctor` or `admin`) | `403` for `receptionist`; doctor cannot issue under another `doctor_id` (`403`); audit logged |
| `GET` | `/api/prescriptions/patient/my` | Actor JWT (`get_current_actor`) | Patient sees own; `receptionist` denied (`403`); doctor scoped to care relationship; admin audited |
| `GET` | `/api/prescriptions/token/{token_id}` | Actor JWT (`get_current_actor`) | Owner patient, treating doctor, or admin only (`403` for others/receptionist) |
| `GET` | `/api/prescriptions/{id}` | Actor JWT (`get_current_actor`) | Ownership & care-relationship RBAC (`403` cross-patient/unrelated doctor/receptionist) |
| `GET` | `/api/prescriptions/{id}/pdf` | Actor JWT (`get_current_actor`) | Rate limit `30/min/IP`; ownership/RBAC verified; uses `FRONTEND_BASE_URL`; `no-store`; audit logged |
| `GET` | `/api/prescriptions/verify/{verification_token}` | Public | Rate limit `40/min/IP`; zero-PII verification metadata only (no diagnosis/medicines/phone) |
| `GET` | `/api/appointments/slots` | Public | Non-PII doctor availability schedule |
| `POST` | `/api/appointments/book` | Public | Rate limit `25/min/IP`; atomic conflict check |
| `GET` | `/api/appointments/my` | Actor JWT (`get_current_actor`) | Patient scoped to `current_patient.id`; staff scoped (`doctor` restricted to `doctor_id`) |
| `GET` | `/api/appointments/search` | Staff JWT (`require_staff`) | Doctor scoped to own `doctor_id`; audit logged |
| `GET` | `/api/appointments/{id}` | Actor JWT (`get_current_actor`) | Owner patient or authorized staff (`doctor` scoped to `doctor_id`) |
| `POST` | `/api/appointments/{id}/reschedule` | Actor JWT (`get_current_actor`) | Ownership/RBAC verified + conflict/state check; audit logged |
| `POST` | `/api/appointments/{id}/cancel` | Actor JWT (`get_current_actor`) | Ownership/RBAC verified; `409 Conflict` prevents duplicate cancel; audit logged |
| `POST` | `/api/appointments/{id}/check-in` | Staff JWT (`require_staff`) | Doctor scoped to `doctor_id`; converts `booked` appointment to OPD token |
| `POST` | `/api/tokens` | Public | Rate limit `25/min/IP`; duplicate active dept check (`409`) |
| `GET` | `/api/tokens/lookup` | Public / Optional Actor | Rate limit `20/min/IP`; masks phone (`******XXXX`) and strips `symptoms` if unauthenticated |
| `GET` | `/api/tokens/secure/{secure_hash}` | Public / Optional Actor | Rate limit `40/min/IP`; unguessable QR hash; masks phone & strips `symptoms` if unauthenticated |
| `GET` | `/api/tokens/{id}` | Public / Optional Actor | Rate limit `60/min/IP`; masks phone & strips `symptoms` if unauthenticated |
| `POST` | `/api/tokens/{id}/reschedule` | Actor JWT (`get_current_actor`) | Owner patient or authorized staff only (`403` IDOR); `409` if not waiting |
| `GET` | `/api/tokens/{id}/messages` | Actor JWT or `?secure=` hash | Rejects unauth without valid constant-time `secure_hash` (`401`); owner/staff/matching QR only |
| `POST` | `/api/checkin/verify` | Public / Optional Actor | Rate limit `30/min/IP`; blocks sequential ID lookup (`403`), requires proof to restore skipped tokens, masks PII unauth |
| `POST` | `/api/checkin/self-verify` | Public / Optional Actor | Same safeguards as `/api/checkin/verify` |
| `POST` | `/api/checkin/manual-verify` | Public / Optional Actor | Same safeguards as `/api/checkin/verify` |
| `POST` | `/api/demo/reset` | Admin JWT (`require_admin`) | Permanently returns `403` in `ENV=production`; audit logged |
| `POST` | `/api/demo/simulate` | Admin JWT (`require_admin`) | Permanently returns `403` in `ENV=production`; audit logged |
| `GET` | `/api/analytics/department-heatmap` | Staff JWT (`require_staff`) | Doctors scoped to own `doctor_id` (`403` cross-doctor) |
| `GET` | `/api/analytics/consultation-velocity` | Staff JWT (`require_staff`) | Doctors scoped to own `doctor_id` (`403` cross-doctor) |
| `GET` | `/api/analytics/summary` | Staff JWT (`require_staff`) | Doctors scoped to own `doctor_id`; audit logged |
| `GET` | `/api/hardware/display/events` | Staff JWT or `X-Hardware-Key` | Rate limit `120/min/IP`; `401` unauth, `403` patient token |
| `POST` | `/api/hardware/display/ack` | Staff JWT or `X-Hardware-Key` | `401` unauth, `403` patient token |
| `POST` | `/api/hardware/display/heartbeat` | Staff JWT or `X-Hardware-Key` | `401` unauth, `403` patient token |
| `GET` | `/api/hardware/devices` | Staff JWT (`require_staff`) | Staff/admin device registry view |
| `POST` | `/api/hardware/devices/register` | Admin JWT (`require_admin`) | Admin only (`403` receptionist/doctor/patient) |
| `GET` | `/api/hardware/events/history` | Staff JWT (`require_staff`) | Staff/admin hardware history |
| `POST` | `/api/hardware/simulate-call` | Admin JWT (`require_admin`) | Admin only (`403` receptionist/doctor/patient) |
| `GET` | `/api/webhook/whatsapp` | Meta Verify Token | Rate limit `30/min/IP`; constant-time `hub.verify_token`; `503` in prod if unset |
| `POST` | `/api/webhook/whatsapp` | Mandatory Meta HMAC Signature | `503` if `WHATSAPP_APP_SECRET` unset; `401` bad/missing sig or stale timestamp; `409` replay; `413` >256KB |
| `GET` | `/api/notifications/status` | Staff JWT (`require_staff`) | Staff/admin only |
| `POST` | `/api/notifications/opt-out` | Actor JWT (`get_current_actor`) | Patient restricted to own phone (`403` cross-patient); staff allowed |
| `POST` | `/api/notifications/opt-in` | Actor JWT (`get_current_actor`) | Patient restricted to own phone (`403` cross-patient); staff allowed |
| `POST` | `/api/notifications/{id}/retry` | Staff JWT (`admin`/`receptionist`) | `403` for `doctor` or `patient` |
| `GET` | `/api/queue/prediction/{token_id}` | Public + optional `?phone=`/`secure_hash` | Rate limit `60/min/IP`; `403` on mismatched ownership param; constant-time hash compare |
| `GET` | `/api/queue/doctor-predictions/{doctor_id}` | Public | Sanitized error handling (`500` hides stack detail) |
| `GET` | `/api/queue/department-predictions/{department_id}` | Public | Sanitized error handling (`500` hides stack detail) |
| `POST` | `/api/feedback` | Public (token-linked) | Requires completed token ID without existing duplicate feedback |
| `GET` | `/api/feedback/summary` | Public / Optional Staff | Anonymizes patient names when `is_anonymous=True` |
| `POST` | `/api/ai/suggest-department`, `/api/ai/triage`, `/api/ai/conversation/reset`, `/api/chat` | Public | Safe triage & chatbot endpoints (existing behavior preserved) |
| `*` | `/api/queue`, `/api/stats`, `/api/doctors/*`, `/api/tokens/{id}/complete|skip|requeue|priority|emergency-*`, `/api/admin/*`, `/api/messages`, `/api/appointments`, `/api/ot-schedule` | Staff / Admin JWT (`staff.py`) | Existing `require_staff` / `require_admin` protections preserved |
