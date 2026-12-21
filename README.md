# InternTrack (v1.1.1)

InternTrack is a production-grade internship programme management platform built with **React + TypeScript + Vite + Tailwind CSS** on the frontend and **FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL 16** on the backend. It manages batches, staff accounts, intern records, mentor allocations, attendance (Leave & WFH), slot-based 0–5 scoring, weekly curriculum emails, practical use cases, and an AI Assistant.

---

## Tech Stack

- **Frontend**: React 18, TypeScript (strict), Vite 5, Tailwind CSS 3 (`src/tokens.css`), React Router 6 (lazy code-split routes), lucide-react, Vitest, Playwright
- **Backend**: FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, psycopg 3, openpyxl, pytest, Ruff
- **Database**: PostgreSQL 16 (Docker locally; Neon / Render in production)
- **Integrations** *(all optional; app works in "not configured" mode)*: Google Sign-In, Gmail API, Google Sheets API, Gemini API

---

## Prerequisites

- **Git**
- **Docker Desktop** (for local PostgreSQL 16 on port `5434`)
- **Python 3.12+**
- **Node.js 20+** and `npm`

---

## Local Setup (Step by Step)

### 1. Clone and configure environment variables
```powershell
git clone <your-repo-url> intern-track
cd intern-track
cp .env.example .env
cp frontend/.env.example frontend/.env
```
Edit the root `.env` (`backend/.env.example` does not exist — the backend reads **only** the root `.env`). Never commit `.env` or real `.xlsx` curriculum files.

### 2. Start PostgreSQL (Docker)
```powershell
docker compose up -d db
```
PostgreSQL starts on `localhost:5434`. Each developer gets their own **empty local database** — database records are never stored in Git.

To use a different PostgreSQL database (for example Neon or a staging instance), uncomment and set `DATABASE_URL` in root `.env`.

### 3. Migrate, seed sample data, and start the backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.seed_demo    # Development only; refuses to run in production
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
- Health check: `http://localhost:8000/health`
- Interactive Swagger docs: `http://localhost:8000/docs`

### 4. Start the frontend
```powershell
cd frontend
npm install
npm run dev
```
Open **`http://localhost:5173`**.

---

## Sample Staff Logins (`APP_ENV=development`)

Interns are **data records only** (no login). With `APP_ENV=development`, use Dev Quick Sign-In on the login page:

| Role | Email | Access Summary |
| --- | --- | --- |
| **Intern Head** (`head`) | `admin.dev@example.com` | Full administration, staff users, interns, mentor slots, all scores, scorecard, learning & emails |
| **Manager** (`manager`) | `manager.dev@example.com` | Cohort operations, interns, attendance, scoring, scorecard, learning & emails |
| **Mentor** (`mentor`) | `rohan.mentor@example.com` | Assigned interns only (`mentor_id` or `second_mentor_id`); scores only owned slot subjects |

*(Dev Quick Sign-In is automatically disabled when `APP_ENV=production`.)*

---

## Optional Integrations

| Integration | Environment Variable(s) | Behaviour When Not Configured |
| --- | --- | --- |
| **Google Sign-In** | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Login page hides Google button; Dev Quick Sign-In works in `APP_ENV=development` |
| **Gmail API** | `GMAIL_SENDER`, `GMAIL_REFRESH_TOKEN` | Email scheduler loop stays idle; emails can be previewed in the UI |
| **Google Sheets** | `GOOGLE_SHEET_ID`, `GOOGLE_SHEET_RANGE`, `GOOGLE_WFH_SHEET_RANGE`, `GOOGLE_SERVICE_ACCOUNT_JSON` | Manual Leave/WFH entries and summary views still work; sync endpoint reports not configured |
| **Gemini AI** | `GEMINI_API_KEY`, `GEMINI_MODEL` | Rule-based assistant queries and role-fit calculations still work |
| **Scheduled Jobs** | `JOB_TOKEN` | `/jobs/*` endpoints return `503` cleanly until configured |
| **External Curriculum** | `TRAINING_MATERIAL_PATH` | App runs cleanly without a workbook; import idempotently via `python -m app.import_training_workbook <path>` or upload `.xlsx` via **Learning → Weekly Plan → Replace workbook** |

---

## Running Tests & Checks

```powershell
# Backend
cd backend
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\pytest.exe -v

# Frontend
cd frontend
npm run build      # TypeScript type-check (tsc) + Vite production bundle
npm test           # Vitest unit tests
npm run test:e2e   # Playwright Chrome E2E (requires running PostgreSQL)
```

---

## Troubleshooting

- **Docker connection failed**: Start Docker Desktop and wait until the engine is running before `docker compose up -d db`.
- **Database already seeded**: `seed_demo.py` is idempotent. To refresh only synthetic `@example.com` records in development, run `python -m app.seed_demo --reset-dev`.
- **Port 8000 / 5173 already in use**: Stop the existing terminal or process before restarting Uvicorn or Vite.

## Known Limitations

- `head` and `manager` currently share the same permission helper (`require_head = require_head_or_manager`) pending any future split.
- Target role-fit mappings (`Data Engineering`, `Power BI`, `Data Science`) default to configurable placeholder weights in `app_settings` (`GET/PUT /scoring/role-fit-weights`).

---

## Upgrading

See [CHANGELOG.md](CHANGELOG.md) for the **1.1.1** and **1.1.0** Before/After tables, database migrations, breaking changes, and upgrade steps. Always back up PostgreSQL before running `alembic upgrade head`.

## Documentation

- [Real-Time Setup, Google Auth/Gmail/Sheets & Database Guide](docs/REALTIME_SETUP_AND_OPERATIONS_GUIDE.md)
- [Architecture & Design System](docs/ARCHITECTURE.md)
- [User Guide & Scoring Matrix](docs/USER_GUIDE.md)
- [Deployment & Operations](docs/DEPLOYMENT.md)
- [Changelog](CHANGELOG.md)
