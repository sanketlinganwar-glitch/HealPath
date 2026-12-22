# Quarantined Legacy Express Monolith (`S9` Complete)

This directory holds the inactive legacy Node/Express stack moved out of the repository root during **Step 4** (`server.js`) and **S9 — Architecture & Legacy Cleanup** (`routes/`, `services/`, `socket/`, `public/`, `utils/`, `test_stage3_4.js`, `official_consultants.json`, and tracked `database/` JS/SQL files).

## Why Quarantined
- Active HealPath runs exclusively on **FastAPI** (`backend/main.py`) + **React/Vite** (`frontend/`).
- Leaving legacy Express code at the repository root risked accidental execution, static-file confusion, and misleading security-scanner alerts.
- `legacy/express-quarantined/server.js` and root `package.json` scripts fail closed with exit code `1`.
- `.dockerignore` excludes `legacy/` plus all original legacy folder names as defense-in-depth.

## Preserved Without Data Loss
- All files were relocated with `git mv` (full Git history preserved; zero destructive deletion).
- Gitignored `database/medicare_store.json` remains untouched on local disk (excluded from Git tracking since `14e696e`).
- Active database `backend/queuecare.db` was never modified.

## Active HealPath Commands
- Backend: `uvicorn backend.main:app --host 0.0.0.0 --port 8000`
- Frontend: `cd frontend && npm run dev`
