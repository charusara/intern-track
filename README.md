# InternTrack

A web application that runs an internship programme in one place. It replaces Excel sheets and manual emails with a single system for mentor rotation, weekly learning-plan emails, leave tracking, scoring and AI-assisted reporting.

All data in the project is synthetic. No real intern, mentor or company data is stored.

## Who uses it

| Role | Access |
|---|---|
| Manager / Intern Head | Full access, including scores, ranking and the AI assistant |
| Mentor | Own interns only; enters scores; never sees ranking |
| Intern | No login at present; receives emails only |

## What it does

- **Sign-in:** Google Sign-In with an approved-email list. Deactivating a user takes effect immediately.
- **Mentor rotation:** two 3-month phases per intern; no intern keeps the same mentor; mentor loads stay balanced. The head previews, edits and approves.
- **Learning plan:** weekly templates and a holiday calendar; automatic Monday 09:00 IST email, never sent twice.
- **Leave:** daily sync from a Google Sheet, with full and half days and several leave types.
- **Scoring:** 0 to 5 scores per topic with averages, full history, and head-only ranking.
- **AI assistant (head only):** answers questions and produces cohort and intern reports (PDF or Word) using read-only, permission-checked functions. It cannot change data or score anyone.
- Works for any cohort size; nothing is hard-coded.

## Technology

React, TypeScript, Vite, Tailwind · Python, FastAPI, SQLAlchemy, Alembic · PostgreSQL · Google Sign-In, Gmail and Sheets APIs, Gemini API · GitHub Actions · Render

## Structure

```text
backend/    api (routes and roles) → services → domain (business rules) → repositories (database), adapters (Google, Gemini)
frontend/   components, features, lib
docs/       architecture and guides
```

Business rules are plain functions with no database access, so they are easy to test. Scheduled jobs are idempotent.

## Run locally

```bash
cp .env.example .env              # fill in values; never commit .env
docker compose up -d db

cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
alembic upgrade head
python -m app.seed_demo
python -m uvicorn app.main:app --reload     # http://localhost:8000/docs

cd ../frontend
cp .env.example .env
npm install
npm run dev                                 # http://localhost:5173
```

## Quality

Ruff, pytest and a frontend build run in CI on every change. Role permissions and business rules have the most test coverage.

## Security

Server-side role checks on every request, no stored passwords, secrets kept outside the code, validated inputs, and read-only AI tools.

## Next steps

Batch-based structure, a simpler dashboard without charts, one outbox for all emails with scheduling and Excel attachments, a dedicated scoring page, and confirmation dialogs for every important action.

## Limitations

Free hosting sleeps when idle, so this setup is for demonstration. Company Gmail and Sheets access needs IT approval. Only synthetic data is used with the Gemini free tier.
