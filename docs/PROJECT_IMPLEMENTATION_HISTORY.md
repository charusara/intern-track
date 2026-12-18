# InternTrack — Project Implementation History

## Evolution Across Milestones

1. **MVP v1 (`feature/interntrack-mvp-v1` / tag `prototype-v0`)**:
   - Built layered FastAPI architecture (`api`, `services`, `domain`, `repositories`, `models`, `schemas`, `adapters`), Tailwind dark-teal theme, Recharts dashboard, Attendance sheet grid, Phase 1/2 mentor shuffle, 4-sheet Learning workbook & simple weekly emails, Practical Use Cases, Users management, and Gemini AI Assistant.
   - Deployed Alembic migrations `0001_initial_schema` through `0008_phase7_learning_use_cases`.

2. **Version 2 (`feature/interntrack-v2`, Migration `0009_v2_refinements`)**:
   - **Batch-first Global Context & Fixed Navigation (`Change 9`)**: Added `batches.is_current`, `batch_mentors` many-to-many join table, global topbar batch switcher, fixed full-height desktop sidebar + sticky topbar, and mobile navigation drawer.
   - **Dashboard Streamlining (`Change 1`)**: Removed all charting packages (`recharts`, `@xyflow/react`, `dagre`, `html-to-image`) and replaced graphs with status KPI strip, 26-week Program Progress + plain Week List modal, Head/Manager-only Top 3 score leaders, Mentors pending-score table, and tied Top 3 Leave/WFH leaders.
   - **Attendance Summary (`Change 2`)**: Replaced daily sheet grids with elapsed-working-day Leave/WFH % table, `On Leave Today` & `WFH Today` cards, `"optional"` leave type, and monthly-grouped slide-over drawer.
   - **Dedicated Scoring & Shared Component (`Change 3`)**: Added `/scoring` sidebar page powered by reusable `InternScoringPanel`, auto-stamped server dates, `1..5` append-only scoring versions, configurable `app_settings` weights, and Head/Manager-only Scorecard with advisory Role Fit (`403` enforced for mentors).
   - **People Unified Add, Excel Paste & Safeguards (`Change 4`)**: Added unified `AddPersonModal` (**Save** & **Save and add another**), `PastePeopleModal`, disabled `intern` portal sign-in (`403`), enforced self/last-admin/mandatory-note safeguards, required exit dates/notes on intern termination/resignation, added unassigned-intern shuffle banners, and logged every change to `audit_logs`.
   - **Workbook Isolation (`Change 5`)**: Excluded workbooks from Git via `.gitignore`, loaded external `.xlsx` safely from `TRAINING_MATERIAL_PATH` without leaking paths, and added `backend/tests/fixtures/sample_curriculum.xlsx` for tests.
   - **Universal `ConfirmDialog` (`Change 6`)**: Built single reusable `ConfirmDialog` + `useConfirm()` hook with Cancel focus on destructive actions, mandatory note blocking, and dirty-form discard warnings across Interns, Users, Shuffle, Scoring, and Learning.
   - **Intern Profile & Compact Workflows (`Changes 7 & 8`)**: Standardized single `"Open"` row action and in-place profile `"Edit"`, added full-screen toggle + sticky footer + no-repeat checkmarks in `MentorAllocationModal` (persisting `shuffle_seed`), compacted Use Cases into 3 clear steps with 15-row pagination and sequence numbers `1, 2, 3`.
   - **Verification**: Backend Ruff clean + 41 pytest tests passing; Frontend `tsc && vite build` clean + 5 Vitest unit tests passing + Playwright end-to-end headless Chrome verification (`1440x900`, `1366x768`, `390x844`); CI (`ruff`, `pytest`, `build`, `vitest`) and Render blueprint (`interntrack-api` + `interntrack-web`) configured.
