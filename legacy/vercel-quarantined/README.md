# Quarantined Vercel Serverless Config (`S9`)

`vercel.json` and `api/index.py` were relocated here from the repository root with `git mv` because:
1. Active HealPath deploys **frontend to GitHub Pages** (`.github/workflows/deploy.yml`) and **FastAPI backend to Render** (`render.yaml` / `Dockerfile`).
2. Vercel's read-only serverless filesystem conflicts with SQLite import-time `init_db()` and background scheduling in `backend/main.py`.
3. `api/requirements.txt` remains at `api/requirements.txt` solely to preserve the 3-way synchronized dependency check (`requirements.txt` == `api/requirements.txt` == `backend/requirements.txt`).
