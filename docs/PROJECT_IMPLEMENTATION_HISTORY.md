# InternTrack — Complete Project Implementation and Technical History

## 1. Original Purpose & Evolution

InternTrack was designed to replace a manual Excel-driven internship programme workflow (cohort spreadsheets, hand-shuffled mentor pairings, manual weekly learning-plan emails, ad-hoc leave tracking, and spreadsheet score rankings).

### Development Stages (Observed in Repository)
1. **Stage 1 — Initial Skeleton**: Set up Git repo (`78da8b5`), `docker-compose.yml`, FastAPI `/health`, basic `config.py`, `alembic/env.py`, and `test_health.py`.
2. **Stage 2 — Core InternTrack Implementation**: Built clean layered FastAPI backend (`models`, `domain`, `repositories`, `schemas`, `adapters`, `services`, `api`), Alembic migration `0001_initial_schema.py`, React + TypeScript + Vite frontend, GitHub Actions CI/cron workflows, and Render/Vercel config.
3. **Stage 3 — Enterprise Upgrade, Audit Fixes & Design System**:
   - **Audit fixes**: Removed conflicting duplicate `backend/.env`; commented out mismatched `DATABASE_URL` in root `.env` so `POSTGRES_*` builds the URL cleanly; fixed `alembic/env.py` `configparser` `%`-interpolation bug for special characters in passwords; synced local Postgres password non-destructively; extracted `app/services/exceptions.py` to break a circular import between `people_service.py` and `scoring_service.py`.
   - **Database & Enterprise Expansion**: Added Alembic migration `0002_org_and_lifecycle` introducing `departments`, `teams`, intern lifecycle columns (`intern_code`, `internship_title`, `status`, `department_id`, `team_id`, `mentor_id`, `notes`), `internship_status_history`, `internship_activities`, `notifications`, and `audit_logs`.
   - **5-Role RBAC**: Expanded backend guards from 2 roles (`head`, `mentor`) to 5 (`head`, `hr_coordinator`, `department_manager`, `mentor`, `viewer`).
   - **Synthetic Dataset**: Built idempotent `backend/app/seed_demo.py` generating 5 departments, 8 teams, 8 fictional role users, and 25 fictional interns (`INT-2026-001`..`INT-2026-025`) across `active`, `upcoming`, `completed`, and `on_hold` statuses, plus safe `--reset-dev` cleanup of `@example.com` rows only.
   - **UI/UX Redesign**: Created centralized teal-and-blue CSS design tokens (`frontend/src/styles/tokens.css`), reusable guided form/table/chart components, and upgraded every screen.

---

## 2. Actual Folder & File Structure

```text
intern-track/
├── .env                                 # Local configuration (ignored by Git)
├── .env.example                         # Safe template documenting all env vars
├── .gitignore                           # Blocks .env, credentials JSON, .venv, node_modules, dist
├── docker-compose.yml                   # Local PostgreSQL 16 on port 5434 -> 5432 with healthcheck
├── render.yaml                          # Render backend deployment blueprint
├── README.md                            # Project overview & quickstart
├── .github/workflows/
│   ├── ci.yml                           # Automated ruff, pytest, and Vite build on push/PR
│   ├── leave-sync.yml                   # Daily cron calling POST /jobs/leave-sync
│   └── weekly-email.yml                 # Monday 09:00 IST cron calling POST /jobs/weekly-email
├── docs/
│   ├── GETTING_STARTED.md               # Beginner setup, terminal, env & troubleshooting guide
│   ├── PROJECT_IMPLEMENTATION_HISTORY.md# This file: architecture, files & completion audit
│   └── FUNCTIONAL_AND_TECHNICAL_GUIDE.md# Screen-by-screen, API, DB & maintenance reference
├── backend/
│   ├── alembic.ini                      # Alembic migration settings
│   ├── alembic/
│   │   ├── env.py                       # Wires Base.metadata & escaped DB URL into Alembic
│   │   └── versions/
│   │       ├── 0001_initial_schema.py   # Core 13 tables
│   │       └── 0002_enterprise_lifecycle_and_org.py # Org, lifecycle history, activities, audit, notifications
│   ├── requirements.txt / requirements-dev.txt
│   ├── app/
│   │   ├── main.py                      # FastAPI entrypoint, CORS, exception handlers, router registration
│   │   ├── config.py                    # Pydantic Settings loading root .env
│   │   ├── database.py                  # SQLAlchemy 2 engine, SessionLocal, Base, get_db
│   │   ├── seed_demo.py                 # Dev-only synthetic sample data seeder (25 interns)
│   │   ├── models/                      # SQLAlchemy ORM tables (18 tables across 9 modules)
│   │   ├── domain/                      # Pure business rules (rotation, dates, scoring, leave, lifecycle)
│   │   ├── repositories/                # Encapsulated SQLAlchemy queries
│   │   ├── schemas/                     # Explicit Pydantic request/response contracts
│   │   ├── adapters/                    # External HTTP clients (Google Auth, Gmail, Sheets, Gemini)
│   │   ├── services/                    # Business workflows, exports (PDF/DOCX/CSV), seeding
│   │   └── api/                         # FastAPI route handlers & RBAC dependencies
│   └── tests/                           # Pytest domain + FastAPI integration suites
└── frontend/
    ├── index.html / package.json / tsconfig.json / vite.config.ts / vercel.json
    └── src/
        ├── styles/tokens.css            # Centralized teal (#0F766E) & blue (#2563A6) design tokens
        ├── index.css                    # Design-system layout, forms, tables, cards & badges
        ├── lib/                         # api.ts (fetch/exports), auth.tsx (AuthProvider), types.ts
        ├── components/                  # Layout, DataTable, FormField, StatCard, StatusBadge, BarDistribution, Modal, EmptyState
        └── features/                    # Login, Dashboard, People/Interns, Organisation, Rotation, Learning Plan, Leave, Scoring, Assistant/Data QA, Notifications/Audit
```

---

## 3. Frontend, Backend, Database & Infrastructure Overview

- **Frontend**: `main.tsx` mounts `App.tsx`, wrapped in `AuthProvider` (`lib/auth.tsx`) and `BrowserRouter`. All HTTP calls pass through `lib/api.ts` which injects `Authorization: Bearer <jwt>` and formats timestamps in `Asia/Kolkata`. Styling comes strictly from `src/styles/tokens.css` and `src/index.css`.
- **Backend**: `app/main.py` initializes FastAPI, configures CORS from `FRONTEND_URL`, seeds default Excel/SQL/Python subtopics safely on startup if the table exists, translates service/domain errors into clean HTTP codes (`401`, `403`, `404`, `409`, `400`, `502`, `503`), and mounts 9 routers.
- **Database**: 18 domain/audit tables + `alembic_version` managed by Alembic (`0001_initial_schema` → `0002_org_and_lifecycle`). PostgreSQL 16 runs in Docker container `intern-track-db-1` on `127.0.0.1:5434` backed by persistent Docker volume `pgdata`.

---

## 4. Truthful Completion Report

| Feature | Status | Evidence | Remaining Work |
| --- | --- | --- | --- |
| Docker PostgreSQL & Alembic Migrations (`0001`, `0002`) | Implemented and verified | `alembic upgrade head` & `alembic current` verified against `intern-track-db-1` (`0002_org_and_lifecycle`) | None locally; configure Neon `DATABASE_URL` on Render for production |
| Synthetic Sample Data (`seed_demo.py`, 25 interns) | Implemented and verified | Executed `--reset-dev` + double-seed idempotency run against real PostgreSQL (`25` interns, `5` depts, `8` teams, `9` users) | None |
| Auth & 5-Role RBAC (`head`, `hr_coordinator`, `department_manager`, `mentor`, `viewer`) | Implemented and verified (Dev mode + mocked Google token) | Verified in `tests/test_api_auth_people.py` & `tests/test_enterprise_lifecycle_org.py`; DB user reloaded per request | Live Google Sign-In requires your `GOOGLE_CLIENT_ID` |
| Dashboard (Real DB stats, dept/team/status bars, upcoming completions, activity) | Implemented and verified | Tested via `dashboard_service.py` + `tests/test_enterprise_lifecycle_org.py`; frontend built cleanly | None |
| Intern Directory, Search/Filter/Sort/Pagination, Detail, Lifecycle Transitions, CSV Export | Implemented and verified | Verified in `tests/test_enterprise_lifecycle_org.py` & frontend `tsc && vite build` | None |
| Organisation Management (Departments & Teams) | Implemented and verified | Verified in `tests/test_enterprise_lifecycle_org.py` | None |
| Mentor Rotation (Preview, Hand Edit, Approve, Phase 2 Exclusion) | Implemented and verified | Verified in `tests/test_domain_rotation.py` & `tests/test_api_rotation.py` | None |
| Learning Plan, Holidays & Email Job | Implemented and verified (fake Gmail adapter) | Verified in `tests/test_domain_dates.py` & `tests/test_api_learning_plan_jobs.py` | Live sending requires `GMAIL_SENDER`, `GMAIL_REFRESH_TOKEN`, `GOOGLE_CLIENT_SECRET` |
| Scoring (Topic-wise + Overall + History + Ranking + Subtopic Catalog) | Implemented and verified | Verified in `tests/test_domain_scoring.py` & `tests/test_api_leave_scoring.py` | None |
| Teal-and-Blue Enterprise UI/UX Redesign | Implemented and verified (build + CSS token audit) | `tsc && vite build` passed; recursive `.tsx` scan confirmed zero hardcoded hex colours | Interactive browser click-through recommended once you start `uvicorn` + `vite` |
| AI Assistant (Gemini Read-Only Tools, Early Warnings, Data-Quality Checks, PDF/DOCX Export) | Implemented and verified (fake Gemini adapter; rule-based QA runs offline) | Verified in `tests/test_api_assistant.py` & `tests/test_enterprise_lifecycle_org.py` | Live LLM narrative synthesis requires `GEMINI_API_KEY` |
| Leave Management & Google Sheets Sync | Partially implemented (modular scaffold) | Sync upsert verified with fake Sheets adapter in `tests/test_api_leave_scoring.py` | **Blocked by external input**: awaiting your company's Leave Tracker Excel workbook for leave policies, balances & approvals + live `GOOGLE_SHEET_ID` / Service Account |
