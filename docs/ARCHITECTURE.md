# InternTrack — Architecture & Design System (`v1.1.1`)

## 1. Layered Backend Architecture

Requests flow strictly one way:

```text
HTTP Request -> Security Headers / Request-ID Middleware -> api/ (FastAPI routers, Pydantic validation, auth dependencies)
             -> services/ (business workflows, RBAC, transactions, audit logging)
             -> domain/ (pure business rules, zero DB imports)
             -> repositories/ (SQLAlchemy 2 queries, eager loading, upserts)
             -> models/ (PostgreSQL schema constraints, indexes, relationships)
```

External integrations live in `backend/app/adapters/` (`google_auth.py`, `gmail.py`, `sheets.py`, `gemini.py`).

## 2. Folder Structure

```text
intern-track/
├── .env.example                 # Root environment template (single source)
├── .pre-commit-config.yaml      # Ruff, formatting, hygiene & secret checks
├── .github/workflows/           # ci.yml, leave-sync.yml, weekly-email.yml
├── .github/pull_request_template.md
├── CHANGELOG.md
├── docker-compose.yml           # Local PostgreSQL 16 (port 5434)
├── render.yaml                  # Render blueprint (interntrack-api + interntrack-web)
├── backend/
│   ├── alembic/versions/        # 0001_initial_schema through 0012_schedule_attachment_blob
│   ├── app/
│   │   ├── api/                 # HTTP routes & shared RBAC dependencies (deps.py)
│   │   ├── services/            # Workflows (access_control, people, rotation, scoring, dashboard, attendance, learning_plan, assistant, seed)
│   │   ├── domain/              # Pure rules (scoring, lifecycle, leave, rotation, dates)
│   │   ├── repositories/        # SQLAlchemy 2 repositories
│   │   ├── models/              # ORM models
│   │   ├── schemas/             # Pydantic request/response schemas
│   │   └── adapters/            # Google OAuth, Gmail, Sheets, Gemini
│   └── tests/                   # 51 pytest unit & integration tests + synthetic sample_curriculum.xlsx fixture
├── docs/
│   ├── ARCHITECTURE.md
│   ├── USER_GUIDE.md
│   └── DEPLOYMENT.md
└── frontend/
    └── src/
        ├── tokens.css           # Single design tokens CSS variables file (RGB channels)
        ├── index.css            # Imports tokens.css + Tailwind layers
        ├── components/          # Layout, ui, ConfirmDialog, DataTable, Select, InternScoringPanel, Modal, Drawer, StatusBadge, FormField, EmptyState, ErrorBoundary
        ├── features/            # Dashboard, Interns, Attendance, Scoring, Learning, Users, Auth, Assistant, Notifications
        └── lib/                 # api.ts, auth.tsx, batch.tsx, types.ts
```

## 3. Core Database Tables (`0012_schedule_attachment_blob`)

| Table | Purpose & Key Constraints |
| --- | --- |
| `batches` | `name`, `programme_year`, `start_date`, `end_date`, `is_active`, `is_current` |
| `users` | Staff login accounts only (`role`: `head`, `manager`, `mentor`), `email` unique CI, `is_active`, `deactivated_at`, `deactivation_note` |
| `batch_mentors` | Composite PK `(batch_id, mentor_id)` linking mentors to batches |
| `interns` | Intern records (**no login**): `intern_code`, `email`, `status` (`selected`, `active`, `completed`, `resigned`, `terminated`), `batch_id`, `mentor_id` (first slot), `second_mentor_id` (second slot), `exit_date`, `exit_note`, `department_allocation` |
| `rotation_batches`, `mentor_assignments` | Phase 1 / Phase 2 mentor allocation batches (`shuffle_seed` stored) and assignment history |
| `attendance_records`, `leave_records`, `wfh_records` | Daily attendance, leave (`sick`, `casual`, `optional`, `planned`, `college`, `other`), and WFH records |
| `subtopics` | Editable rubric catalog across **4 subjects**: `Excel`, `SQL`, `Python`, `Data Fundamentals` |
| `subtopic_scores` | **Single current score** per `(intern_id, subtopic_id)` (`UNIQUE`), `CHECK (score >= 0 AND score <= 5)`, `saved_by`, `updated_at` |
| `subject_scores` | **Single current score** per `(intern_id, subject)` (`UNIQUE`), `CHECK (score >= 0 AND score <= 5)`, `saved_by`, `updated_at` |
| `learning_weeks`, `learning_topics`, `learning_resources`, `learning_workbooks` | 26-week schedule, topic resource links, and editable `.xlsx` workbooks (`/learning-plan/workbook/grid`) |
| `use_cases`, `use_case_assignments` | Batch-scoped use-case bank (`seq` 1, 2, 3) and confirmed assignments |
| `email_schedules`, `email_recipients`, `email_delivery_logs` | Scheduled & custom email queue with duplicate protection, `merge_context_json` for per-recipient Excel placeholder substitution, cumulative/workbook `.xlsx` attachment snapshot, and per-recipient delivery logs |
| `app_settings`, `audit_logs`, `notifications`, `internship_status_history`, `internship_activities`, `intern_notes`, `assistant_logs` | Persistent settings (`score_weights`, `role_fit_weights`), append-only audit trail, notifications, status/activity history, and AI query logs |

## 4. Role & Permission Matrix

| Capability | Head (`head`) | Manager (`manager`) | Mentor (`mentor`) |
| --- | :---: | :---: | :---: |
| Sign in to portal | Yes | Yes | Yes |
| View Dashboard & KPIs | Global | Global | Assigned interns only (**no Top Scores**) |
| Manage Staff Users (`Users`) | Yes | Yes | No (`403`) |
| Create/Edit Intern Records | Yes | Yes | View assigned + notes only |
| Change Mentor Slots (`PATCH /people/interns/{id}/mentors`) | Yes | Yes | No (`403`) |
| Mentor Shuffle & Allocation | Full | Full | View only |
| Attendance Summary / Sync / Entry | Full | Full | View assigned only |
| Edit Scores (`Excel`, `SQL`) | Yes | Yes | First mentor slot only (`403` otherwise) |
| Edit Scores (`Python`, `Data Fundamentals`) | Yes | Yes | Second mentor slot only (`403` otherwise) |
| Scorecard, Weights, Rankings & Role Fit | Yes | Yes | No (`403`) |
| Learning Weekly Plan, Workbook & Use Cases | Full | Full | No (`403`) |

## 5. Security Model

- **Authentication**: HS256 JWT issued after Google ID token verification (or dev login strictly when `APP_ENV=development`). Every request reloads the user from PostgreSQL so deactivation applies immediately (`403`).
- **Authorization**: Deny-by-default FastAPI dependencies (`get_current_user`, `require_head_or_manager`) + centralized scoping in `services/access_control.py` and slot checks in `domain/scoring.py`.
- **Headers, Error Envelope & Traceability**: Middleware attaches `X-Request-ID`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`. All API exceptions (including Pydantic `422` validation and unhandled `500` errors) return `{code, message, hint, field_errors, request_id, detail}` without leaking stack traces; `frontend/src/lib/errors.ts` & `api.ts` map `401`/`403`/`404`/`409`/`422`/`5xx` and offline failures into plain user actions.
- **Input & Query Safety**: Pydantic validation (`0–5` scores, length limits, enums), SQLAlchemy parameterized queries, `CHECK` and `UNIQUE` DB constraints, constant-time `hmac.compare_digest` comparison on `X-Job-Token`.
- **Audit Logging**: Append-only `audit_logs` records user lifecycle changes, mentor slot changes (`old -> new`), score saves (`old -> new`), intern status transitions, and settings updates.

## 6. Design System

- **Single Tokens File**: `frontend/src/tokens.css` defines all colours as RGB channel triplets (`--rgb-midnight`, `--rgb-sapphire`, `--rgb-steel`, `--rgb-link`, `--rgb-ice`, `--rgb-champagne`, muted status tokens), signature gradient (`--gradient-brand`: Midnight Navy `#0B1F3F` → Deep Sapphire `#14305F`), 4px spacing/radii (`8px` controls, `12px` cards), two navy-tinted shadow levels, and the strict **Size Scale Tokens**:
  - **Control heights**: compact `32px` (`--control-sm`), default `36px` (`--control-md`), large `44px` (`--control-lg`) shared across buttons, inputs, selects, and segmented tabs.
  - **Row & header heights**: table rows `48px` (`--row-height`) / compact `40px` (`--row-height-compact`), table headers `40px` (`--table-head-height`), list-card rows `48px`, card headers `48px` (`--card-head-height`), dashboard 5-row list body `256px` (`--list-card-body-height`: `8px` top + `5 × 48px` `box-border` + `8px` bottom — zero scrollbar or clipping when `<= 5` rows).
  - **Chips & Badges**: fixed `24px` height (`--chip-height`), `10px` horizontal padding, fully rounded, `tabular-nums` centered text, right-aligned inside fixed-width cells (`--chip-min-days: 84px`, `--chip-min-ratio: 116px`, `--chip-min-score: 72px`, `--chip-min-count: 48px`); `StatusBadge` pairs `24px` height with `14px` icons inside `136px` (`--status-col-width`) left-aligned columns.
  - **Icons, Avatars & Scrollbars**: `lucide-react` at `16 / 20 / 24 px` (`strokeWidth={1.75}`; `14px` inside `24px` status badges), avatars at `32px` (`--avatar-sm`) and `40px` (`--avatar-lg`), and global arrow-free thin scrollbars (`scrollbar-width: thin; scrollbar-gutter: auto` across WebKit + Firefox).
- **No Hardcoded Colours or Ad-Hoc Pills**: Enforced via automated UI consistency regression script checking for hex colours, arbitrary pixel utilities, and ad-hoc `rounded-full` pills outside tokens and shared UI components.
- **Shared Components**: `Layout`, `ui` (`Button`, `Card`, `PageHeader`, `Chip`, `SegmentedControl`, `RankBadge`, `Skeleton`, `ErrorState`, `Pagination`, `ScrollArea`, `Avatar`, `Drawer`), `ConfirmDialog` (`useConfirm`), `DataTable`, `Select`, `InternScoringPanel`, `Modal`, `StatusBadge`, `FormField`, `EmptyState`, `ErrorBoundary`.
- **Performance**: Route-level lazy code-splitting (`React.lazy` + `Suspense`) in `frontend/src/App.tsx`.
