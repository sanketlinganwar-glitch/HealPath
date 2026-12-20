# Quarantined Legacy Express Monolith (`server.js`)

This directory holds the inactive legacy Node/Express entrypoint moved out of the repository root during **Step 4 — Legacy Cleanup & Security**.

## Why Quarantined
- Active HealPath runs on **FastAPI** (`backend/main.py`) + **React/Vite** (`frontend/`), completely isolated from legacy Express (`server.js`, `routes/`, `services/`, `socket/`, `database/`, `public/`).
- The legacy Express stack had unauthenticated admin/queue/payment/Socket.IO endpoints, self-registration as `doctor`/`receptionist`, truthy-only bearer token checks, hardcoded fallback secrets, open CORS, and DOM XSS in `public/`.
- Leaving `server.js` at the repository root with `"start": "node server.js"` in root `package.json` risked accidental execution on Node auto-detected hosts.

## Hard Guard Applied
- `legacy/express-quarantined/server.js` now exits immediately with status code `1` before importing routes, opening a port, or running `seedDatabase`.
- Root `package.json` startup/seed scripts also fail closed with status code `1` and redirect operators to the active stack.
- `.dockerignore` excludes both `server.js` (retained for legacy isolation tests) and `legacy/`.

## What Was Preserved (No Destructive Data Deletion)
- `routes/`, `services/`, `socket/`, `database/`, `public/`, `test_stage3_4.js`, and `official_consultants.json` remain untouched for reference.
- `database/medicare_store.json` remains on disk pending explicit approval to untrack and purge its `7` historical commits from Git history (`origin`: `sanketlinganwar-glitch/HealPath.git`).
- Active database `backend/queuecare.db` was never modified.

## Active HealPath Commands
- Backend: `uvicorn backend.main:app --host 0.0.0.0 --port 8000`
- Frontend: `cd frontend && npm run dev`
