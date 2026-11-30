# HealPath • Sanjeevan Multispecialty Hospital

**Smart Hospital OPD Appointment, Live Queue Management & Clinical Care Portal**  
Built for **Sanjeevan Multispecialty Hospital & Research Institute, Yavatmal** by **Team BuildBridge**.

- **Live Web App (GitHub Pages):** https://sanketlinganwar-glitch.github.io/HealPath/
- **Live Backend API (Render):** https://healpath-2.onrender.com

---

## Key Features

### Patient & Visitor Portal
- **OPD Appointment Booking (`/book-appointment`):** 4-step slot reservation across departments and consultants with conflict detection and digital QR booking passes.
- **Verified Consultant Directory (`/doctors-info`):** Filter 26 Sanjeevan Hospital consultants by department, duty availability (`In OPD`, `Consulting`, `Off Duty`), qualification, and MMC registration.
- **Live Queue Tracking (`/patient/lookup` & `/patient/track/:id`):** Real-time token tracking, people ahead count, and dynamic waiting-time estimates.
- **QR Entrance Check-In (`/checkin`):** Live camera scanning (`html5-qrcode`), uploaded pass decoding, or manual booking/UHID arrival verification.
- **Patient Health Wallet (`/patient/dashboard`):** Protected portal via **1-Click Google Sign-In** or **Email/SMS OTP** for UHID Health ID cards, digitally signed prescriptions (PDF export), and visit history.
- **Multilingual Support (`EN | हिंदी | मराठी`):** Full UI switching in English, Hindi, and Marathi plus an interactive AI Voice & Chat Assistant (`/voice`) powered by Google Gemini with offline clinical triage fallback.

### Hospital & Staff Portals
- **Doctor Consultation Console (`/doctor`):** Call-next workflow, consultation timer, digital prescription signing (`fpdf2` + verification QR), and duty roster toggles.
- **Reception Desk (`/reception`):** Walk-in token registration, appointment check-in, emergency priority escalation with audit logs, and live floor queue control.
- **Admin Dashboard (`/admin`):** Operational analytics, OT schedules, department heatmaps, notification delivery logs, and hardware display monitoring.
- **Lobby Queue Display TV (`/display`):** Dedicated full-screen OPD waiting board with optional trilingual voice announcements.

---

## Tech Stack

- **Frontend (`frontend/`):** React 18, Vite 5 (route-level `React.lazy` code splitting + vendor chunking), Tailwind CSS, React Router (`HashRouter`), Lucide Icons, `vite-plugin-pwa`, `html5-qrcode`, `qrcode`.
- **Backend (`backend/`):** Python, FastAPI, Uvicorn, SQLAlchemy 2, PostgreSQL (`psycopg2-binary`) / SQLite fallback, PyJWT, `google-auth`, `google-genai`, `fpdf2`, `qrcode`.
- **Deployment:** GitHub Actions → GitHub Pages (frontend SPA) & Render (FastAPI backend via `render.yaml`).

---

## Local Development

### 1. Backend (FastAPI)
```bash
cd backend
python -m venv venv
# Windows: .\venv\Scripts\activate  |  Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
cd ..
uvicorn backend.main:app --reload --port 8000
```

### 2. Frontend (React + Vite)
```bash
cd frontend
npm install
npm run dev
```

### 3. Production Build & Automated Verification
```bash
# Frontend production build
VITE_BASE=/HealPath/ npm run --prefix frontend build

# Backend automated suites (from repository root with PYTHONPATH=.)
python backend/smoke_test.py
python backend/test_qr_checkin.py
python backend/test_health_wallet.py
python backend/test_ai_assistant.py
python backend/test_queue_prediction.py
python backend/test_stage9_analytics_whatsapp.py
python backend/test_voice_assistant.py
python backend/test_security_suite.py
```

---

## Project Structure

```text
├── frontend/                 # React + Vite PWA clinical web app
│   ├── public/images/        # Hospital campus imagery & 26 studio doctor portraits
│   ├── src/
│   │   ├── api/              # Axios client & offline cache/toast layer
│   │   ├── components/       # Navbar, Footer, AIHealthAssistant, QRCodeCard, Modals
│   │   ├── context/          # AuthContext & LanguageContext (EN / HI / MR)
│   │   ├── data/             # Static fallback hospital roster & live board defaults
│   │   ├── pages/            # Lazy-loaded public & role-protected portals
│   │   └── utils/            # i18n dictionary, asset resolver, Web Speech helpers
│   └── vite.config.js        # PWA & manualChunks bundle optimization
├── backend/                  # FastAPI clinical & queue API
│   ├── routers/              # Auth, Appointments, Queue, Prescriptions, AI, Admin, QR Check-In
│   ├── services/             # OTP (Google/Email/SMS), Queue prediction, AI, Notifications
│   ├── db.py                 # SQLAlchemy engine & additive schema migrations
│   ├── models.py             # ORM schema
│   ├── seed.py               # 5 OPD departments & 26 verified hospital consultants
│   └── main.py               # FastAPI app, security headers, CORS & TrustedHost middleware
├── docs/reports/             # Archived stage, audit & QA verification reports
├── API_CONTRACT.md           # API endpoint contracts
├── render.yaml               # Render Web Service deployment configuration
└── .github/workflows/        # Automated GitHub Pages build & deployment pipeline
```

---

## Team BuildBridge

Developed by **Team BuildBridge**:
- **Sanjana Gudwar**
- **Sanket Linganwar**
- **Anand Mohod**
- **Seval Ade**
