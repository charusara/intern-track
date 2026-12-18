# InternTrack — Complete Functional & Technical Implementation Reference

This document describes the exact implemented architecture, navigation, UI/UX design system, role-based security rules, business logic, API contracts, and PostgreSQL schema of InternTrack.

---

## 1. Navigation & Three-Section Application Architecture

InternTrack uses a compact sidebar + topbar shell (`frontend/src/components/Layout.tsx`, `frontend/src/App.tsx`) with **only three primary navigation sections**:

1. **Dashboard (`/dashboard`)** — `DashboardPage.tsx`
2. **Interns (`/interns`)** — `InternsPage.tsx` (with `InternDetailModal.tsx` and `MentorAllocationModal.tsx`)
3. **Learning & Communications (`/learning`)** — `LearningCommunicationsPage.tsx`

Contextual features intentionally live inside modals, drawers, popovers, and sub-tabs rather than separate pages:
- **Notifications & Audit Trail**: Bell icon popover (`NotificationPopover.tsx`) with unread badge, notifications (`mark read` / `mark all read`), email delivery notifications, and Intern Head audit log modal view.
- **AI Programme Assistant**: Slide-over drawer (`AiAssistantDrawer.tsx`) accessible from the header across all views.
- **Individual Intern Profile, Attendance, Leave & Scoring**: Tabbed detail modal (`InternDetailModal.tsx`) opened directly from the Interns table or Quick Jump combobox.
- **Mentor Allocation & Batch Shuffling**: Dedicated tree/shuffle modal (`MentorAllocationModal.tsx`) opened from Dashboard or Interns.
- **Weekly Curriculum & Email Configuration**: Configuration modal (`LearningCommunicationsPage.tsx`) opened by clicking any week.

---

## 2. Centralised Teal-First UI/UX & Custom Controls

### 2.1 Design Tokens (`frontend/src/styles/tokens.css` & `frontend/src/index.css`)
All pages, modals, drawers, tables, forms, badges, and buttons share centralised CSS custom properties:
- `--color-primary`: `#0F766E` (Primary Teal)
- `--color-primary-dark`: `#115E59` (Deep Teal for hover/active highlights and deep accent text)
- `--color-teal-soft`: `#E6F4F1` (Light Teal for selected items, active tabs, and soft highlights)
- `--color-bg`: `#F8FAFA` (Main off-white neutral background)
- `--color-surface`: `#FFFFFF` (Cards, tables, modals, dropdown popovers)
- `--color-text`: `#1F2937` (Primary charcoal text)
- `--color-text-secondary`: `#64748B` (Muted slate grey secondary text)
- `--color-border`: `#E2E8F0` & `--color-border-strong`: `#CBD5E1`
- `--color-danger-bg`: `#FEF2F2`, `--color-danger-text`: `#991B1B`, `--color-danger-border`: `#FECACA` (Visually distinct error styling so failures are never confused with teal success states)
- Global `accent-color: var(--color-primary)` and teal `:focus-visible` outlines eliminate OS bright-blue focus highlights.

### 2.2 Accessible Custom Dropdown / Combobox (`frontend/src/components/TealSelect.tsx`)
All native `<select>` elements across the application were replaced by `<TealSelect />`:
- Implements ARIA `combobox`, `listbox`, `option`, `aria-expanded`, and `aria-activedescendant`.
- Supports both compact selectors (`searchable={false}` for Status, Sort By, Department Allocation, Rotation Phase, Role, Attendance Status, Overall Score) and searchable dropdowns (`searchable={true}` opening an in-popover filter input for Mentors, Intern Quick Jump, Use-Case assignment edits, and AI Role Suitability).
- Uses Light Teal (`#E6F4F1`) + Deep Teal (`#115E59`) for selected, hovered, and keyboard-highlighted options (`ArrowUp`, `ArrowDown`, `Home`, `End`, `Enter`, `Escape`, `Tab`), closes on click/tap outside, and shows an explicit empty-results message when no options match.

---

## 3. Role-Based Access Control (Backend-Enforced)

Permissions are enforced at every API dependency (`backend/app/api/deps.py`) and service/access helper (`backend/app/services/access_control.py`, `backend/app/services/people_service.py`, `backend/app/services/scoring_service.py`, `backend/app/services/assistant_service.py`), never solely in UI visibility:

| Capability | Intern Head (`head`) | Mentor (`mentor`) | Intern (`intern`) |
| --- | :---: | :---: | :---: |
| Dashboard metrics & highlights | Global cohort | Strictly assigned interns | Own profile & progress |
| Intern search & directory | All interns | Assigned interns only | Own record only |
| Lifecycle status transitions & audit | Yes (logged with actor & timestamp) | Read-only (assigned interns) | Own status only |
| Department allocation (`Data Engineering`, `Power BI`, `Data Science`) | Yes | No (`403`) | No (`403`) |
| Mentor allocation & shuffle | Yes (batch-wise preview & confirm) | View hierarchy only | No (`403`) |
| Attendance & Leave details | Full cohort + sync | Assigned interns (view) | Own records (view) |
| Subject & Topic scoring | All interns | Assigned interns only (`403` otherwise) | Own scores (read-only) |
| Global performance rankings | Yes | Scoped strictly to assigned interns | Own metrics only |
| Learning Plan, 4 Workbook Sheets, Use Cases & Email Scheduling | Full management & dispatch | No (`403`) | No (`403`) |
| AI Programme Assistant | Full cohort queries & role recommendations | Queries strictly scoped to own assigned interns | Own data only |

**Batch-Level Mentor Isolation**: Mentor authorization checks actual intern assignments (`intern.mentor_id == user.id OR intern.second_mentor_id == user.id`), never batch membership alone.

---

## 4. Screen-by-Screen Functional Logic

### 4.1 Dashboard (`DashboardPage.tsx` → `GET /dashboard/summary`)
- **Five reconciled status/mentor metrics**: Total Interns, Active Interns, Upcoming Interns, Completed Interns, and Mentors (`assigned / total`). Other statuses (`on_hold`, `withdrawn`, `terminated`) reconcile via `on_hold_interns + withdrawn_interns + terminated_interns`.
- **Performance Overview**: Overall aggregate score, Top Performers list, Subject-wise Highlights (`Excel`, `SQL`, `Python`), chronological Assessment Performance Trends, and Mentor Insights (for Intern Head).
- Zero hardcoded metrics; explicit error + Retry UI on API failures.

### 4.2 Interns (`InternsPage.tsx`, `InternDetailModal.tsx`, `MentorAllocationModal.tsx`)
- **Unified Responsive Toolbar (`.interns-toolbar`)**:
  - **Search**: Matches Intern Name, Intern ID (`intern_code`), or Mentor Name (`GET /people/interns/search`).
  - **Status Filter**: Compact `TealSelect` (`All Statuses`, `Upcoming`, `Active`, `On Hold`, `Completed`, `Withdrawn`, `Terminated`).
  - **Sort By**: `Name`, `Intern ID`, or `Status` + `↑ Asc` / `↓ Desc` direction toggle.
  - **Filter by Mentor**: Single searchable `TealSelect` searching mentors by name (showing assigned intern count and names) + `"All Mentors"` reset.
  - **Quick Jump to Intern**: Single searchable Action `TealSelect` searching by intern name or `intern_code` and immediately opening `InternDetailModal`.
- **Intern Detail Modal Tabs**:
  1. **Overview & Allocations**: Basic info, First/Second Mentor assignment + allocation history, Head-only post-3-month Department Allocation (`Data Engineering` / `Power BI` / `Data Science`), Head-only Lifecycle Status transition form + Status History timeline, and Internal Notes (`intern_notes` with author + timestamp).
  2. **Attendance**: Total working days, days present, days absent, attendance %, record history, and Head form to record `present` / `half_day` / `absent` / `leave`.
  3. **Leave Tracker**: Individual-intern total leave days, breakdown by leave category, and clickable detailed leave rows.
  4. **Performance Scoring**: Organized by `Excel`, `SQL`, and `Python` with collapsible topic groups, compact `0–5` subtopic inputs, overall subject ratings, assessment dates, comments, improvement areas, and timestamped score history. Missing/unscored topics are excluded (`null`) rather than treated as `0`. Overall ranking averages valid subject scores with `subtopic_average` tie-breaking.
- **Mentor Allocation Modal**: Displays Batch 1, Batch 2, and additional batches as collapsible Mentor → Intern trees. Head clicks **Shuffle Allocations**, selects Phase (`1` or `2`, avoiding Phase 1 mentors in Phase 2) and eligible mentors, previews balanced proposed assignments, optionally edits individual mentors in-table, and confirms atomically in one database transaction. Uses confirmation timestamp as allocation date (falling back to configured batch start date).

### 4.3 Learning & Communications (`LearningCommunicationsPage.tsx`)
- **Sub-tab 1: Weekly Curriculum & Emails (`/learning-plan/weeks`)**:
  - Driven by exact workbook weeks (`Training Material(1).xlsx`), preserving gaps (Weeks `5` and `9`).
  - Configurable programme year and working-day batch start date (default first working day of Feb 2027 via `first_working_day_of_february`).
  - Clicking a week opens the configuration modal (`Learning Content` editor, `Resources`, `Email Preview & Schedule` defaulting to Friday 09:30 AM IST, and `Confirm & Save`), downloadable as PDF or Markdown/DOCX (`GET /learning-plan/weeks/{week}/download`), with per-recipient editing (`email_recipients`), preview before scheduling, and delivery logs preventing duplicate sends.
- **Sub-tab 2: Workbook Sheets (4) (`/learning-plan/sheets`)**:
  - Exposes all 4 original workbook tabs directly from PostgreSQL (`learning_weeks`, `learning_topics`, `learning_resources` tagged by `source_sheet`):
    1. `Pre-Induction (Soft Skills, Exc` (10 topics)
    2. `SQL & Python` (48 topics across Weeks 2, 3, 4, 6, 7, 8)
    3. `Data Fundamentatls` (24 topics in Week 10)
    4. `Online Resource` (52 mapped rows including `"Tables and Database"`)
  - Includes per-sheet search filtering and clickable external links.
- **Sub-tab 3: Practical Use Cases (`/learning-plan/use-cases/*`)**:
  - Prepares `X + 2` use cases per technology (`Excel`, `SQL`, `Python`) for `X` eligible interns in scope.
  - Supports **Shuffle**, manual inline assignment edits via `TealSelect`, atomic confirmation, customizable Markdown documentation template (`Intern Information`, `Problem Statement`, `Business Understanding`, `Requirements`, `Approach`, `Implementation`, `Results`, `Conclusion`), per-technology and combined CSV export, and preview-confirmed individual assignment email distribution.

### 4.4 AI Programme Assistant (`AiAssistantDrawer.tsx` → `/assistant/*`)
- Powered by Google Gemini (`backend/app/adapters/gemini.py`) using strictly bounded Python tool callbacks scoped to `requesting_user`: cohort overview, intern scores & trends, attendance, leave summaries, mentor comments, rule-based early warnings, and explainable Role Suitability recommendations (`Data Engineering`, `Power BI`, `Data Science` with supporting evidence, strengths, improvement areas, and confidence).
- Never sends unrestricted SQL or exposes unauthorized interns' scores/emails; returns a clear refusal or data-insufficiency explanation when assessment records are missing.

---

## 5. Cleaned PostgreSQL Schema & Migrations (`0005_clean_schema`)

Redundant legacy tables (`departments`, `teams`, `holidays`, `plan_templates`, `programme_config`, `email_log`) and unused `department_id`/`team_id` columns on `users` and `interns` have been removed cleanly via [0005_clean_schema_and_relationships.py](file:///c:/Users/Admin/intern-track/backend/alembic/versions/0005_clean_schema_and_relationships.py).

| Table | Role | Key Relationships & Constraints |
| --- | --- | --- |
| `users` | Login allow-list & RBAC roles | Unique & indexed `email`; indexed `role` |
| `batches` | Cohort batches (Batch 1, Batch 2, ...) | Unique `code`, `name`; indexed `programme_year` |
| `interns` | Intern profile, lifecycle & allocations | FKs: `batch_id -> batches.id`, `mentor_id -> users.id`, `second_mentor_id -> users.id`; `department_allocation` (post-3m Head choice) |
| `attendance_records` | Daily attendance logs | FK: `intern_id -> interns.id`; Unique `(intern_id, date)` |
| `leave_records` | Synced leave tracker rows | FK: `intern_id -> interns.id`; Unique `(intern_id, date)` |
| `intern_notes` | Timestamped mentor/head notes | FKs: `intern_id -> interns.id`, `author_id -> users.id` |
| `internship_status_history` | Lifecycle change audit trail | FKs: `intern_id -> interns.id`, `changed_by -> users.id` |
| `internship_activities` | Cohort timeline events | FKs: `intern_id -> interns.id`, `actor_id -> users.id` |
| `rotation_batches` | Confirmed mentor allocation runs | FKs: `cohort_batch_id -> batches.id`, `created_by`, `confirmed_by -> users.id` |
| `mentor_assignments` | Mentor ↔ Intern history by phase & role | FKs: `batch_id`, `intern_id`, `mentor_id`; Unique `(batch_id, intern_id, mentor_role)` |
| `subtopics`, `subtopic_scores`, `subject_scores` | Excel/SQL/Python curriculum scoring & history | FKs: `intern_id -> interns.id`, `mentor_id -> users.id`, `subtopic_id -> subtopics.id` |
| `learning_weeks`, `learning_topics`, `learning_resources` | 4-sheet `Training Material(1).xlsx` curriculum | FKs with `ON DELETE CASCADE`; `source_sheet` indexed on topics & resources |
| `use_cases`, `use_case_assignments` | `X + 2` practical assignments per technology | FKs: `batch_id`, `intern_id`, `use_case_id`; Unique `(batch_id, technology, intern_id)` |
| `email_schedules`, `email_recipients`, `email_delivery_logs` | Weekly & use-case email queue, recipient list & send audit | FKs: `week_id`, `batch_id`, `schedule_id`; duplicate-send guard & retry count |
| `notifications`, `audit_logs`, `assistant_logs` | Bell notifications, security audit & AI query log | FKs to `users.id` |
