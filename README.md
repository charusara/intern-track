# InternTrack

InternTrack is a full-stack internship programme management web application built with **React + TypeScript + Vite + Tailwind CSS** on the frontend and **FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL** on the backend. It replaces ad-hoc spreadsheets and manual emails with a batch-scoped, role-isolated workspace for managing interns, mentors, mentor rotations, attendance (Leave & WFH), 1–5 versioned scoring, weekly curriculum emails, practical use cases, and an AI Assistant.

---

## Key Features (Version 2)

- **Batch-Scoped Workspace (`BatchProvider`)**: Select the active batch from the top bar (`2026 Batch`, etc.) to scope Dashboard, Interns, Attendance, Scoring, and Learning views. Mentors can belong to multiple batches via `batch_mentors`.
- **Google Sign-In + Allow-List RBAC**:
  - Staff login roles: **Intern Head (`head`)**, **Manager (`manager`)**, and **Mentor (`mentor`)**. Interns exist as **records only** in the `interns` table (no portal login).
  - Active allow-list verification on every request; deactivating a user requires a mandatory note (`deactivated_at`, `deactivation_note`) and revokes access immediately. Last active Manager / Intern Head and self-deactivation/demotion are protected.
- **Dashboard (`DashboardPage.tsx`)**:
  - Compact status strip linking directly to filtered Interns views (`Selected`, `Active`, `Completed`, `Resigned`, `Terminated`).
  - **Program Progress**: Current `Week N of 26`, this week's date range & topics, completed weeks summary, next scheduled email timestamp, `Today: X on leave, Y WFH`, and printable **Week List** modal.
  - Head/Manager-only **Top 3 by Average Score**, **Mentors & Scoring Progress** table (`current_interns_count`, `scores_pending`), and **Top 3 Most Leave** / **Top 3 Most WFH** (hidden when all zero, handles ties cleanly).
- **Interns & People Management (`InternsPage.tsx`, `InternDetailModal.tsx`, `UsersPage.tsx`)**:
  - Unified **Add Person** modal (`Intern`, `Mentor`, `Manager`, `Intern Head` with **Save** and **Save and add another**) plus **Paste from Excel** bulk preview and partial valid import.
  - Compact directory with search, status/mentor filters, sorting, and single **Open** action per row.
  - Unassigned intern banner (`"N intern(s) not assigned"`) whenever interns are added to a batch after a confirmed mentor shuffle.
  - Single-profile detail modal with in-place **Edit** for all fields (including dates and status with exit outcome, exit date, and mandatory note for `Resigned` / `Terminated`).
- **Mentor Shuffle & Allocation (`MentorAllocationModal.tsx`)**:
  - Fixed-height modal (`85vh`) with full-screen expand toggle, fixed header/footer, no repeated mentors, `previous_mentor` vs `new_mentor` table, inline manual adjustments, and persisted `shuffle_seed`.
- **Attendance (`AttendancePage.tsx`)**:
  - Per-intern summary rows: **Leave days**, **Leave %**, **WFH days**, **WFH %** (divided by elapsed working days excluding weekends and fixed public holidays), and readable summary text (`"2 Sick · 1 Optional · 3 WFH"`).
  - `"On Leave Today"` & `"WFH Today"` cards, Google Sheets sync (**Sync now**), manual Leave/WFH entry, and a slide-over monthly-grouped detail drawer.
- **Scoring & Scorecard (`ScoringPage.tsx` + shared `InternScoringPanel.tsx`)**:
  - Dedicated sidebar **Scoring** workspace (plus the exact same shared panel inside **Intern Profile -> Scores**) with `Scored` / `Pending` & `"Pending only"` filter.
  - Strict `1–5` scale, server-auto-stamped assessment date, append-only version history (never overwrites prior entries), and Head/Manager-only **Scorecard** tab with configurable weights (`app_settings`), rankings, and advisory **Role Fit** (`"Advisory only. The Manager decides."`).
- **Learning, Workbook & Practical Use Cases (`LearningCommunicationsPage.tsx`)**:
  - Batch-anchored 26-week calendar with clean one-screen weekly email composer, duplicate-send protection, test sends, cancel schedule, and optional Week 1 `.xlsx` workbook attachment.
  - 4-tab **Workbook** browser (`Pre-Induction`, `SQL & Python`, `Data Fundamentals`, `Online Resources`), **15-row** paginated tables, and 3-step **Use Cases** flow (`1 · Library` with batch sequence IDs, `2 · Assign`, `3 · Confirmed` + CSV export + email distribution).
- **Reusable Confirmation Dialogs (`ConfirmDialog.tsx`)**:
  - Enforces confirmation across destructive and state-changing actions (with Cancel focus on destructive actions, mandatory notes on user deactivation and `Resigned`/`Terminated` exits, and unsaved-changes prompts).
- **Confidential Workbook Handling**:
  - External workbook files are excluded via `.gitignore` and never bundled in the repository. Point `TRAINING_MATERIAL_PATH` in local `.env` to your local `.xlsx` file (optional; app & dev seeder run cleanly without it).

---

## Project Structure

```text
intern-track/
├── .env.example                 # Template environment config (never commit .env)
├── .gitignore                   # Ignores .env, credentials, and *.xlsx workbooks (except tiny test fixture)
├── docker-compose.yml           # Local PostgreSQL 16 (host port 5434)
├── render.yaml                  # Render blueprint (interntrack-api + interntrack-web)
├── .github/workflows/           # CI (ruff, pytest, vite build, vitest) & scheduled cron jobs
├── docs/
│   ├── GETTING_STARTED.md
│   ├── FUNCTIONAL_AND_TECHNICAL_GUIDE.md
│   └── PROJECT_IMPLEMENTATION_HISTORY.md
├── backend/
│   ├── alembic/versions/        # 0001_initial_schema through 0009_v2_refinements
│   ├── app/
│   │   ├── api/                 # FastAPI routers & RBAC dependencies
│   │   ├── services/            # Application workflows & external workbook loader
│   │   ├── domain/              # Pure business rules (lifecycle, leave, scoring, rotation, dates)
│   │   ├── repositories/        # SQLAlchemy 2 data access layer
│   │   ├── models/              # ORM models
│   │   ├── schemas/             # Pydantic request/response schemas
│   │   └── adapters/            # Google Auth, Gmail, Google Sheets, Gemini
│   └── tests/                   # 41 pytest unit & integration tests + tiny fixture .xlsx
└── frontend/
    └── src/
        ├── components/          # Layout, ConfirmDialog, DataTable, TealSelect, InternScoringPanel, Modal, StatusBadge
        ├── features/            # Dashboard, Interns, Attendance, Scoring, Learning, Users, Auth, Assistant, Notifications
        └── lib/                 # api.ts, auth.tsx, batch.tsx, types.ts
```

---

## Quick Start After Cloning From GitHub

### Prerequisites
- **Python 3.12+** (tested on 3.15)
- **Node.js 20+** and `npm`
- **Docker Desktop** (for local PostgreSQL 16 on port `5434`)

### 1. Configure Environment Variables

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env
```

Edit root `.env` and fill at minimum:
- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` (matching `docker-compose.yml`, default `interntrack`)
- `SECRET_KEY` (random hex string, e.g. `python -c "import secrets; print(secrets.token_hex(32))"`)
- `INITIAL_HEAD_EMAIL` (your primary Intern Head email for allow-list login)
- *(Optional)* `TRAINING_MATERIAL_PATH=/absolute/path/to/your/Training_Material.xlsx` if you want the app to auto-import curriculum topics on an empty database (never place the real `.xlsx` inside Git).
- *(Optional)* `BOOTSTRAP_USERS` (`email:role:Name;...`) for initial allow-listed accounts, plus Gmail / Sheets / Gemini credentials when testing external integrations.

### 2. Start PostgreSQL & Migrate Backend

```powershell
# From repository root:
docker compose up -d db

cd backend
python -m venv .venv
.\.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head
python -m app.seed_demo           # Development only: creates 2 batches, mentors, 25 sample interns & synthetic curriculum
python -m uvicorn app.main:app --reload --port 8000
```

FastAPI Swagger docs are available at `http://localhost:8000/docs`.

### 3. Start Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** in your browser. In `APP_ENV=development`, Dev Quick Sign-In presets let you sign in as Intern Head (`admin.dev@example.com`), Manager (`manager.dev@example.com`), or Mentor (`rohan.mentor@example.com`).

---

## Verification & Automated Tests

```powershell
# Backend lint & tests (runs on isolated in-memory SQLite + fixture workbook)
cd backend
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\pytest.exe -v

# Frontend TypeScript check, Vite production bundle, Vitest unit tests & Playwright E2E
cd ..\frontend
npm run build
npm test
npm run test:e2e                   # Requires local Chrome + Docker Postgres running & seeded
```

See the full documentation suite under `docs/`:
- [Beginner Setup & Configuration Checklist](docs/GETTING_STARTED.md)
- [Functional & Technical Reference](docs/FUNCTIONAL_AND_TECHNICAL_GUIDE.md)
- [Project Implementation History](docs/PROJECT_IMPLEMENTATION_HISTORY.md)

---

## Upgrading

See [CHANGELOG.md](CHANGELOG.md) for the **1.1.0** Before/After summary, database migrations, and breaking changes. Back up PostgreSQL before running `alembic upgrade head`.

---

## Deployment (Render + GitHub Actions)

1. Connect the repository to **Render** using [render.yaml](render.yaml) to provision both **`interntrack-api`** (`backend/`) and **`interntrack-web`** (`frontend/`).
2. Set `DATABASE_URL` (PostgreSQL, e.g. Neon), `SECRET_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `INITIAL_HEAD_EMAIL`, `FRONTEND_URL`, `JOB_TOKEN`, and `VITE_API_URL` in Render environment settings (`APP_ENV=production` disables Dev Quick Sign-In and `seed_demo`).
3. Configure GitHub repository secrets `BACKEND_URL` and `JOB_TOKEN` so [.github/workflows/leave-sync.yml](.github/workflows/leave-sync.yml) and [.github/workflows/weekly-email.yml](.github/workflows/weekly-email.yml) can call `/jobs/leave-sync` and `/jobs/dispatch-emails`.
