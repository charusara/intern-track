# InternTrack — Beginner Setup, Configuration & Action Checklist

This guide lists **every setup step and manual input you need to provide** to finish configuring InternTrack for your real emails, Google Sheet, AI assistant, and scheduled jobs, plus exact commands to start and verify the app.

---

## 1. What Is Already Done & Preserved

- PostgreSQL 16 (`intern-track-db-1` on port `5434`) is upgraded to Alembic revision `0005_clean_schema (head)` with **all existing data preserved** (25 interns, 9 users, 4 mentors, 8 learning weeks, 82 curriculum topics, 117 resource entries, 72 scoring subtopics, 63 subject scores, 126 subtopic scores, 40 mentor assignments).
- All backend endpoints (`/dashboard/summary`, `/people/interns/search`, `/people/mentors`, `/learning-plan/weeks`, `/learning-plan/sheets`, `/learning-plan/use-cases`) return HTTP `200` with CORS headers enabled for local Vite origins.
- Backend API unhandled exceptions are caught cleanly so CORS headers are always preserved (fixing browser `"Failed to fetch"` masking real backend errors).
- Frontend production TypeScript/Vite build, backend Ruff checks, and the 29-test backend pytest suite pass.

---

## 2. Inputs & Credentials You Must Provide in `.env`

Open `c:\Users\Admin\intern-track\.env` (never commit `.env` to Git) and fill in the integrations you want to activate:

### A. Core App & Authentication (Required)
1. **`APP_ENV`**: Keep `development` while testing on your PC (`http://localhost:5173`). Change to `production` when deploying live.
2. **`SECRET_KEY`**: Replace with a strong random 64-character secret generated via:
   ```powershell
   backend\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(32))"
   ```
3. **`INITIAL_HEAD_EMAIL` / `BOOTSTRAP_USERS`**: Configure your primary Intern Head email and optional `BOOTSTRAP_USERS` in `.env` (never commit `.env` to Git).
4. **`GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`** *(Required for real Google Sign-In & Gmail API)*:
   - Go to **Google Cloud Console → APIs & Services → Credentials**.
   - Create an **OAuth 2.0 Client ID** (`Web application`).
   - Add **Authorized JavaScript origins**: `http://localhost:5173` (and your deployed frontend URL later).
   - Paste the Client ID into `GOOGLE_CLIENT_ID` and Client Secret into `GOOGLE_CLIENT_SECRET`.

### B. Automated Weekly & Use-Case Emails (Gmail API)
5. **`GMAIL_SENDER`**: The Gmail address that will send InternTrack weekly study materials and use-case assignment emails.
6. **`GMAIL_REFRESH_TOKEN`**: Long-lived OAuth refresh token authorized for `https://www.googleapis.com/auth/gmail.send` using the same Google Cloud project's `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (via Google OAuth Playground).
   - **Important**: Until `GMAIL_SENDER` and `GMAIL_REFRESH_TOKEN` are set, email previews and scheduling work in the UI, and clicking Send records a clear configuration error instead of falsely reporting `"Sent"`.
7. **Recipient Configuration in UI**: Initial sample recipients from `BOOTSTRAP_USERS` are editable inside **Learning → Weekly Plan → Configure Week** where you can add/remove recipients or select active cohort interns.

### C. Google Sheets Leave Sync (Optional)
8. **`GOOGLE_SHEET_ID`**, **`GOOGLE_SHEET_RANGE`** (default `Leave Tracker!A:H`), and **`GOOGLE_SERVICE_ACCOUNT_JSON`**:
   - Create a Service Account in Google Cloud Console, download its JSON key, paste the JSON string (or file path) into `GOOGLE_SERVICE_ACCOUNT_JSON`, and **Share** your Google Sheet (`Read` access) with the service account's `client_email`.

### D. AI Programme Assistant (Gemini API)
9. **`GEMINI_API_KEY`**: Get a free/paid API key from **Google AI Studio** (`https://aistudio.google.com/apikey`) and paste it into `GEMINI_API_KEY` (`GEMINI_MODEL=gemini-2.5-flash`).
   - Without `GEMINI_API_KEY`, the rest of InternTrack works normally, while natural-language AI chat returns a helpful `503` setup notice.

### E. GitHub Actions Scheduled Cron Jobs (For Cloud/Automated Runs)
10. **`JOB_TOKEN`**: Generate another random secret token and put the exact same value in:
    - `.env` → `JOB_TOKEN=...`
    - GitHub repository **Settings → Secrets and variables → Actions** → `JOB_TOKEN` (and `BACKEND_URL` for `.github/workflows/weekly-email.yml` / `.github/workflows/daily-leave-sync.yml`).

### F. Frontend Configuration (`frontend/.env`)
- Create/verify `frontend/.env` if deploying to production or using Google Sign-In:
  ```env
  VITE_API_URL=http://localhost:8000
  ```

---

## 3. Exact Commands to Start & Run Locally (Windows)

### Option A — Quick Local Start (Docker PostgreSQL + Local Backend & Frontend)
1. **Start PostgreSQL (ensure Docker Desktop is open)**:
   ```powershell
   cd c:\Users\Admin\intern-track
   docker compose up -d db
   ```
2. **Apply any pending database migrations & start Backend (Terminal 1)**:
   ```powershell
   cd c:\Users\Admin\intern-track\backend
   .\.venv\Scripts\python.exe -m alembic upgrade head
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
   ```
   *(Only if starting with a brand-new empty database and you want the 25 sample interns + demo users, run `.\.venv\Scripts\python.exe -m app.seed_demo` once before starting `uvicorn`.)*
3. **Start Frontend (Terminal 2)**:
   ```powershell
   cd c:\Users\Admin\intern-track\frontend
   npm install
   npm run dev
   ```
4. **Open the App**: Visit `http://localhost:5173`.
   - In `APP_ENV=development`, use Dev Quick Sign-In (`admin.dev@example.com`, `rohan.mentor@example.com`, `aarav.sharma@example.com`, or your `BOOTSTRAP_USERS`) to verify Head, Manager, Mentor, and Intern permissions.

---

## 4. Recommended Manual Verification Steps Once Open in Chrome

1. Open **http://localhost:5173** and hard-refresh (`Ctrl + Shift + R`) so Chrome loads the updated teal stylesheet and custom `TealSelect` UI.
2. **Dashboard**: Confirm `Total Interns: 25`, `Active: 16`, `Upcoming`, `Completed`, and `Mentors` load cleanly with no error banner.
3. **Interns**:
   - Click **Status Filter**: verify all 7 lifecycle options render in teal (`#E6F4F1` / `#115E59`) without OS bright-blue highlight.
   - Click **Filter by Mentor**: type a mentor name (e.g., `Rohan`) inside the single dropdown search input, check assigned intern counts, pick a mentor, then reset via **All Mentors**.
   - Click **Quick Jump to Intern**: search by Intern ID (`INT-2027-001`) or name inside the single dropdown and select it to open the Intern Detail modal directly.
4. **Learning & Communications**:
   - Verify the 8 curriculum weeks load cleanly.
   - Switch to **Workbook Sheets (4)** and inspect `Pre-Induction`, `SQL & Python`, `Data Fundamentatls`, and `Online Resource`.
   - Switch to **Practical Use Cases** and verify `X + 2` generation, shuffle modal, and CSV export.

---

## 5. Verification Commands (Before Any Future Release)

```powershell
# Backend lint & tests
cd c:\Users\Admin\intern-track\backend
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m pytest -v

# Frontend TypeScript check & production build
cd c:\Users\Admin\intern-track\frontend
npm run build
```
