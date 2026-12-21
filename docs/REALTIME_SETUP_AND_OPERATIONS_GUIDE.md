# InternTrack — Complete Real-Time Setup, Operations & Testing Guide (`v1.2.0`)

This end-to-end manual explains **how InternTrack works**, **how the database stores data**, and **everything you need to configure from your side** (Google Sign-In, real Gmail sending, Google Sheets attendance sync, Gemini AI, real-time testing examples, and cloud deployment).

> **Security Rule:** Never commit real passwords, OAuth secrets, refresh tokens, API keys, service-account JSON keys, or `.env` files to Git. Keep every credential exclusively inside your local `.env` file or your hosting provider's environment variables.

---

## 1. How InternTrack Works (Architecture & Data Flow)

InternTrack has three parts:

1. **Frontend (`frontend/`)** — React + TypeScript + Tailwind UI (`http://localhost:5173` locally). Calls the backend API over HTTP (`VITE_API_URL`, default `http://localhost:8000`).
2. **Backend (`backend/`)** — FastAPI + Pydantic v2 + SQLAlchemy 2 (`http://localhost:8000` locally). Enforces authentication, role permissions, business rules, email generation, multi-sheet `.xlsx` generation, and audit logging.
3. **Database (`PostgreSQL 16`)** — Stores all persisted programme data locally in Docker (`localhost:5434`) or in cloud PostgreSQL (Neon / Render).
4. **Optional Google & Gemini Integrations** — Work cleanly in *"not configured"* mode locally until you supply credentials in `.env`.

### Roles & Who Can Sign In

Interns **do not log in**; they exist as records in `interns` and receive weekly/use-case emails. Only active staff accounts in the `users` table with one of three roles may sign in:

| Role (`users.role`) | UI Label | Capabilities |
| --- | --- | --- |
| `head` | **Intern Head** | Full administrative access: manage staff users, batches, interns, mentor shuffles, 0–5 scoring, weighted scorecard & role fit, leave/WFH sync, workbook editing, use cases, and sending/scheduling emails. |
| `manager` | **Manager** | Same cohort & management access as Intern Head across Dashboard, Interns, Attendance, Scoring Scorecard, Learning, and Users. |
| `mentor` | **Mentor** | Restricted scope: sees only assigned interns (`interns.mentor_id` or `interns.second_mentor_id`), cannot view Scorecard/Top Scores ranking, and only edits subjects matching their slot ownership (First Mentor vs Second Mentor). |

Every state-changing operation (creating/deactivating users, changing mentor slots, saving scores, editing attendance, sending/scheduling emails) writes a record to `audit_log`.

---

## 2. Database Explained (Local Docker Postgres vs Production)

### Where the Data Lives

* **Local Development:** `docker-compose.yml` starts `postgres:16` on **`127.0.0.1:5434`** with named volume `pgdata`. Because `pgdata` lives outside Git, **each machine has its own PostgreSQL database** — code pushes do not copy database rows unless you export/dump or re-seed.
* **Production (Neon / Render PostgreSQL):** Set `DATABASE_URL` in your backend host environment variables (`postgresql+psycopg://user:password@host/dbname?sslmode=require`; standard `postgres://` or `postgresql://` URLs are automatically normalized in `backend/app/config.py`).

### Schema & Alembic Migrations

Database structure is managed by **`alembic`** (`0001_initial_schema.py` through `0013_schedule_merge_context.py`). Core tables:

* **People & Cohorts:** `users`, `batches`, `batch_mentors`, `interns`, `intern_notes`, `internship_status_history`, `internship_activities`
* **Mentor Rotation:** `rotation_batches`, `mentor_assignments`
* **Attendance & Leave:** `attendance_records`, `leave_records`, `wfh_records`
* **Scoring & Preferences:** `subtopics`, `subject_scores`, `subtopic_scores`, `app_settings`
* **Learning, Excel & Emails:** `learning_weeks`, `learning_topics`, `learning_resources`, `learning_workbooks`, `email_recipients`, `email_schedules`, `email_delivery_logs`, `use_cases`, `use_case_assignments`
* **Audit & Assistant:** `audit_log`, `notifications`, `assistant_logs`

### Essential Database Commands

```powershell
# 1. Start local PostgreSQL container (keeps existing data intact)
docker compose up -d db

# 2. Apply schema migrations (fresh DB or after pulling new commits)
cd backend
.\.venv\Scripts\alembic.exe upgrade head

# 3. Seed realistic demo data (DEV ONLY - refused automatically when APP_ENV=production)
.\.venv\Scripts\python.exe -m app.seed_demo

# OPTIONAL: Reset ONLY synthetic '@example.com' demo records (preserves real accounts/data)
.\.venv\Scripts\python.exe -m app.seed_demo --reset-dev
```

> **Backup Warning:** Never run `docker compose down -v` if you want to keep your local database! `-v` deletes `pgdata`. To take/restore a snapshot safely:
>
> ```powershell
> # Backup
> docker exec -t intern-track-db-1 pg_dump -U interntrack interntrack > backup.sql
>
> # Restore
> Get-Content backup.sql | docker exec -i intern-track-db-1 psql -U interntrack -d interntrack
> ```

---

## 3. Step-by-Step: Setting Up Google Cloud Project (Sign-In + Gmail + Sheets)

To enable **real Google Sign-In**, **real Gmail email delivery**, and **Google Sheets attendance sync**, set up one Google Cloud project.

### Step 3.1 Create Project & Enable APIs

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (for example **`InternTrack-Prod`**).
2. Go to **APIs & Services → Library**, search and click **Enable** on:
   * **Gmail API** *(needed for sending weekly & use-case emails)*
   * **Google Sheets API** *(needed only if syncing Leave/WFH Google Sheets)*
   *(Google Sign-In / Identity uses Google Identity Services and does not require enabling a separate library API.)*

### Step 3.2 Configure OAuth Consent Screen (Crucial for Testing!)

1. Go to **APIs & Services → OAuth consent screen** (or **Google Auth Platform → Branding / Audience**).
2. Choose **User Type: External** → Click **Create**.
3. Fill in:
   * **App name:** `InternTrack`
   * **User support email:** your Gmail address
   * **Developer contact email:** your Gmail address
4. Go to **Data Access / Scopes → Add or remove scopes** and add:
   * `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`
   * `https://www.googleapis.com/auth/gmail.send`
5. Go to **Audience / Test users**:
   * While the app is in **Testing** publishing status, **Google blocks any account not listed here with `Error 403: access_denied`!**
   * Add **every** real Gmail address that will test signing in OR sending Gmail emails (your personal Gmail, your manager's Gmail, mentor test Gmails).

### Step 3.3 Create OAuth Client ID (for Login & Gmail Refresh Token)

1. Go to **APIs & Services → Credentials → + Create Credentials → OAuth client ID**.
2. Application type: **Web application** (Name: `InternTrack Web`).
3. Under **Authorized JavaScript origins**, add every frontend URL you will open in a browser:
   * `http://localhost:5173`
   * `http://127.0.0.1:5173`
   * Your deployed frontend URL later (e.g., `https://interntrack-web.onrender.com` — **no trailing slash!**)
4. Under **Authorized redirect URIs**, add:
   * `https://developers.google.com/oauthplayground` *(used below in Step 4 to generate your `GMAIL_REFRESH_TOKEN`)*
   * Plus `http://localhost:5173` if needed.
5. Click **Create** and copy:
   * **Client ID** → `GOOGLE_CLIENT_ID` in `.env`
   * **Client Secret** → `GOOGLE_CLIENT_SECRET` in `.env`

> **How the frontend gets Google Sign-In:** You do **not** need a separate frontend OAuth env var. On page load, `LoginPage.tsx` calls `GET /auth/config`; when `GOOGLE_CLIENT_ID` is non-empty on the backend, the frontend automatically loads `https://accounts.google.com/gsi/client` and displays the **"Sign in with Google"** button. On login, `POST /auth/google` sends the Google ID token to `GoogleAuthAdapter`, which verifies `aud == GOOGLE_CLIENT_ID`, issuer, expiry, and `email_verified=true`, then checks your `users` allow-list.

### Step 3.4 Authorize Real Staff Users in InternTrack

Because InternTrack denies unknown Google accounts by default, register the real email IDs you want to allow in one of two ways:

* **Option A — Root `.env` bootstrap (`INITIAL_HEAD_EMAIL` & `BOOTSTRAP_USERS`):**

  ```env
  INITIAL_HEAD_EMAIL=your.head.email@gmail.com
  BOOTSTRAP_USERS=your.manager.email@gmail.com:manager:Manager Name;your.mentor.email@gmail.com:mentor:Mentor Name
  ```

  On backend startup (`lifespan` → `bootstrap_users_from_config`), InternTrack inserts or updates those staff accounts in the `users` table automatically (`head`, `manager`, or `mentor`). Also, even if `INITIAL_HEAD_EMAIL` is not yet seeded, signing in with Google using `INITIAL_HEAD_EMAIL` auto-creates that first `head` user.
* **Option B — From the UI (`My access → Manage Users → + Add Person`):** Sign in as Head/Manager and add any colleague's name, Gmail address, and role directly into `users`.

---

## 4. Real-Time Email Sending Setup (`GMAIL_SENDER` + `GMAIL_REFRESH_TOKEN`) & Safe Testing

### Step 4.1 Generate Your `GMAIL_REFRESH_TOKEN` (Using OAuth 2.0 Playground)

1. Open [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground/).
2. Click the **Settings gear icon** (top-right):
   * Check **Use your own OAuth credentials**.
   * Paste your **`GOOGLE_CLIENT_ID`** into *OAuth Client ID*.
   * Paste your **`GOOGLE_CLIENT_SECRET`** into *OAuth Client secret*.
3. In **Step 1 (Select & authorize APIs)** on the left:
   * Paste this exact scope in the input box at the bottom of Step 1:
     `https://www.googleapis.com/auth/gmail.send`
   * Click **Authorize APIs**.
4. Sign in with the **exact Gmail account you want emails to be sent FROM** (`GMAIL_SENDER`). Click *Continue / Allow*.
5. In **Step 2 (Exchange authorization code for tokens)**:
   * Click **Exchange authorization code for tokens**.
   * Copy the **`Refresh token`** value (`1//0...`).
6. Put these in root `.env`:

   ```env
   GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=GOCSPX-your-client-secret
   GMAIL_SENDER=your.sender.account@gmail.com
   GMAIL_REFRESH_TOKEN=1//0your-refresh-token
   ```

7. Restart the backend (`uvicorn`) so `settings` reloads `.env`.

### Step 4.2 Which Email IDs Are Used When Sending?

* **Sender (`From:`):** Always `GMAIL_SENDER` from `.env`.
* **Recipient (`To:`):**
  * **When clicking `Send Test`** in **Learning → Weekly Plan → Configure**: InternTrack sends **ONLY to the currently signed-in user's email (`actor.email`)** with `[TEST] ` prefixed to the subject and attaches the live multi-sheet `.xlsx` (`Learning_Material.xlsx`).
  * **When clicking `Send Now` or `Save & Schedule`**: InternTrack dispatches one personalized email (`To: <recipient>`, HTML clickable links, `[Intern Name]` replaced with recipient name, and attached multi-sheet `Learning_Material.xlsx`) to **every checkbox currently selected under `To` / `Edit Recipients`**.

### Step 4.3 IMPORTANT: How to Test Real Emails Safely Without Bouncing `@example.com`

Seeded demo interns have `@example.com` addresses (for example `aarav.sharma@example.com`). **Do NOT click `Send Now` with `@example.com` recipients checked** once real Gmail credentials are active — Gmail will deliver to external `@example.com` and generate bounce notices!

Instead, follow these two safe real-time testing workflows:

#### Test Flow A — Instant Single-Inbox Verification (`Send Test`) — Recommended First!

1. Sign in with **your real email ID** (via **Sign in with Google**, or in Dev Mode type the real email you put in `INITIAL_HEAD_EMAIL` — never `admin.dev@example.com` for email tests, because `Send Test` sends to whoever is logged in!).
2. Go to **Learning → Weekly Plan**, click **Configure** on **Week 2** (or any week).
3. Click **`Send Test`**.
4. **Expected Real-Time Result in Your Gmail Inbox:**
   * Subject: `[TEST] Week 2: SQL: Querying, Aggregations & Joins`
   * Personalized greeting addressed to your staff name (`Hi <Your Name>, ...`)
   * Clickable blue resource links (`<a href="...">`)
   * Attachment **`Learning_Material.xlsx`** containing **2 sheets**: `Pre-Induction` (Week 1) and `SQL` (Week 2).
   * Testing **Week 6 → `Send Test`** attaches the same filename **`Learning_Material.xlsx`** now containing **3 sheets**: `Pre-Induction`, `SQL` (Weeks 2–4), and `Python` (Week 6)!

#### Test Flow B — Full Multi-Recipient & Scheduled Auto-Dispatch Test (`Send Now` / `Save & Schedule`)

Gmail ignores `+something` before `@gmail.com`, delivering every alias straight back into your single inbox while InternTrack treats them as distinct intern addresses! Suppose your real Gmail is `alex.team@gmail.com`:

1. Open **Learning → Weekly Plan → Configure** on Week 2.
2. Click **Edit Recipients**, **uncheck / deselect all `@example.com` interns**, and click **+ Add recipient**:
   * Add `Alex Test One` → `alex.team+intern1@gmail.com` (`Intern`)
   * Add `Alex Test Two` → `alex.team+intern2@gmail.com` (`Intern`)
3. Make sure ONLY those two `+intern1` / `+intern2` checkboxes are checked (`To` bar shows only those two).
4. **To test instant send:** Click **`Send Now`** → Confirm dialog → Check `alex.team@gmail.com`: you receive **two separate personalized emails** (`Hi Alex Test One,` and `Hi Alex Test Two,`), each with multi-sheet `Learning_Material.xlsx`!
5. **To test automatic scheduler in real time:**
   * Open another week (e.g., Week 3), leave ONLY `+intern1` checked, set **Schedule** date = today and time = **2 minutes from now (IST)**, click **`Save & Schedule`**.
   * Keep the backend `uvicorn` running (`ENABLE_EMAIL_SCHEDULER=True` is the default, and its background loop `_email_scheduler_loop` checks every **60 seconds** when `GMAIL_REFRESH_TOKEN` and `GMAIL_SENDER` are set).
   * Wait ~2–3 minutes, refresh **Learning → Weekly Plan**: Week 3 status flips from **Scheduled** to **Sent**, and Week 3's email + `Learning_Material.xlsx` (`Pre-Induction`, `SQL` Weeks 2–3) arrives automatically in `alex.team@gmail.com`!

---

## 5. Step-by-Step: Google Sheets Attendance Sync (`Leave Tracker` & `WFH Tracker`)

If you maintain attendance in Google Sheets:

1. In Google Cloud Console → **APIs & Services → Credentials → + Create Credentials → Service Account** (name e.g. `interntrack-sheets`).
2. Open the new Service Account → **Keys → Add Key → Create new key → JSON** and download the `.json` file (store it **outside** the Git folder, or copy its compact single-line JSON).
3. Open your Google Sheet and copy its **Sheet ID** from the URL (`https://docs.google.com/spreadsheets/d/<GOOGLE_SHEET_ID>/edit`).
4. Share the Google Sheet (click **Share**) with the Service Account's `client_email` (`interntrack-sheets@...iam.gserviceaccount.com`) as **Viewer**.
5. Verify your sheet tabs & header names match `backend/app/adapters/sheets.py`:
   * **Tab 1 (`Leave Tracker`):** `Intern Name` (matching `interns.name` in InternTrack), `Requested Date`, `Leave Date` (accepted formats: `YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`, `DD-MM-YYYY`, `29 Oct 2026`), `Leave Type` (`Full Day` / `Half Day`), `Leave Category`, `Approver Name`, `Reason`, `Comments`.
   * **Tab 2 (`WFH Tracker`):** `Intern Name`, `WFH Date`, `Notes`.
6. Configure root `.env`:

   ```env
   GOOGLE_SHEET_ID=1AbC...yourSheetId
   GOOGLE_SHEET_RANGE=Leave Tracker!A:H
   GOOGLE_WFH_SHEET_RANGE=WFH Tracker!A:E
   GOOGLE_SERVICE_ACCOUNT_JSON=C:/secure-keys/interntrack-sa.json
   ```

   *(For Render/PaaS where there is no local file path, paste the entire JSON key on one line as the value of `GOOGLE_SERVICE_ACCOUNT_JSON`.)*
7. Open **Attendance** in InternTrack and click **`Sync now`**. Both tabs upsert idempotently (`leave_records` and `wfh_records` have unique constraints per `(intern_id, date)` so re-syncing never duplicates rows!).

---

## 6. Step-by-Step: Gemini AI Assistant Setup

1. Visit [Google AI Studio](https://aistudio.google.com/apikey) and click **Create API Key**.
2. Set in root `.env`:

   ```env
   GEMINI_API_KEY=AIza...your-api-key
   GEMINI_MODEL=gemini-2.5-flash
   ```

3. Restart the backend and click **`AI Assistant`** in the top header. Try asking: *"Who took the most leave in 2026 Batch?"* or *"Recommend role fit summary for active interns."* (All AI tool queries are read-only and enforce mentor vs manager permissions; do not feed sensitive PII outside your configured policy.)

---

## 7. Complete Example `.env` Template (Local Real-Time Testing)

```env
# PostgreSQL (Docker on localhost:5434)
POSTGRES_USER=interntrack
POSTGRES_PASSWORD=change_me
POSTGRES_DB=interntrack
POSTGRES_HOST=localhost
POSTGRES_PORT=5434

# App & JWT
APP_ENV=development
APP_TIMEZONE=Asia/Kolkata
FRONTEND_URL=http://localhost:5173
SECRET_KEY=use-a-long-32plus-char-random-hex-string-here
ACCESS_TOKEN_EXPIRE_MINUTES=720

# Google Sign-In & Bootstrap Staff
GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-example-secret
INITIAL_HEAD_EMAIL=your.head.email@gmail.com
BOOTSTRAP_USERS=your.manager.email@gmail.com:manager:Ops Manager;your.mentor.email@gmail.com:mentor:Tech Mentor

# Real Gmail Sending
GMAIL_SENDER=your.head.email@gmail.com
GMAIL_REFRESH_TOKEN=1//0example-refresh-token

# Google Sheets Attendance Sync (Optional)
GOOGLE_SHEET_ID=
GOOGLE_SHEET_RANGE=Leave Tracker!A:H
GOOGLE_WFH_SHEET_RANGE=WFH Tracker!A:E
GOOGLE_SERVICE_ACCOUNT_JSON=

# Gemini AI Assistant (Optional)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash

# Scheduled Jobs Secret (used by GitHub Actions -> /jobs/*)
JOB_TOKEN=use-another-long-random-token-here

# Curriculum Excel
TRAINING_MATERIAL_PATH=
LEARNING_ATTACHMENT_FILENAME=Learning_Material.xlsx
```

---

## 8. Deploying to Production (Render / Vercel + Neon + GitHub Actions)

`render.yaml` is already configured for a two-service Render setup (`interntrack-api` Python web service + `interntrack-web` static site with `/* -> /index.html` SPA rewrite).

1. **Create a Production Postgres Database** (on [Neon](https://neon.tech/) or Render Postgres) and copy the connection URL (`DATABASE_URL`).
2. **Deploy Backend (`interntrack-api`) & Frontend (`interntrack-web`):**
   * Backend sets `APP_ENV=production` (**crucial**: disables Dev Quick Sign-In and blocks `seed_demo.py`), `SECRET_KEY`, `DATABASE_URL`, `FRONTEND_URL` (exact deployed frontend URL), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `INITIAL_HEAD_EMAIL`, `GMAIL_SENDER`, `GMAIL_REFRESH_TOKEN`, `JOB_TOKEN`, plus optional Sheets/Gemini variables.
   * Frontend sets **`VITE_API_URL`** to your deployed backend URL (e.g., `https://interntrack-api.onrender.com`).
   * Add your deployed frontend URL to Google Cloud Console **Authorized JavaScript origins**!
   * Render runs `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT` on every deploy — your schema and default subtopics/curriculum seed automatically!
3. **Configure GitHub Actions Cron Jobs (`leave-sync.yml` & `weekly-email.yml`):**
   * In your GitHub repo **Settings → Secrets and variables → Actions**, create repository secrets:
     * `BACKEND_URL` = `https://your-backend-url` (no trailing slash)
     * `JOB_TOKEN` = exact same secret set in backend env vars
   * **Daily Leave Sync** runs daily at `19:00 IST` (`POST /jobs/leave-sync`).
   * **Weekly Email Dispatch** runs Mon–Fri at `09:00 IST` (`POST /jobs/dispatch-emails`) in addition to the backend's 60s scheduler loop.
   * You can also trigger either workflow manually anytime via **GitHub → Actions → Run workflow**.
4. **Before Sharing with Your Manager:**
   * If your OAuth Consent Screen is still in **Testing** mode, add your manager's Google email under **Test users** in Google Cloud Console.
   * Ensure your manager's email is added in `BOOTSTRAP_USERS` (`email:manager:Full Name`) or added in **My access → Manage Users → + Add Person**.
   * Verify `GET https://your-backend-url/health` returns `{"status": "ok"}`, open the frontend URL, sign in via **Sign in with Google**, import your real `Training_Material.xlsx` via **Learning → Excel Workbook → Open .xlsx → Save Excel** (if using a clean production DB), and add your real cohort interns via **Interns → + Add Person** (or bulk paste).
