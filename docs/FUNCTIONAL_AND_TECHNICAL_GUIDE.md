# InternTrack — Complete Functional & Technical Reference (v2)

This document details InternTrack's architecture, visual design tokens, RBAC rules, domain rules, API endpoints, and PostgreSQL schema as of **Version 2 (`0009_v2_refinements`)**.

---

## 1. Navigation & Layout Architecture (`Change 9`)

InternTrack uses a fixed sticky desktop sidebar (`lg:w-60`, independent scrolling `<nav>`) paired with a sticky global top bar (`Layout.tsx`) and scrollable main viewport:
1. **Dashboard (`/`)** — `DashboardPage.tsx` & `ProgrammeStructureModal.tsx`
2. **Interns (`/interns`)** — `InternsPage.tsx`, `InternDetailModal.tsx`, `MentorAllocationModal.tsx`, plus shared `AddPersonModal.tsx` & `PastePeopleModal.tsx`
3. **Attendance (`/attendance`)** — `AttendancePage.tsx`
4. **Scoring (`/scoring`)** — `ScoringPage.tsx` (sharing `InternScoringPanel.tsx` with `InternDetailModal.tsx`)
5. **Learning (`/learning`)** — `LearningCommunicationsPage.tsx` (Head/Manager only)
6. **Users (`/users`)** — `UsersPage.tsx` (Head/Manager only)

Global topbar utilities across every page:
- **Batch selector** (`BatchProvider`): scopes Dashboard, Interns, Attendance, and Scoring views to the chosen batch (default: current batch `is_current=true`).
- **AI Assistant drawer** (`AiAssistantDrawer.tsx`), **Notifications & Audit popover** (`NotificationPopover.tsx`), and **My Access** role popover.
- Mobile (`<1024px`): sidebar collapses into a responsive slide-out menu drawer.

---

## 2. Design System, Reusable Components & Confirmations

### 2.1 Dark Teal Theme (`frontend/tailwind.config.js` & `frontend/src/index.css`)
- **Sidebar**: Gradient `#0A2A33` -> `#0B3A4A`, teal accent bar `#14B8A6`.
- **Primary**: `#0F766E` (`hover #115E59`, `pressed #134E4A`), page surface `#EEF4F5`, white cards with `#D5E3E6` borders, slate-teal primary ink `#0F2A33`.
- **Zero decorative charts**: Charting libraries (`recharts`, `@xyflow/react`, `dagre`) were removed cleanly in v2.

### 2.2 Shared UI Primitives
- **`ConfirmDialog.tsx` + `useConfirm()` (`Change 6`)**: Single reusable dialog & provider handling standard confirms, destructive red confirms (auto-focusing **Cancel**, Esc/Cancel dismissal, async double-submit lock), mandatory-note confirms (confirm button disabled until note is non-empty), and intern exit fields (`exitDate` + mandatory `note`).
- **`TealSelect.tsx`**: Accessible searchable dropdown supporting single & multi-select, keyboard navigation, and `"No results"` empty state.
- **`DataTable.tsx`**: Sortable sticky-header table with search, pagination (`pageSize = 15`), and responsive overflow.
- **`InternScoringPanel.tsx`**: Single scoring component rendered both in `/scoring` and inside **Intern Profile → Scores** with zero duplicated logic.

---

## 3. Role-Based Access Control (Backend-Enforced)

Enforced in `backend/app/api/deps.py`, `services/access_control.py`, and route/service layers:

| Capability | Intern Head (`head`) | Manager (`manager`) | Mentor (`mentor`) | Intern (`intern`) |
| --- | :---: | :---: | :---: | :---: |
| Portal sign-in | Yes | Yes | Yes | Disabled (`403`) |
| Dashboard metrics & Top 3 by score | Global + Top 3 | Global + Top 3 | Own mentees only (NO scores/ranking) | N/A |
| Add/Edit people, Paste Excel, Deactivate/Reactivate | Yes | Yes | No (`403`) | N/A |
| Interns table & profile edit | All (Edit) | All (Edit) | Own mentees (View + Notes) | N/A |
| Mentor Shuffle & `batch_mentors` | Full | Full | View only | N/A |
| Attendance Summary, Sync, Add/Delete | Full | Full | Own mentees (View only) | N/A |
| Scoring (`/scoring/interns`, submit `1–5`) | All | All | Own current mentees + own entries only | N/A |
| Scorecard, Weighted Totals, Ranking & Advisory Role Fit | Yes | Yes | Strictly Forbidden (`403`) | N/A |
| Learning Weekly Plan, Workbook & Use Cases | Full | Full | No (`403`) | N/A |

**Safeguards**: Users cannot deactivate or demote themselves (`409`); the last active Manager / Intern Head cannot be deactivated or demoted (`409`); staff deactivation requires a non-empty `note`; all actions write append-only records to `audit_logs`.

---

## 4. Screen Specifications & Business Rules

### 4.1 Dashboard (`GET /dashboard/summary?batch_id=...`)
- **Standard Intern Statuses**: `selected`, `active`, `completed`, `resigned`, `terminated` (domain normalizer aliases legacy strings such as `"On progress"` -> `"active"` and `"Left on their own"` -> `"resigned"`).
- **Program Progress**: Anchored to batch `start_date` over 26 weeks (`Week N of 26`), shows this week's range & topics, completed weeks with dates, next scheduled email date, `"Today: X on leave, Y WFH"`, and opens **Week List**.
- **Top 3 Leave & WFH**: Handles ties fairly and returns `[]` cleanly when all counts are `0`.

### 4.2 Attendance (`GET /attendance/summary` & `GET /attendance/interns/{id}`)
- Elapsed working days count Mon–Fri between `intern.start_date` and `min(today, exit_date/end_date)` excluding fixed public holidays (`domain/leave.py::count_working_days_elapsed`).
- Supported leave types: `sick`, `casual`, `optional`, `planned`, `college`, `other`.
- Drawer shows totals by type and entries newest-first grouped by calendar month.

### 4.3 Scoring (`scoring_service.py`, `api/scoring.py`)
- Scale strictly `1..5` (validated in schema and domain). Server automatically sets `assessment_date = today_in_tz()`.
- Submissions append new rows (`subject_scores` / `subtopic_scores`), keeping full version history while aggregating latest per mentor/subject.
- **Scorecard** (`GET /scoring/scorecard`, `PUT /scoring/weights`): Computes weighted totals (`app_settings` key `"score_weights"`, default `Excel 0.25 / SQL 0.40 / Python 0.35`) and advisory role-fit text (`"Recommended for <Role> based on Excel X, SQL Y, Python Z. Advisory only. The Manager decides."`).

### 4.4 Confidential Curriculum Loading (`Change 5`)
- `curriculum_extractor.py` reads `.xlsx` only from external `TRAINING_MATERIAL_PATH` (empty in `.env.example`, never committed).
- When missing/unconfigured, logs cleanly, keeps all screens operational without leaking file paths, and allows Head/Manager `.xlsx` uploads directly into `learning_workbooks` (`bytea`).
- Pytest uses a synthetic tiny fixture at `backend/tests/fixtures/sample_curriculum.xlsx`.

---

## 5. PostgreSQL Database Schema (`0009_v2_refinements`)

| Table | Purpose & V2 Changes |
| --- | --- |
| `batches` | `name`, `programme_year`, `start_date`, `end_date`, `is_active`, **`is_current`** |
| `users` | `email` (unique CI), `name`, `role` (`head|manager|mentor|intern`), `is_active`, **`deactivated_at`**, **`deactivation_note`** |
| `batch_mentors` | Composite PK `(batch_id, mentor_id)` linking mentors to batches |
| `interns` | Standard 5 `status` values, `batch_id`, `mentor_id`, `second_mentor_id`, **`exit_date`**, **`exit_note`**, `department_allocation` |
| `rotation_batches`, `mentor_assignments` | Phase 1 / 2 mentor allocation batches (**`shuffle_seed`** stored on `rotation_batches`) |
| `attendance_records`, `leave_records`, `wfh_records` | Reconciled daily logs, synced leave & WFH sheets |
| `subtopics`, `subtopic_scores`, `subject_scores` | `1..5` append-only versioned scoring with `mentor_id` & `phase` isolation |
| `learning_weeks`, `learning_topics`, `learning_resources`, `learning_workbooks` | 26-week schedule, 4-sheet workbook rows, and DB-stored `.xlsx` binary |
| `use_cases`, `use_case_assignments` | Batch-scoped use-case bank (`seq` 1, 2, 3) & confirmed assignments |
| `email_schedules`, `email_recipients`, `email_delivery_logs` | Automated/scheduled queue with duplicate protection & retry |
| `app_settings`, `audit_logs`, `notifications`, `internship_status_history`, `internship_activities`, `intern_notes`, `assistant_logs` | Persistent settings (`score_weights`, `role_fit_weights`), audit trail, notifications & AI tool logs |

---

## 6. User Stories & Acceptance Criteria (`Changes 1–9`)

| Area | User Story | Verified Acceptance Criteria |
| --- | --- | --- |
| **Change 1 — Dashboard** | As a Manager/Head or Mentor, I want a concise chartless summary so I see cohort status, weekly progress, pending mentor ratings, and attendance outliers immediately. | Compact KPI strip (`Selected`, `Active`, `Completed`, `Resigned`, `Terminated`) links to `/interns?status=...`; `Week N of 26` + `"Today: X on leave, Y WFH"` + **Week List** print modal render with zero chart packages; Mentors never see **Top 3 by Average Score** (`[]` in API and hidden in UI); Leave/WFH top-3 handle ties and render empty cleanly at `0`. |
| **Change 2 — Attendance** | As a coordinator or Mentor, I want per-intern Leave and WFH percentages instead of a cluttered daily grid so attendance risk is easy to scan. | Table displays Leave days & %, WFH days & % over elapsed Mon–Fri working days excluding fixed public holidays (`domain/leave.py::count_working_days_elapsed`), breakdown summary, `On Leave Today` / `WFH Today` cards, Google Sheet **Sync now**, and a monthly-grouped slide-over drawer. |
| **Change 3 — Scoring** | As a Mentor or Manager, I want one dedicated **Scoring** workspace reused inside Intern Profiles with append-only history and configurable Scorecard/Role Fit. | `/scoring` and **Intern Profile → Scores** share `InternScoringPanel.tsx`; ratings accept strictly `1–5`; assessment date is stamped server-side; saving appends a new version after confirmation; Scorecard tab (`GET /scoring/scorecard`, `PUT /scoring/weights`, `GET/PUT /scoring/role-fit-weights`) returns `403` for Mentors. |
| **Change 4 — People & Safeguards** | As a Manager/Head, I want one adaptive Add Person flow, Excel paste import, and strict deactivation safeguards so allow-list state stays safe and auditable. | `AddPersonModal` adapts fields by role with **Save** & **Save and add another**; `PastePeopleModal` validates rows per line and imports valid rows; `intern` portal sign-in returns `403`; self-deactivation/demotion and removing the last Head/Manager return `409`; exit dates/notes required on `Resigned`/`Terminated`; all mutations write `audit_logs`. |
| **Change 5 — Workbook Safety** | As a repository maintainer, I want real curriculum `.xlsx` files excluded from Git while the app degrades cleanly if no workbook is configured. | `.gitignore` blocks `*.xlsx` (except synthetic `backend/tests/fixtures/sample_curriculum.xlsx`); `TRAINING_MATERIAL_PATH` defaults blank in `.env.example` and never leaks paths in API/UI responses. |
| **Change 6 — Confirmations** | As any portal user, I want consistent confirmation dialogs before state-changing or destructive actions to avoid accidental edits or removals. | Shared `ConfirmDialog` + `useConfirm()` renders across Users, Interns, Shuffle, Scoring, and Learning; destructive confirms style red and focus **Cancel**; Esc/Cancel dismiss cleanly; mandatory note/exit date fields keep confirm disabled until completed. |
| **Change 7 — Intern Profile** | As a reviewer, I want one **Open** action per row and a unified profile with single **Edit** mode instead of duplicate drawers and buttons. | Interns table exposes a single **Open** action (no Export CSV or Quick Jump); **InternDetailModal** uses in-place editing with confirmation when dates or status change. |
| **Change 8 — Compact Modals & Use Cases** | As a laptop user (`1366×768`), I want modals and Learning Use Cases bounded neatly so primary buttons stay visible without endless page scroll. | `MentorAllocationModal` is capped (`85vh`) with full-screen expand, sticky header/footer (**Approve** & **Reshuffle** always visible), `shuffle_seed`, and `"No repeat"` checks; Use Cases run in 3 ordered steps (`1 · Library`, `2 · Assign`, `3 · Confirmed`) with 15-row pagination. |
| **Change 9 — Fixed Navigation** | As any user on desktop or mobile, I want the dark-teal sidebar and batch selector anchored persistently while only content scrolls. | `Layout.tsx` fixes `lg:w-60` sidebar (`h-screen`) + sticky topbar (`BatchProvider`), scrolling only `<main>` on desktop and collapsing into a mobile drawer at `<1024px`. |

---

## 7. CI/CD & Production Deployment

- **Continuous Integration ([.github/workflows/ci.yml](file:///c:/Users/Admin/intern-track/.github/workflows/ci.yml))**: Runs `ruff check .` and `pytest -v` on `backend/`, plus `npm install`, `npm run build` (`tsc && vite build`), and `npm test` (`vitest run`) on `frontend/`.
- **Scheduled Jobs**:
  - [.github/workflows/leave-sync.yml](file:///c:/Users/Admin/intern-track/.github/workflows/leave-sync.yml) triggers `POST /jobs/leave-sync` daily at `13:30 UTC` (`19:00 IST`) using `X-Job-Token`.
  - [.github/workflows/weekly-email.yml](file:///c:/Users/Admin/intern-track/.github/workflows/weekly-email.yml) triggers `POST /jobs/dispatch-emails` on schedule using `X-Job-Token`.
- **Render Blueprint ([render.yaml](file:///c:/Users/Admin/intern-track/render.yaml))**:
  - `interntrack-api` (`backend/`): Python web service running `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT` with `/health` check.
  - `interntrack-web` (`frontend/`): Static site building `npm install && npm run build` (`dist/`), SPA rewrite rule (`/* -> /index.html`), and `VITE_API_URL` pointing to `interntrack-api`.
