# InternTrack — Beginner Setup, Cloning & Verification Guide

This guide walks a developer from a fresh `git clone` to a running PostgreSQL + FastAPI + React/Vite environment on Windows, macOS, or Linux, and explains every required environment variable.

---

## 1. Fresh Clone Checklist

```powershell
git clone <your-repo-url> intern-track
cd intern-track
cp .env.example .env
cp frontend/.env.example frontend/.env
```

> **Important Security Note**: Never commit `.env` or real `.xlsx` curriculum files. `.gitignore` explicitly blocks `.env`, `*.xlsx` (except the synthetic unit-test fixture `backend/tests/fixtures/sample_curriculum.xlsx`), `/data/`, and service account credentials.

---

## 2. Environment Variables (`.env`)

### Required for Local Startup
- **`POSTGRES_USER`**, **`POSTGRES_PASSWORD`**, **`POSTGRES_DB`**, **`POSTGRES_PORT`** (defaults to `5434` matching `docker-compose.yml`).
- **`APP_ENV`**: Keep `development` locally (enables Dev Quick Sign-In and `seed_demo.py`), set to `production` in cloud deployments.
- **`SECRET_KEY`**: Random 64-char hex secret (`python -c "import secrets; print(secrets.token_hex(32))"`).
- **`INITIAL_HEAD_EMAIL`**: Email granted `head` access automatically on first login.
- **`BOOTSTRAP_USERS`** *(optional)*: Semicolon-separated list (`email:role:Name;...`). Supported roles: `head`, `manager`, `mentor`, `intern`.

### External Curriculum Workbook (`TRAINING_MATERIAL_PATH`)
- Set `TRAINING_MATERIAL_PATH` to an external `.xlsx` file outside the repository if you want automatic curriculum extraction on first database initialization.
- Leave it blank (`TRAINING_MATERIAL_PATH=`) when cloning without a workbook: the app runs smoothly without crashing, `seed_demo.py` creates synthetic demo curriculum rows in development, and Managers/Heads can upload a workbook anytime in **Learning → Weekly Plan → Replace workbook**.

### Email Delivery Safety (`EMAIL_MODE` & `EMAIL_ALLOWLIST`)
- Always keep real testing addresses in local `.env` only, never in Git.
- **`JOB_TOKEN`**: Secret header (`X-Job-Token`) used by `.github/workflows/*.yml` scheduled cron endpoints.

### Optional Google Integrations (Gmail / Sheets / Gemini)
- **`GOOGLE_CLIENT_ID`** / **`GOOGLE_CLIENT_SECRET`**: Web OAuth Client from Google Cloud Console (add `http://localhost:5173` to Authorized JavaScript origins).
- **`GMAIL_SENDER`** / **`GMAIL_REFRESH_TOKEN`**: OAuth refresh token for sending automated weekly & use-case emails.
- **`GOOGLE_SHEET_ID`**, **`GOOGLE_SHEET_RANGE`** (`Leave Tracker!A:H`), **`GOOGLE_WFH_SHEET_RANGE`** (`WFH Tracker!A:E`), **`GOOGLE_SERVICE_ACCOUNT_JSON`**: Google Sheets tracker integration for Attendance **Sync now**.
- **`GEMINI_API_KEY`**: Google AI Studio key enabling natural-language queries in **AI Assistant**.

---

## 3. Starting All Services Locally (Windows PowerShell)

### Terminal 1 — Database & FastAPI Backend
```powershell
cd c:\Users\Admin\intern-track
docker compose up -d db

cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.seed_demo
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

> If upgrading an existing Postgres container from v1, only run `alembic upgrade head` (which applies `0009_v2_refinements`). Use `--reset-dev` with `seed_demo` (`python -m app.seed_demo --reset-dev`) only if you want to recreate synthetic `@example.com` demo records.

### Terminal 2 — React + Vite Frontend
```powershell
cd c:\Users\Admin\intern-track\frontend
npm install
npm run dev
```

Open **`http://localhost:5173`**.

---

## 4. Quick Feature Walkthrough After Sign-In

1. **Global Batch Selector (Top Bar)**: Pick `2026 Batch` (current) or `All batches`; switches Dashboard, Interns, Attendance, and Scoring scope automatically.
2. **Dashboard (`/`)**:
   - Inspect status KPIs (`Selected`, `Active`, `Completed`, `Resigned`, `Terminated`) — clicking any chip opens Interns filtered by that status.
   - Review `Week N of 26`, this week's topics, completed weeks, next email timestamp, and `"Today: X on leave, Y WFH"`.
   - Open **Week list** to view all 26 weeks (`Completed`, `This week`, `Upcoming`, or `No content: add or skip`) and print if desired.
   - Log in as Mentor (`rohan.mentor@example.com`) vs Manager (`manager.dev@example.com`) to verify **Top 3 by Average Score** is hidden from Mentors.
3. **Interns (`/interns`)**:
   - Click **+ Add Person** (choose role first -> fields adapt; test **Save and add another**) or open `More -> Paste from Excel` to preview & import rows.
   - Click any intern row or **Open** to inspect the unified profile -> click **Edit** (Head/Manager) to edit fields in place with confirmation dialogs when dates/status change.
   - Click **Shuffle / Allocation** -> toggle **Expand to full screen**, shuffle Phase 1 or Phase 2, confirm with `<ConfirmDialog>`.
4. **Attendance (`/attendance`)**:
   - Inspect **On Leave Today** / **WFH Today**, per-intern Leave & WFH percentages, and click any intern to inspect monthly-grouped entries.
5. **Scoring (`/scoring`)**:
   - Pick a batch intern on the left, toggle **Pending only**, rate subjects `1–5` with a comment, and click **Submit score** to verify the confirmation modal (`"Intern A: SQL = 4"`).
   - Switch to **Scorecard** (Manager/Head only) to edit weights and inspect rankings & advisory **Role Fit**.
6. **Users (`/users`)** & **Learning (`/learning`)**:
   - Verify deactivating a staff member without a note keeps the confirm button disabled until filled.
   - Verify Weekly Plan emails, Workbook 4-tab browser, and 3-step Use Cases (`1, 2, 3`).

---

## 5. Automated Checks Before Pushing

```powershell
cd c:\Users\Admin\intern-track\backend
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\pytest.exe -v

cd frontend
npm run build
npm test
npm run test:e2e
```

> `npm run test:e2e` runs end-to-end browser verification in headless Chrome against dedicated test ports (`127.0.0.1:8010` API and `127.0.0.1:5174` UI) connected to your local Docker PostgreSQL (`5434`).
