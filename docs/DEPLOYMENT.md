# InternTrack — Deployment & Operations (`v1.1.1`)

## 1. Architecture Overview

| Component | Recommended Host | Root Directory | Build / Start Command |
| --- | --- | --- | --- |
| **PostgreSQL 16** | Neon / Render Postgres | — | Managed Postgres (`DATABASE_URL`) |
| **FastAPI Backend** | Render Web Service (`render.yaml`) | `backend/` | Build: `pip install -r requirements.txt` · Start: `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| **React Frontend** | Render Static Site (`render.yaml`) or Vercel | `frontend/` | Build: `npm install && npm run build` · Output: `dist` (SPA rewrite `/* -> /index.html`) |

## 2. Environment Variables

Configure these in your hosting provider (never commit `.env`):

### Backend (`interntrack-api`)
- `APP_ENV=production` *(disables Dev Quick Sign-In and blocks `seed_demo.py`)*
- `APP_TIMEZONE=Asia/Kolkata`
- `DATABASE_URL` *(PostgreSQL connection string)*
- `SECRET_KEY` *(strong random hex string)*
- `FRONTEND_URL` *(exact deployed frontend origin for CORS)*
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `INITIAL_HEAD_EMAIL`, `BOOTSTRAP_USERS` *(optional, roles: `head`, `manager`, `mentor`)*
- `GMAIL_SENDER`, `GMAIL_REFRESH_TOKEN` *(optional)*
- `GOOGLE_SHEET_ID`, `GOOGLE_SHEET_RANGE` (`Leave Tracker!A:H`), `GOOGLE_WFH_SHEET_RANGE` (`WFH Tracker!A:E`), `GOOGLE_SERVICE_ACCOUNT_JSON` *(optional)*
- `GEMINI_API_KEY`, `GEMINI_MODEL` *(optional)*
- `JOB_TOKEN` *(random secret matching GitHub Actions `X-Job-Token`)*
- `TRAINING_MATERIAL_PATH` *(optional external `.xlsx` path; leave empty on PaaS and import via CLI `python -m app.import_training_workbook <path>` or UI)*
- `LEARNING_ATTACHMENT_FILENAME` *(default: `Learning_Material.xlsx`)*

### Frontend (`interntrack-web`)
- `VITE_API_URL` *(public URL of deployed FastAPI backend, e.g. `https://interntrack-api.onrender.com`)*

## 3. Scheduled Jobs (GitHub Actions)

Set repository secrets **`BACKEND_URL`** and **`JOB_TOKEN`** in GitHub Settings → Secrets and variables → Actions:

- **Daily Leave Sync** ([.github/workflows/leave-sync.yml](../.github/workflows/leave-sync.yml)): Runs daily at `13:30 UTC` (`19:00 IST`) calling `POST /jobs/leave-sync`.
- **Weekly Learning Plan Email** ([.github/workflows/weekly-email.yml](../.github/workflows/weekly-email.yml)): Runs weekdays (Mon–Fri) at `03:30 UTC` (`09:00 IST`) calling `POST /jobs/dispatch-emails`.

## 4. Database Backups & Rollback

### Back up local Docker PostgreSQL
```powershell
docker exec -t intern-track-db-1 pg_dump -U interntrack interntrack > backup_before_upgrade.sql
```

### Restore from backup
```powershell
Get-Content backup_before_upgrade.sql | docker exec -i intern-track-db-1 psql -U interntrack -d interntrack
```

### Migration Rollback
```powershell
cd backend
.\.venv\Scripts\alembic.exe downgrade -1
```
*(Always test downgrades on a backup copy first. Note that `0011_scoring_slots_no_phase` removes older duplicate history rows when upgrading.)*
