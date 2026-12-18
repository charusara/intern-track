# InternTrack

InternTrack is a full-stack internship programme management platform with an integrated Gemini AI assistant. It replaces manual spreadsheets and ad-hoc emails with a single database-backed system for mentor rotations, weekly learning-plan emails, daily leave syncing, topic-wise/overall scoring, cohort ranking, and manager-ready AI reports.

## Key Features

- **Google Sign-In + Allow-List RBAC**: Server-verified Google ID tokens + HS256 JWTs. Only emails in the `users` table (plus `INITIAL_HEAD_EMAIL` on first login) can access the system. Every request reloads user status from PostgreSQL so deactivation takes effect immediately.
- **Dynamic Cohort Sizing**: Zero hardcoded counts anywhere. Works for any number of interns and mentors (1, 7, 10, more mentors than interns) and supports mid-programme start/end dates.
- **Mentor Rotation (Preview & Approve)**: Two 3-month phases per intern where Phase 2 excludes Phase 1 mentors and keeps mentor loads balanced (`max - min <= 1`). Head previews, optionally hand-edits, and approves atomically (with non-blocking warnings if hand edits repeat a mentor or unbalance loads).
- **Learning Plan & Holidays**: Weekly templates, holiday calendar (`shift` or `skip` rule), IST schedule preview, Gmail API test & automated Monday 09:00 IST emails with idempotent `email_log`.
- **Daily Leave Sync**: Syncs from a Leave Tracker Google Sheet (Full Day = `1.0`, Half Day = `0.5`; Sick, Casual, Bereavement, Menstrual, Optional) using idempotent upserts by `(intern_id, date)`.
- **Two-View Scoring & Ranking**:
  - **Topic-wise view**: 0–5 scores across Excel, SQL, and Python subtopics (catalog editable by Head without code changes), displaying topic and subject averages.
  - **Overall view**: 0–5 overall subject ratings alongside subtopic averages and full timestamped score history.
  - **Ranking**: Head-only ranking by overall average, breaking ties with subtopic average.
- **Gemini AI Assistant (Head-only)**:
  - Fixed read-only tool functions (never free-form SQL, never leaks email addresses, treats mentor comments strictly as untrusted data).
  - Generates manager-ready Cohort Reports, Individual Intern Progress Reports, Early-Warning Flags, and answers plain-English questions.
  - Exports reports as **PDF** or **Word (.docx)**.

## Architecture & Folder Structure

```text
intern-track/
├── .github/workflows/        # CI, daily leave-sync cron, weekly email cron
├── backend/
│   ├── alembic/              # Database migrations
│   ├── app/
│   │   ├── api/              # FastAPI routers & auth/role dependencies
│   │   ├── services/         # Application workflows
│   │   ├── domain/           # Pure business rules (no DB/network)
│   │   ├── repositories/     # SQLAlchemy 2 queries
│   │   ├── models/           # ORM tables
│   │   ├── schemas/          # Explicit Pydantic I/O schemas
│   │   └── adapters/         # Google Auth, Gmail, Google Sheets, Gemini
│   └── tests/                # Unit + FastAPI TestClient suites
├── frontend/
│   └── src/
│       ├── components/       # Reusable UI primitives
│       ├── features/         # Feature pages (people, rotation, scoring, assistant...)
│       └── lib/              # Typed API client, auth context, shared types
├── docs/                     # Architecture, API reference, deployment guide
├── docker-compose.yml        # Local PostgreSQL 16
└── render.yaml               # Render backend blueprint
```

## Quick Start (Local Development)

### 1. Start PostgreSQL

```bash
cp .env.example .env
# Edit root .env and set POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, INITIAL_HEAD_EMAIL
docker compose up -d db
```

### 2. Run the Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head
python -m app.seed_demo         # Seeds 5 depts, 8 teams, role users & 25 synthetic interns
python -m uvicorn app.main:app --reload
```

Backend API & Swagger Docs: `http://localhost:8000/docs`

### 3. Run the Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Frontend App: `http://localhost:5173`

In `APP_ENV=development`, the login page offers both Google Sign-In (when `GOOGLE_CLIENT_ID` is set) and a local development sign-in form that still enforces the `users` allow-list and `INITIAL_HEAD_EMAIL`.

## Running Tests & Quality Checks

```bash
cd backend
ruff check .
pytest -v

cd ../frontend
npm run build
```

## Documentation

- [Complete Beginner Setup and User Guide](docs/GETTING_STARTED.md)
- [Complete Project Implementation and Technical History](docs/PROJECT_IMPLEMENTATION_HISTORY.md)
- [Complete Functional and Technical Reference](docs/FUNCTIONAL_AND_TECHNICAL_GUIDE.md)
