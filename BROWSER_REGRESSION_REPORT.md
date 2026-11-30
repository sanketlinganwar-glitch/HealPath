# BROWSER REGRESSION REPORT — HEALPATH / SANJEEVANCARE

**Branch:** `security/critical-remediation`  
**Local Servers Tested Against:** FastAPI `http://127.0.0.1:8000` (`ENV=development`, seeded synthetic SQLite) + Vite React `http://127.0.0.1:5173`  
**Overall Browser Audit Status:** **`BLOCKED`** *(Chrome remote debugging unavailable on host)*

---

## 1. Execution Environment & Blocker Detail

- **Backend Daemon (`task-5828`):** Started cleanly (`Uvicorn running on http://127.0.0.1:8000`) after seeding clean synthetic hospital data.
- **Frontend Daemon (`task-5829`):** Started cleanly (`VITE v5.4.21 ready`, `Local: http://127.0.0.1:5173/`).
- **Production Frontend Build (`npm run --prefix frontend build`):** **PASS** (`✓ 1781 modules transformed`, built in `27.55s`, PWA precache `5 entries / 1065.02 KiB`).
- **Browser Subagent (`f4ef8cf8-9914-415c-bdad-f512e1f71a67`) Result:** **BLOCKED**
  - Initial Chrome DevTools MCP call `mcp_chrome_devtools_list_pages` returned:
    ```
    Could not find DevToolsActivePort for chrome at C:\Users\Sanket\AppData\Local\Google\Chrome\User Data\DevToolsActivePort
    Cause: ENOENT: no such file or directory, open 'C:\Users\Sanket\AppData\Local\Google\Chrome\User Data\DevToolsActivePort'
    ```
  - Per strict policy, browser probing was not bypassed via curl/scripts and results were not guessed.

---

## 2. Workflow Regression Matrix

| Workflow / Check | Browser UI Status (Desktop & Mobile) | Blocking Reason / Automated Backend Cross-Check |
| --- | --- | --- |
| Homepage (`/#/`) | **BLOCKED** | Chrome DevTools MCP unavailable (`DevToolsActivePort` missing) |
| Doctor Directory (`/#/doctors-info`) | **BLOCKED** | Chrome DevTools MCP unavailable |
| Appointment Booking (`/#/book-appointment`) | **BLOCKED** | Chrome DevTools MCP unavailable *(API booking & double-booking verified `PASS` in `smoke_test`)* |
| Patient OTP Login (`/#/login` Patient tab) | **BLOCKED** | Chrome DevTools MCP unavailable *(OTP API lifecycle verified `PASS` in `test_security_suite` `test_03`–`test_04`; real SMS delivery requires external Twilio/Fast2SMS credentials)* |
| Patient Dashboard (`/#/patient/dashboard`) | **BLOCKED** | Chrome DevTools MCP unavailable *(Health wallet API & IDOR guards verified `PASS` in `test_health_wallet` & `test_05`)* |
| QR Check-In (`/#/checkin`) | **BLOCKED** | Chrome DevTools MCP unavailable *(QR check-in flows verified `PASS` in `test_qr_checkin` & `test_07`)* |
| Queue Tracking (`/#/patient/track/:id`, `/#/patient/lookup`) | **BLOCKED** | Chrome DevTools MCP unavailable *(Live queue wait prediction verified `PASS` in `test_queue_prediction`)* |
| Display Board (`/#/display` & masked identifiers) | **BLOCKED** | Chrome DevTools MCP unavailable *(Server-side name masking verified `PASS` in `test_13`)* |
| Staff Login (`/#/login` Staff tab) | **BLOCKED** | Chrome DevTools MCP unavailable *(Staff auth & active check verified `PASS` in `test_18`–`test_20`)* |
| Staff Dashboards (`/#/reception`, `/#/doctor`, `/#/admin`) | **BLOCKED** | Chrome DevTools MCP unavailable *(Queue ops, prescription issuance & analytics verified `PASS` in `smoke_test` & `test_stage9_analytics_whatsapp`)* |
| Prescription Download (Signed PDF stream) | **BLOCKED** | Chrome DevTools MCP unavailable *(Signed PDF stream & auth checks verified `PASS` in `test_health_wallet` `test_06` & `test_15`)* |
| Language Switching (`EN` / `HI` / `MR`) | **BLOCKED** | Chrome DevTools MCP unavailable *(Trilingual triage/templates verified `PASS` in `test_ai_assistant` & `test_stage9`)* |
| Voice Assistant (`/#/voice` & Floating Widget) | **BLOCKED** | Chrome DevTools MCP unavailable *(Voice intents verified `PASS` in `test_voice_assistant`)* |
| Desktop (`1440x900`) & Mobile (`375x812`) Responsive Layouts | **BLOCKED** | Chrome DevTools MCP unavailable |
| Unauthenticated Redirects (`/patient/dashboard`, `/reception`, `/doctor`, `/admin`, `/demo`) | **BLOCKED** | Chrome DevTools MCP unavailable *(Protected API endpoints reject `401` across all tested routes in `test_01` & `test_15`)* |

---

## 3. Manual Resolution to Unblock Browser Regression

1. Open Google Chrome on Windows and visit `chrome://inspect/#remote-debugging`.
2. Enable **Discover USB devices / Enable remote debugging** so Chrome writes `DevToolsActivePort`.
3. Click **Allow** if Chrome prompts for remote debugging authorization.
4. Re-invoke desktop (`~1440x900`) and mobile (`375x812`) browser regression against `http://127.0.0.1:5173/`.
