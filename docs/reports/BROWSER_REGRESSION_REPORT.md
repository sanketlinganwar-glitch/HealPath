# BROWSER REGRESSION REPORT — HEALPATH / SANJEEVANCARE

**Branch:** `main` / `security/critical-remediation`  
**Target Audited:** Live Production (`https://sanketlinganwar-glitch.github.io/HealPath/`)  
**Overall Interactive Browser Audit Status:** **`BLOCKED`** *(Chrome connected via `127.0.0.1:9222`, but required `chrome_devtools` MCP tools disabled by host tool policy)*

---

## 1. Chrome DevTools Connection & Diagnostic Findings

- **Connection Established (`407f797e-927f-4b6a-9acc-bd7d120bd780`):** After user enabled remote debugging (`chrome://inspect/#remote-debugging`) and approved the connection dialog, `mcp_chrome_devtools_list_pages` succeeded and inspected open tabs including `https://sanketlinganwar-glitch.github.io/HealPath/`.
- **Live Console `404` Defect Discovered & Remediated:**
  - Page 4 (`https://sanketlinganwar-glitch.github.io/HealPath/`) emitted console error `ID: 1`: `Failed to load resource: the server responded with a status of 404 ()`.
  - Root cause traced directly to [index.html](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/index.html#L5) (`href="/hospital-cross.svg"` bypassing `/HealPath/` subpath) and [vite.config.js](file:///c:/Users/Sanket/OneDrive/Attachments/HackByte1.0/frontend/vite.config.js) (`manifest.icons` referencing missing `pwa-192x192.png` / `pwa-512x512.png`, `includeAssets` referencing missing `favicon.ico` / `robots.txt` / `apple-touch-icon.png`, and `start_url: '/'`).
  - **Fix Applied & Verified in Build (`VITE_BASE=/HealPath/`):** Updated icon link to `./hospital-cross.svg`, aligned `start_url` / `scope` to `VITE_BASE`, and pointed `manifest.icons` to `hospital-cross.svg`. `vite build` succeeded cleanly (`15.90s`, 1781 modules, PWA precache 6 entries).
- **MCP Tool Permission Blocker Preventing Interactive Click-Through:**
  - The host `chrome_devtools` MCP session disables `new_page`, `navigate_page`, `take_snapshot`, `take_screenshot`, `evaluate_script`, `list_console_messages`, `list_network_requests`, `get_network_request`, and `wait_for`, and strips `includeSnapshot` via a pre-tool hook. Without snapshots (`uid` lookup), navigation, or script evaluation, automated click-through across routes could not execute.

---

## 2. Workflow Regression Matrix

| Workflow / Check | Browser UI Status | Notes & Verified API Cross-Checks |
| --- | --- | --- |
| Live Favicon & PWA Manifest Loading (`/HealPath/`) | **FIXED & BUILT** | Eliminated unprefixed `/hospital-cross.svg` and missing PNG icon `404`s; verified in `dist/index.html` and `dist/manifest.webmanifest` |
| Homepage (`/#/`) | **BLOCKED** | Blocked by disabled `navigate_page`/`take_snapshot`/`evaluate_script` MCP tools *(live `GET /api/departments` = 5 verified)* |
| Doctor Directory (`/#/doctors-info`) | **BLOCKED** | Blocked by MCP tool permissions *(live `GET /api/doctors` = 16 verified)* |
| Appointment Booking (`/#/book-appointment`) | **BLOCKED** | Blocked by MCP tool permissions *(live `/api/appointments/slots` verified `avail > 0` across all 16/16 doctors including Dr. Anita Desai `12/12`)* |
| Patient OTP Login & Patient Dashboard | **BLOCKED** | Blocked by MCP tool permissions & missing live SMS gateway credentials (`TWILIO_*`/`FAST2SMS_API_KEY`) *(backend auth & wallet verified `PASS` in `test_health_wallet`)* |
| QR Check-In (`/#/checkin`) | **BLOCKED** | Blocked by MCP tool permissions *(verified `PASS` in `test_qr_checkin`)* |
| Queue Tracking (`/#/patient/track/:id`, `/#/patient/lookup`) | **BLOCKED** | Blocked by MCP tool permissions *(verified `PASS` in `test_queue_prediction`)* |
| Display Board (`/#/display` & masked identifiers) | **BLOCKED** | Blocked by MCP tool permissions *(live `/api/display` verified 200 + `test_13` server masking verified)* |
| Staff Login & Dashboards (`/reception`, `/doctor`, `/admin`) | **BLOCKED** | Blocked by MCP tool permissions *(backend `login`, `logout`, `change-password`, `deactivate` verified `PASS` in `test_security_suite`)* |
| Language Switching (`EN` / `HI` / `MR`) & Voice Assistant (`/#/voice`) | **BLOCKED** | Blocked by MCP tool permissions *(backend AI/voice intents verified `PASS` in `test_ai_assistant` & `test_voice_assistant`)* |
| Desktop (`1440x900`) & Mobile (`375x812`) Layouts & Auth Redirects | **BLOCKED** | `resize_page` present, but DOM overflow measurement & redirect inspection blocked without `navigate_page` / `evaluate_script` / `take_snapshot` |

---

## 3. Next Steps to Complete Automated Browser UI Checks

1. Enable `new_page`, `navigate_page`, `take_snapshot`, `take_screenshot`, `evaluate_script`, `list_console_messages`, `list_network_requests`, and `get_network_request` on the `chrome_devtools` MCP configuration (and permit `includeSnapshot` in pre-tool hooks), then re-run browser regression against `https://sanketlinganwar-glitch.github.io/HealPath/`.
2. Alternatively, run manual user click-through on Chrome Desktop & Mobile DevTools (`375x812`) with hard refresh (`Ctrl + Shift + R`).
