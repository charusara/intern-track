# Changelog

All notable changes to **InternTrack** are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Intern Overview/Attendance Breakdown, Dot-Free Department Badges, Scorecard Filters & Streamlined Weekly Email UX
- **Intern Profile Overview & Attendance (`InternDetailModal.tsx`, `AttendancePage.tsx`, `attendance_service.py`, `people_service.py`, `schemas/people.py`, `types.ts`)**:
  - Removed the **Status History** card from the Intern Overview tab while keeping the remaining overview cards balanced with no empty gaps.
  - Enriched both `get_intern_attendance_summary` and `get_attendance_summary` (`/attendance/summary`) with `total_days_since_joining` (calendar days from joining date to current date, capped at exit date for exited interns).
  - Updated the **Attendance** page (`/attendance`) to display **Total days**, **Leave taken**, and **WFH taken** columns, and updated the Intern Detail **Attendance** tab to display **Total Duration**, **Working Days**, **Days Present**, and a structured breakdown table showing how each figure accounts for total duration, while displaying **Leave Taken** and **WFH Days** strictly as total days taken alongside a unified Leave & WFH entry history list.
- **Department Labels & Palette (`tokens.css`, `StatusBadge.tsx`, `ScoringPage.tsx`)**: Removed the leading dot from `<RoleFitBadge />` across every screen and tuned the three muted corporate tokens aligned with the Midnight Navy + Champagne theme (`--rgb-role-de` Cobalt Sapphire `#103672`/`#D8E8FC` for **Data Engineering**, `--rgb-role-pbi` Champagne Bronze `#704408`/`#FCEED1` for **Power BI**, `--rgb-role-ds` Mineral Viridian `#0C523E`/`#D6F0E8` for **Data Science**) consistently across all badges, tables, and filters.
- **Scorecard Search & Filters (`ScoringPage.tsx`)**: Added client-side search (`intern_name`, `intern_code`, `batch`), **Department** filter pills (`All Departments`, `Data Engineering`, `Power BI`, `Data Science` using the exact shared colour mapping), numeric **Weightage** range inputs (`Min`–`Max`), **Clear filters** action, and result count on the **Scorecard** tab.
- **Multi-Sheet Cumulative Learning Excel, Popup Topic Details & `DD/MM/YY` Slash Dates (`xlsx_builder.py`, `learning_plan_service.py`, `dates.py`, `format.ts`, `WeekEmailConfigurePage.tsx`)**:
  - Updated `build_cumulative_learning_xlsx_bytes` and `build_cumulative_attachment_data` (`group_sections_by_sheet` / `classify_learning_sheet`) so cumulative `Learning_Material.xlsx` attachments separate topics cleanly into progressive tabs matching the syllabus (`Pre-Induction` for Week 1, `SQL` for Weeks 2–4, `Python` for Weeks 6–8, and `Data Fundamentals` for Week 10), never leaking future weeks and maintaining live hyperlinks + styling per tab.
  - Updated the **View Excel Sheet** attachment preview popup inside `WeekEmailConfigurePanel` with interactive worksheet tabs (`Pre-Induction`, `SQL`, `Python`, `Data Fundamentals`) matching the attached `.xlsx` structure, displayed included sheet names inline on the composer attachment bar, removed the redundant module bar below `Subject`, and moved **View topic details** into its own clean popup modal from the top toolbar.
  - Standardized date and timestamp formatting across frontend and backend (`format.ts` and `dates.py`) to `DD/MM/YY` with `/` slashes (e.g. `29/10/26` and `29/10/26, 9:30 am`), keeping plain text subject labels without inline technology icons.
- **Multi-Sheet Cumulative Learning Excel, Popup Topic Details & `DD/MM/YY` Slash Dates (`xlsx_builder.py`, `learning_plan_service.py`, `dates.py`, `format.ts`, `WeekEmailConfigurePage.tsx`)**:
  - Updated `build_cumulative_learning_xlsx_bytes` and `build_cumulative_attachment_data` (`group_sections_by_sheet` / `classify_learning_sheet`) so cumulative `Learning_Material.xlsx` attachments separate topics cleanly into progressive tabs matching the syllabus (`Pre-Induction` for Week 1, `SQL` for Weeks 2–4, `Python` for Weeks 6–8, and `Data Fundamentals` for Week 10), never leaking future weeks and maintaining live hyperlinks + styling per tab.
  - Updated the **View Excel Sheet** attachment preview popup inside `WeekEmailConfigurePanel` with interactive worksheet tabs (`Pre-Induction`, `SQL`, `Python`, `Data Fundamentals`) matching the attached `.xlsx` structure, displayed included sheet names inline on the composer attachment bar, removed the redundant module bar below `Subject`, and moved **View topic details** into its own clean popup modal from the top toolbar.
  - Standardized date and timestamp formatting across frontend and backend (`format.ts` and `dates.py`) to `DD/MM/YY` with `/` slashes (e.g. `29/10/26` and `29/10/26, 9:30 am`), keeping plain text subject labels without inline technology icons.
- **Spacious Email Body Composer, Clean Weekly Headings & Distinct Scorecard Role Fit Colours (`index.css`, `tokens.css`, `ScoringPage.tsx`, `LearningCommunicationsPage.tsx`, `WeekEmailConfigurePage.tsx`)**:
  - Wrapped `textarea.field-input` inside `:where(...)` in `index.css` so utility heights (`min-h-80 sm:min-h-96`) no longer get overridden by `min-h-24`, giving the **Configure** email body generous vertical room for reading and editing.
  - Simplified **Weekly Plan**'s `Module` column and **Configure**'s 1-line week topic heading so clicking any week shows its covered topics cleanly without crowding the compose workspace.
  - Refined **Role Fit / Department** palette into a cohesive corporate triad aligned with the Midnight Navy & Champagne theme (`--rgb-role-de` Cobalt Sapphire `#D2E3FC`/`#0D3882`, `--rgb-role-pbi` Champagne Bronze `#F9EACA`/`#694306`, `--rgb-role-ds` Ocean Mineral Teal `#CDEAE6`/`#0D4E47`) and added crisp sapphire outlines (`border-ice-border border-t-2 border-t-sapphire bg-ice/30`) on **Cohort Subject Averages** cards.
  - **Phase 2 Mentor Shuffle Exclusion & Full E2E Verification (`rotation_service.py`, `test_api_rotation.py`, `v2.spec.ts`, `weekly-configure-workflow.spec.ts`)**: Excluded each intern's current primary `mentor_id` alongside prior-phase rotation history during Phase 2 previews (falling back to current-mentor exclusion only if every active mentor was already visited), preventing false `"Repeated"` warnings and slot collisions after manual mentor swaps; aligned `v2.spec.ts` selectors with the redesigned Dashboard, Scoring, and Use Cases flows.
- **Dashboard Top Scores → Scorecard Link (`DashboardPage.tsx`, `ScoringPage.tsx`)**: Clicking the **Top Scores** header or **View all** link on Dashboard now opens `/scoring?tab=scorecard` directly on the **Scorecard** tab (`ScoringPage` reads and syncs `?tab=scorecard` via URL query params).
- **Full Training Curriculum, Week-Click Topics Modal & Auto-Synced Cumulative Excel (`curriculum_extractor.py`, `learning_plan_service.py`, `xlsx_builder.py`, `LearningCommunicationsPage.tsx`)**:
  - Updated default curriculum specs (`DEFAULT_TRAINING_SPECS`) with all 4 sheets and 8 weeks (`1, 2, 3, 4, 6, 7, 8, 10`: 82 topics with sub-topics, comments, and clickable reference links).
  - Updated `replace_workbook_file` and `save_workbook_grid` to automatically sync curriculum weeks, topics, and links when `.xlsx` files are uploaded or saved in the **Excel Workbook** editor.
  - Added explicit `Week` column to generated cumulative `Learning_Material.xlsx` attachments (`Weeks 1..N` under the single consistent filename `Learning_Material.xlsx`: Week 1 includes only Week 1 content, Week 2 includes Weeks 1 & 2, etc.).
  - Updated **Learning → Weekly Plan** row clicks to display the **Week Topics Modal** (covered topics, sub-topics, comments, reference links, cumulative Excel download, and **Configure Email** CTA), while clicking **Configure** opens the email composer directly.
- **Restored Excel Workbook & Single-Space Email Compose UX (`LearningCommunicationsPage.tsx`, `WorkbookSheetEditor.tsx`, `WeekEmailConfigurePage.tsx`)**:
  - Restored the interactive **Excel Workbook** tab in **Learning** (`GET/PUT /learning-plan/workbook/grid`) so users can browse sheets, filter rows, edit cells inline, add/delete rows, columns, and sheets, upload `.xlsx`, save changes, and download `.xlsx`.
  - Redesigned **Configure** (`WeekEmailConfigurePanel` opened in-place inside `<Modal>` on `/learning`, or directly at `/learning/weeks/:weekNumber`) into one unified Gmail-style compose surface (`To:` bar with expandable inline recipient editor, `Subject`, synced `Week N Topics`, full-width `Email Body`, `Learning_Material.xlsx` attachment bar with **View Excel Sheet** popup, inline schedule timing, and an on-demand **Preview Email** popup modal so preview never crowds the editor).
- **Compact Scoring Top Strip (`ScoringPage.tsx`)**: Tightened vertical padding and inline weights grid in **Cohort Subject Averages** and **Scorecard Weights** so **Weighted Totals & Ranking** and filters remain comfortably visible above the fold.

### Attendance Days Taken, Distinct Role Fit Colours & Single-Page Weekly Email Configuration
- **Attendance & WFH/Leave Tracking (`AttendancePage.tsx`)**: Simplified the table and summary to display only the **number of leave days taken** (`Leave taken`) and **WFH days taken** (`WFH taken`) using shared `formatDays` chips, removing elapsed working-day counts, `"X of Y days"` denominators, and percentages.
- **Role Fit Palette (`tokens.css`, `tailwind.config.js`, `StatusBadge.tsx`, `ScoringPage.tsx`, `InternScoringPanel.tsx`, `AiAssistantDrawer.tsx`, `InternDetailModal.tsx`)**: Added three complementary corporate colour tokens (`--rgb-role-de` Steel-Sapphire for **Data Engineering**, `--rgb-role-pbi` Warm Bronze-Champagne for **Power BI**, and `--rgb-role-ds` Calm Deep Pine for **Data Science**) applied uniformly via shared `<RoleFitBadge />`.
- **Restored Weekly Plan & Single-Page Configure Flow (`LearningCommunicationsPage.tsx`, `WeekEmailConfigurePage.tsx`, `App.tsx`)**: Restored the previous **Weekly Plan** table workflow (`/learning`) while replacing the old 4-tab modal with a dedicated single-page **Configure** view (`/learning/weeks/:weekNumber`) unifying schedule timing, cumulative attachment preview, inline recipient CRUD (add/edit/remove/select), subject/body editor, live final email preview per recipient, test send, cancel, save & schedule, and send now. Removed superseded spreadsheet-grid workspace components.
- **Dynamic Weekly Email Content (`learning_plan_service.py`)**: Upgraded `_default_week_email_content` and `preview_weekly_email` (plus `batch_id` support on `GET /learning-plan/weeks/{week_number}`) so each week dynamically generates curriculum-aligned email content including week objectives, topic sub-topics/descriptions, notes, resource links, study guidance, and continuity across weeks covered so far, while keeping all fields editable before scheduling or sending.

### Unified Single-Screen Email Management Workspace (`Email Workspace`)
- **Editable Excel Grid & Persisted Workbook Sync** (`backend/app/domain/email_merge.py`, `xlsx_builder.py`, `learning_plan_service.py`, `learning_plan.py`, `WorkbookSheetEditor.tsx`): Added `GET/PUT /learning-plan/workbook/grid` to open, inspect, filter, and inline-edit `.xlsx` sheets, rows, columns, and cell values (preserving clickable hyperlinks and highlighting invalid email cells) with immediate reflection in the composer/preview and `.xlsx` attachments.
- **Unified Recipient Manager & Excel Contact Import** (`RecipientManagerPanel.tsx`, `POST /learning-plan/recipients/import-sheet`): Consolidated batch interns, saved recipients, and Excel-detected contacts on the same screen with inline add, edit, delete, selection checkboxes, search, and a live "Will Receive This Email" verification summary.
- **Email Editor, Dynamic Placeholders & Live Final Preview** (`EmailComposerPreviewPanel.tsx`, `POST /learning-plan/emails/unified-preview`, `POST /learning-plan/emails/unified-send`, Alembic `0013_schedule_merge_context`): Replaced the 4-tab modal workflow with one unified workspace featuring split/toggle live preview per recipient or Excel row, click-to-insert `{{Column}}` / `[Intern Name]` placeholders, `Excel / Custom` vs `Weekly Plan` template switching, attachment/timing settings, immediate delivery results, and a collapsible delivery log (including `POST /learning-plan/emails/schedules/{id}/cancel` and `/emails` route alias).

### UI Consistency Audit (`v1.1.1-ui-pass`)

| Surface / Component | Audit Finding (Before) | Target Token / Shared Primitive | Status |
| --- | --- | --- | --- |
| Design Tokens (`tokens.css`, `tailwind.config.js`, `index.css`) | Control heights `30px–40px` (`py-1.5`, `min-h-[38px]`); scrollbar rules only on `.scroll-thin`; `kpi-accent` `h-[3px]` | `--control-sm` (`32px`), `--control-md` (`36px`), `--control-lg` (`44px`), `--row-height` (`48px`), `--row-height-compact` (`40px`), `--table-head-height` (`40px`), `--list-card-body-height` (`256px`), `--chip-height` (`24px`), global arrow-free thin scrollbars | [x] Done |
| Value Chips (`ui.tsx` `Chip`, `RankBadge`) | `rounded-md px-2 py-0.5` variable width causing ragged right edges | `h-chip` (`24px`), `px-2.5` (`10px`), `rounded-full`, centered `tabular-nums`, fixed `min-w-chip-*` (`days: 84px`, `ratio: 116px`, `score: 72px`, `count: 48px`) | [x] Done |
| Status Badges (`StatusBadge.tsx`) | `py-0.5` (~`22px`), `12px` icons | `h-chip` (`24px`), `px-2.5`, `14px` icon (`h-3.5 w-3.5`), `w-status-col` (`136px`) left-aligned | [x] Done |
| Controls (`Button`, `Select`, `field-input`, `SegmentedControl`, `Avatar`) | Mixed `py-1`/`py-1.5`/`h-[38px]`; `Avatar` `28px`/`32px`/`40px`; per-page `Current \| Exited` toggles | `Button` (`32px`/`36px`/`44px`), `Select` (`32px`/`36px`), `.field-input` (`36px`), shared `SegmentedControl`, `Avatar` (`32px`/`40px`) | [x] Done |
| Data Table (`DataTable.tsx`) | Variable row height (`py-2.5`), missing column alignment sync | Fixed `40px` `h-table-head`, `48px` `h-row` (`40px` compact), `align` sync on `<th>` + `<td>`, `Button size="sm"` pagination | [x] Done |
| Dashboard (`DashboardPage.tsx`) | `h-[262px]` with `h-10` rows (`252px`–`272px` incl. dividers -> sub-pixel overflow); variable-width day/score chips | `h-list-card-body` (`256px` = `8px` + `5×48px` `box-border` + `8px`), `h-card-head` (`48px`), `h-table-head` (`40px`), right-aligned fixed-width chips | [x] Done |
| Interns (`InternsPage.tsx`, `InternDetailModal.tsx`, `MentorAllocationModal.tsx`) | `h-[38px]` sort button; inline `Current \| Exited` tabs; untrimmed mentor/email text; compact tables missing row heights | `SegmentedControl`, `h-control-md` sort toggle, ellipsis truncation with `title`, shared modal/table row heights | [x] Done |
| Attendance (`AttendancePage.tsx`) | Ad-hoc `rounded-full` Today & drawer filter pills (`295`, `323`, `462`); unaligned ratio chips | Shared `Chip` (`kind="ratio"`, `tone="warning"`/`"neutral"`), `SegmentedControl` in drawer, aligned numeric columns | [x] Done |
| Scoring (`ScoringPage.tsx`, `InternScoringPanel.tsx`) | Custom tab buttons & list height `max-h-[460px]`; `h-6 w-6` score buttons; inline lock pill (`349`) | `SegmentedControl`, `Chip`, `h-control-sm` score buttons, shared `DataTable` / scorecard column alignment | [x] Done |
| Learning & Users (`LearningCommunicationsPage.tsx`, `UsersPage.tsx`) | `h-[38px]` buttons, ad-hoc step `h-6 w-6 rounded-full` circles, `py-1` action buttons, `min-h-[84px]` | `Button`, `Chip`, `SegmentedControl`, `h-control-md`/`h-control-sm`, fixed column widths | [x] Done |
| Shell & Overlays (`Layout.tsx`, `LoginPage.tsx`, `AiAssistantDrawer.tsx`, `NotificationPopover.tsx`, `ConfirmDialog.tsx`, `PastePeopleModal.tsx`) | `h-7 w-7` buttons, ad-hoc segmented pills, custom prompt pills | Uniform `h-control-sm`/`h-control-md` controls, `SegmentedControl`, `Chip`, uniform modal/drawer chrome | [x] Done |
| CI Guard & Playwright Geometry Check (`check-ui-consistency.mjs`, `ui-consistency.spec.ts`) | Manual audit only | Added `npm run lint` (`check-ui-consistency.mjs`) wired into `.github/workflows/ci.yml` + Playwright DOM box & overflow check (`ui-consistency.spec.ts`) | [x] Done |

### Changed
- **Design Tokens & Size Scale** (`frontend/src/tokens.css`, `tailwind.config.js`, `index.css`): Added canonical control heights (`32px`/`36px`/`44px`), table row heights (`48px` / `40px` compact), header heights (`40px` table / `48px` card), fixed value-chip widths (`84px` days, `116px` ratios, `72px` score `/ 5`, `48px` short score/count), fixed status (`136px`) and action (`104px`) columns, and global arrow-free thin scrollbars across WebKit and Firefox.
- **Unified Shared Primitives** (`ui.tsx`, `StatusBadge.tsx`, `DataTable.tsx`, `Select.tsx`, `EmptyState.tsx`): Introduced shared `Chip`, `SegmentedControl`, `RankBadge`, `Avatar`, and normalized `Button`/`StatusBadge`/`DataTable` column alignment across all routes and overlays.
- **Scoring & Users Tables**: Widened `Weighted Total` (`w-36`) and `Role Fit (Advisory)` (`w-40`) Scorecard headers to stay single-line (`ScoringPage.tsx`), and moved mentor batch lists into a dedicated single-line `Batches` column plus inactive-note tooltip (`UsersPage.tsx`) so every row holds an exact `48px` height.

### Fixed
- Eliminated phantom overflow and clipped first rows in 5-row dashboard list cards (`h-list-card-body` = `256px` with `py-2` inside the scroll body).
- Eliminated jagged right edges on value chips (`Most leave taken`, `Top WFH`, `Top Scores`, `Attendance`) and two-line wrapping in `UsersPage` mentor rows.

### Assumptions
- Fixed `Batches` truncation width (`max-w-36`) and `title` tooltip on `UsersPage` preserves single-line `48px` rows without hiding full multi-batch assignments from hover inspection.

## [1.1.1] - 2026-12-21

### Added
- **Dashboard & Navigation (`Group A`)**
  - Standard React Router modal-route pattern (`/interns/:internId?tab=...` with `backgroundLocation`) preserving underlying scroll, filters, and sort on X, Esc, backdrop click, or browser Back; direct links close back to `/interns`.
  - Automated modal-route & `Most leave taken` test coverage in `frontend/src/test/v2Screens.test.tsx`.
- **Attendance & Date Formatting (`Group B`)**
  - Shared `formatDate` (`"29 Oct 2026"`) & `formatDateTime` / `formatIstDateTime` (`"29 Oct 2026, 9:30 am"`, lowercase `am/pm` in IST) helpers in `frontend/src/lib/format.ts` and `backend/app/domain/dates.py` (`format_ist_date`, `format_ist_datetime`).
  - Dedicated `Status` column, `Working days so far` column with explanatory tooltip, and `"X of Y days"` leave/WFH chips sorted by most leave taken first.
- **Exited Interns Guard & Views (`Group C`)**
  - Unified `Current | Exited` segmented control across **Interns**, **Attendance**, and **Scoring** lists (default `Current`); clicking the Dashboard **Exited** card navigates to `/interns?view=exited`.
  - Backend `InternExitedError` (`409` with `code: "intern_exited"`) and `assert_intern_not_exited` enforced across all intern mutation endpoints (scoring, leave/WFH entries, intern edit/dept/mentor/notes, use-case assignment confirmation).
  - Exports (`GET /people/interns/export`, `GET /learning-plan/use-cases/export`) exclude exited interns by default unless `include_exited=true`.
  - Read-only banner (`"<Status> on <exit_date>: <reason>"`) and disabled write controls with tooltip on exited intern profiles; Leave/WFH sheet sync ignores post-exit rows while keeping exit-capped history.
  - Added integration test `backend/tests/test_v111_exited_and_groups.py`.
- **Scoring & Role Fit (`Group D`)**
  - Verified `Scorecard Weights` (`AppSetting` `score_weights`) actively drives `compute_weighted_total` and ranking in `get_scorecard` (ignoring unscored subjects); added a `"How is this calculated?"` popover explaining weighted total and plain entered-subject overall average.
  - Simplified Role Fit suggestions across Intern Detail, Scorecard, and AI Assistant Role Suitability to render only the department chip (`Data Engineering`, `Data Science`, `Power BI`), keeping backend evidence strictly for audit.
- **Learning Page & Week Modal (`Group E`)**
  - Redesigned the Week configuration modal with 4 focused tabs (`Topics` with clickable links, `Schedule` at 9:00 am IST default with min-date today & read-only summary once sent, `Recipients` searchable checkbox checklist defaulting to active interns + extra email chips, and `Attachment` metadata) plus sticky footer (`Preview`, `Send test to me`, `Save schedule`, `Send now`).
  - Unified week email status badges and icons app-wide: `Not scheduled` (`CalendarPlus`, neutral), `Scheduled` (`CalendarCheck`, info), `Sent` (`CheckCircle2`, success), `Skipped` (`SkipForward`, neutral), `Failed` (`AlertCircle`, danger).
- **Weekly Learning Plan Email & Cumulative `.xlsx` Attachment (`Group F`)**
  - Idempotent CLI importer `python -m app.import_training_workbook <path>` (`backend/app/import_training_workbook.py`) preserving cell hyperlinks (`cell.hyperlink`), URL text, and week gaps while ignoring missing workbook files cleanly (`backend/data/private/` & `Training_Material*.xlsx` gitignored).
  - Dynamic cumulative `Learning_Material.xlsx` generator (`build_cumulative_learning_xlsx_bytes` via `openpyxl`) covering Weeks `1..N` with content, merged week heading rows (`"Week N: <title>, <date_range>"`), frozen header row (`A2`), wrapped text, readable column widths, and clickable Excel hyperlinks (`Link Blue #2B5797`).
  - `GmailAdapter` (`multipart/mixed`) sends clean HTML + plain emails containing topic bullet lists with clickable `<a href>` resource links, enforces Gmail's 25 MB attachment limit cleanly, preserves explicit unconfigured error reporting (never reporting sent), and saves attachment snapshots (`attachment_filename`, `attachment_size`, `attachment_bytes`) on `email_schedules`.
  - Added cumulative workbook preview (`GET /learning-plan/weeks/{n}/attachment/preview`), live `.xlsx` download (`/attachment/download`), sent attachment snapshot download (`GET /learning-plan/emails/schedules/{id}/attachment`), rich table preview in the Week modal `Attachment` tab, and delivery log attachment download in the `Schedule` tab.
  - Empty weeks without topics are cleanly marked `Skipped: no content` during email dispatch without triggering Gmail.
  - Added `backend/tests/test_v111_group_f_weekly_xlsx.py` verifying hyperlinks, cumulative `.xlsx`, empty-week skipping, raw MIME multipart structure, 25 MB guard, unconfigured failure status, duplicate-send guard, and controlled clock dispatch.
- **App-Wide Error System (`Group G`)**
  - Standardized all FastAPI exception responses (`RequestValidationError`, `HTTPException`, `AuthenticationError`, `AuthorizationError`, `NotFoundError`, `InternExitedError`, `ConflictError`, `RotationInfeasibleError`, `ValueError`, `IntegrationNotConfiguredError`, `ExternalServiceError`, and unexpected `500` errors) to `{code, message, hint, field_errors, request_id, detail}` with matching `X-Request-ID` header and zero stack-trace leakage.
  - Added centralized frontend translator `frontend/src/lib/errors.ts` wired into `frontend/src/lib/api.ts`, `auth.tsx`, `LoginPage.tsx`, `AddPersonModal.tsx`, and `ConfirmDialog.tsx`: auto-clears expired `401` sessions cleanly to `/login` with `"Your session expired. Please sign in again."`, renders inline field validation errors (`getFieldErrors`), translates offline network errors (`status 0`), and shows `request_id` references on `5xx` errors.
  - Added `backend/tests/test_v111_group_g_errors.py` and `frontend/src/lib/errors.test.ts`.

### Removed
- **Learning (`Group E`)**
  - Removed the `Topics` column from the weekly plan table and removed the separate `Workbook` sheets sub-tab (topics and links now live directly inside each week popup; underlying `/learning-plan/sheets` API & curriculum data remain preserved — recorded as assumption).

### Changed
- **Dashboard & Navigation (`Group A`)**
  - Fixed 5-row height (`h-[262px]`, exact row heights) across `Most leave taken`, `Top WFH`, `Top Scores`, and `Mentors & Scoring Progress` cards so no scrollbar or phantom overflow appears when `<= 5` rows exist.
  - Synchronized version metadata to `1.1.1` across `backend/app/main.py`, `frontend/package.json`, and `Layout.tsx`.

### Removed
- **Attendance (`Group B`)**
  - Removed `"elapsed days"` jargon and leave-category breakdowns (`Sick`, `Casual`, etc.) from the Attendance table, Today chips, detail drawer, and Intern Detail attendance list, showing plain Leave and WFH records only.

### Corrections
- **Most leave taken card (`A2`)**: Reversed an earlier `v1.1.0` UI change that ranked `Top Attendance` by highest attendance percentage; `dashboard_service.py` now ranks by **most leave days taken** (`days > 0`, descending with ties broken alphabetically) and `DashboardPage.tsx` titles the card **`Most leave taken`** displaying leave days in neutral chips.

### Before / After

| Area | Before (`v1.1.0`) | After (`v1.1.1`) |
| --- | --- | --- |
| Dashboard Navigation & Cards | In-page intern modal lost scroll/filter state on close; `Top Attendance` ranked by attendance % with slight card overflow | Modal-route `/interns/:internId?tab=...` preserves origin scroll/filters/sort; `Most leave taken` ranks by leave days desc; fixed 5-row height (`h-[262px]`) with no scrollbar when `<= 5` |
| Attendance & Dates | Mixed date strings, `"elapsed days"` wording, Sick/Casual breakdown rows | Unified `"29 Oct 2026"` / `"29 Oct 2026, 9:30 am"` IST formatter, `"Working days so far"` with tooltip, `"X of Y days"`, leave-first default sort, no category clutter |
| Exited Interns | Modal toggle on Interns only; no hard exit write-lock | Unified `Current \| Exited` toggle across Interns, Attendance & Scoring; `409 intern_exited` write lock; post-exit sheet sync dates ignored; exports exclude exited by default |
| Role Fit & Weights | Role fit showed confidence/strengths/improvements text | Role fit displays only department chip (`Data Engineering`, `Power BI`, `Data Science`); scorecard includes `"How is this calculated?"` popover |
| Learning & Weekly Plan | Week 1-only attachment (`Learning_Material.docx` default), `Topics` count column, `Workbook Sheets` sub-tab | 4-tab Week modal (`Topics`, `Schedule` 9:00 am IST, `Recipients` active checklist, `Attachment` table preview), cumulative `Learning_Material.xlsx` with clickable hyperlinks, HTML `<a href>` links in emails, `Skipped: no content` for empty weeks |
| Error Handling | Mixed `{detail}` strings; raw network errors; inconsistent 401 behavior | Standardized `{code, message, hint, field_errors, request_id, detail}` + `X-Request-ID` header; centralized `errors.ts` translator, inline `fieldErrors`, auto-redirect to `/login` on 401 |

### Database migrations
- `0012_schedule_attachment_blob.py` — Adds nullable `attachment_filename`, `attachment_size`, and `attachment_bytes` columns on `email_schedules` to retain cumulative `.xlsx` delivery snapshots (**non-destructive**, preserves all existing rows).

### Assumptions
- **Preserved curriculum endpoints**: Removing the `Workbook` UI sub-tab in Group E keeps the `/learning-plan/sheets` and `/learning-plan/workbook*` API endpoints active in the backend so automation/API callers remain unbroken while manual admins view topics and cumulative previews directly in the Week popup.
- **Role-fit weights & staff split**: `head` and `manager` continue sharing `require_head_or_manager`, and role-fit target weights remain editable via `app_settings` (`GET/PUT /scoring/role-fit-weights`).

## [1.1.0] - 2026-12-21

### UI Coverage Checklist (Midnight Navy & Champagne Redesign)

| Surface / Route / Component | Notes from Audit | Migrated Status |
| --- | --- | --- |
| Design Tokens & CSS (`tokens.css`, `index.css`, `tailwind.config.js`) | Replaced teal/cyan/royal-blue tokens with Midnight Navy `#0B1F3F`, Deep Sapphire `#14305F`, Steel Blue `#3D6399`, Link Blue `#2B5797`, Ice Mist `#E8EEF7`, Champagne `#B8975A`, muted status ramp, `scroll-thin`, `prefers-reduced-motion`, 6% SVG pattern | [x] Done |
| Shared Library (`ui.tsx`, `Select.tsx`, `StatusBadge.tsx`, `StatCard.tsx`, `Modal.tsx`, `ConfirmDialog.tsx`, `DataTable.tsx`, `EmptyState.tsx`, `FormField.tsx`, `ErrorBoundary.tsx`, `format.ts`) | Added `Button`, `Card`, `PageHeader`, `Chip`, `RankBadge`, `Skeleton`, `ErrorState`, `Pagination`, `ScrollArea`, `Avatar`, `Drawer`; renamed `TealSelect -> Select`; canonical labels (`Upcoming`) and status icons | [x] Done |
| App Shell (`Layout.tsx`) & Login (`LoginPage.tsx`) + `ErrorBoundary` / `404` | Navy gradient sidebar with Champagne left active marker, footer Sign out + version only, role shown once in topbar, secondary AI Assistant button, navy gradient Login backdrop | [x] Done |
| Dashboard (`DashboardPage.tsx`, `dashboard_service.py`) | Top Attendance ranking by highest attendance %; 6 identical KPI cards + 4 same-size cards (`Top Attendance`, `Top WFH`, `Top Scores` with #1 Champagne badge, `Mentors`) | [x] Done |
| Interns (`InternsPage.tsx`, `InternDetailModal.tsx`, `MentorAllocationModal.tsx`, `AddPersonModal.tsx`, `PastePeopleModal.tsx`) | Toolbar wrapping, `PageHeader`, `Select`, URL-driven modal tabs, `?view=exited` deep link, white modal headers, canonical `Upcoming` status label | [x] Done |
| Scoring (`ScoringPage.tsx`, `InternScoringPanel.tsx`) | Master-detail split, `Select`, 0–5 segmented radiogroup with arrow keys & Clear, progress/avg, Save/Cancel controls, Scorecard tab with #1 Champagne rank | [x] Done |
| Attendance (`AttendancePage.tsx`) | `PageHeader`, `Select`, Leave/WFH tables, synced slide-over `Drawer` without duplication, canonical `Upcoming` filter label | [x] Done |
| Learning (`LearningCommunicationsPage.tsx`) | `PageHeader`, `Select`, today-or-later schedule validation, sent-week details popover, `Topics` count fixed to `"X topic(s)" / "No content"`, step numbers removed, unified neutral subject chips | [x] Done |
| Users (`UsersPage.tsx`) | `PageHeader`, `Select`, role badges, active toggle confirm, Replace & Deactivate Mentor modal | [x] Done |
| Drawers & Popovers (`AiAssistantDrawer.tsx`, `NotificationPopover.tsx`) | Migrated onto shared `Drawer`, `Button`, `Select`, `ScrollArea`, navy tokens | [x] Done |
| Non-visual Surfaces (`index.html` favicon, email HTML template, PDF/DOCX exports, docs) | Favicon `#0B1F3F` + `#B8975A`; email HTML (`#0B1F3F`/`#14305F`) & DOCX (`0B1F3F`/`14305F`/`5A6880`) navy styling; `ARCHITECTURE.md`, `USER_GUIDE.md` updated | [x] Done |

## [1.1.0] - 2026-12-21

### Before / After

| Area | Before (`v1.0.0` / `version-2`) | After (`v1.1.0`) |
| --- | --- | --- |
| Login Roles | `head`, `manager`, `mentor`, `intern` | Staff only: `head`, `manager`, `mentor` (`intern` records have no login) |
| Mentor Changes | Manual update via profile edit or batch shuffle only | Dedicated **Change mentor** slot action (`primary` / `secondary`) sharing one transactional service with batch shuffle, enforcing distinct active mentors and audit logging |
| Mentor Visibility | Current slot OR prior rotation history | Strictly `intern.mentor_id == user.id` OR `intern.second_mentor_id == user.id` |
| Scoring Model | Phase-based, append-only version history, `1–5`, 3 subjects | No phases, no version history, **one current score** per `(intern, subject)` / `(intern, subtopic)` with `saved_by` & `updated_at` + audit logs, `0–5` CHECK constraint, **4 subjects** (`Excel`, `SQL`, `Python`, `Data Fundamentals`) |
| Score Ownership | Mentor sees only own rows | Slot-based (`MENTOR_SLOT_SUBJECTS`): first mentor owns `Excel` & `SQL`; second mentor owns `Python` & `Data Fundamentals` (`403` otherwise); Head/Manager edit all |
| Dashboard | Weekly learning panel + top 3 varied cards | No weekly learning panel; KPI strip with blue gradient accent + 3 fixed-size ranked cards (**Top Attendance**, **Top WFH**, **Top Scores** with compact progress bar) & **Mentors** card (`h-[270px]`, 5 rows, internal scroll, deep links) |
| Design System | Inline hex palette in `tailwind.config.js` | Single RGB-channel CSS variables file (`frontend/src/tokens.css`) shared by CSS & Tailwind with deep navy/indigo (`#2A284D`) → strong blue (`#2563EB`) → ocean cyan (`#008EA7`) gradient (`--gradient-brand`) and subtle SVG page background pattern |
| Exited Interns | Counted in leaderboards/scoring lists | Shared `EXITED_STATUSES` helper (`domain/lifecycle.py`), excluded by default from leaderboards, scoring lists, and email recipients; accessible via **Interns → Exited interns** modal with read-only scorecard |
| Mentor Deactivation | Blocked without replacement UI | Transactional **Replace & Deactivate Mentor** flow (`GET /people/users/{id}/assigned-interns`, `replacements` on `PATCH /people/users/{id}`, `409` if missing) |
| Weekly Email Cron | Fridays at `04:00 UTC` (`09:30 IST`) | Weekdays (Mon–Fri) at `03:30 UTC` (`09:00 IST`) + configurable `LEARNING_ATTACHMENT_FILENAME` (default `Learning_Material.docx`) |
| Version Metadata | FastAPI `2.0.0`, Frontend `1.0.0` | Synchronized `1.1.0` across FastAPI metadata, `frontend/package.json`, and sidebar footer |

### Added
- **Tooling & Docs**
  - `.pre-commit-config.yaml` (ruff, ruff-format, trailing whitespace, EOF fixer, YAML check, private-key scan).
  - `.github/pull_request_template.md`.
  - Consolidated documentation suite: `README.md` (with **Upgrading** section), `docs/ARCHITECTURE.md`, `docs/USER_GUIDE.md`, and `docs/DEPLOYMENT.md`.
- **Security**
  - HTTP middleware in `backend/app/main.py` adding `X-Request-ID`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
- **Design System**
  - Single design tokens source of truth at `frontend/src/tokens.css` (CSS variables for colours, `--gradient-brand`, radii, shadows, typography) consumed directly by `index.css` and `tailwind.config.js`.
- **Scoring**
  - Fourth subject **`Data Fundamentals`** added across `SUBJECTS`, default subtopic catalog (`seed_service.py`), `DEFAULT_SCORE_WEIGHTS`, `DEFAULT_ROLE_FIT_WEIGHTS`, Scorecard, and UI.
  - `MENTOR_SLOT_SUBJECTS` constant and `get_editable_subjects_for_user` in `domain/scoring.py` defining slot-based ownership (`primary`: Excel & SQL; `secondary`: Python & Data Fundamentals).
  - URL-driven tabs in **Intern Detail** (`/interns?open=ID&tab=scoring`, `attendance`, `overview`, `mentors`, `notes`).
  - Phase 2 permission matrix tests and `0011` deduplication migration test in `backend/tests/test_v110_phase2_scoring.py`.
  - Scoring UX enhancements in `InternScoringPanel.tsx`: `"X of Y scored"`, live average, `role="radiogroup"` + `aria-checked`, and `"Clear"` button on subtopic rows.
- **Interns and Mentors**
  - Shared lifecycle helper (`EXITED_STATUSES`, `is_exited_status`, `is_active_in_programme`, `MIN_EXIT_REASON_LENGTH = 3`) in `backend/app/domain/lifecycle.py`, plus `GET /people/interns/exited` and **Exited interns** modal (with read-only scorecard) in `InternsPage.tsx`.
  - Transactional mentor replacement on deactivation (`GET /people/users/{user_id}/assigned-interns`, `replacements` payload on `PATCH /people/users/{user_id}`) and **Replace & Deactivate Mentor** modal in `UsersPage.tsx`.
- **Interns and Mentors**
  - `PATCH /people/interns/{intern_id}/mentors` endpoint (`ChangeMentorSlotRequest`) backed by shared transactional helper `rotation_service.update_intern_mentor_slot(...)`.
  - **Change mentor** action in **Intern Detail → Overview** for both First Mentor (`mentor_id`) and Second Mentor (`second_mentor_id`) slots with searchable `TealSelect` and confirmation dialog.
  - Backend unit/API tests in `backend/tests/test_v110_phase1.py`.
- **Tooling**
  - `CHANGELOG.md` created in Keep a Changelog format.

### Changed
- **Users and Roles**
  - Removed `"intern"` login role from Pydantic `RoleType`, `BOOTSTRAP_USERS` validation, `access_control.py`, `auth_service.py`, `seed_service.py`, `dashboard_service.py`, `scoring_service.py`, `assistant_service.py`, `seed_demo.py`, `UsersPage.tsx`, `Layout.tsx`, `StatusBadge.tsx`, and `AiAssistantDrawer.tsx`.
  - Kept `"intern"` exclusively as a **person record** type in `AddPersonModal` (`"Intern (Record Only — No Login)"`) and `PersonCreateRoleType`.
  - Synchronized version `1.1.0` in `backend/app/main.py`, `frontend/package.json`, and sidebar footer.
- **Interns and Mentors**
  - Mentor visibility in `access_control.get_assigned_intern_ids_for_mentor` strictly checks active slot ownership (`mentor_id` or `second_mentor_id`).
  - Batch shuffle approval (`approve_rotation`) now reuses `update_intern_mentor_slot(...)`, setting `primary` for Phase 1 and `secondary` for Phase 2 and rejecting assigning the same mentor to both slots.

### Removed
- **Tooling & Docs**
  - Removed duplicate `backend/.env.example` (app reads only root `.env`).
  - Replaced overlapping `docs/GETTING_STARTED.md`, `docs/PROJECT_IMPLEMENTATION_HISTORY.md`, and `docs/FUNCTIONAL_AND_TECHNICAL_GUIDE.md` with `docs/ARCHITECTURE.md`, `docs/USER_GUIDE.md`, and `docs/DEPLOYMENT.md`.
- **Dashboard**
  - Removed the `Week X of Y`, `This Week's Topics`, `Weeks Completed`, `Today: leave/WFH` panel and unused `ProgrammeStructureModal.tsx`.
- **Users and Roles**
  - Legacy `intern` portal sign-in role branch from `seed_service.bootstrap_users_from_config`, `access_control`, `dashboard_service`, `assistant_service`, and `AiAssistantDrawer`.

### Fixed
- **Database & Seed**
  - Shortened Alembic revision ID `0011_scoring_slots_no_phase` (27 chars) to fit PostgreSQL `alembic_version.version_num` (`VARCHAR(32)`), verified on a fresh throwaway PostgreSQL 16 database (`0001` → `0011`).
  - Fixed `backend/app/seed_demo.py` rotation eligibility to match active overlapping interns cleanly for any date and updated scoring seeding to insert one current row per `(intern, subject)` and `(intern, subtopic)` across all 4 subjects (`BATCHES=2, USERS=7, INTERNS=25, SUBJ_SCORES=84, SUBTOPIC_SCORES=252`, verified idempotent across 2 runs).
  - Removed step numbers (`1 · `, `2 · `, `3 · `), numbered circle, and page-level `"X included, Y needed"` pill on `LearningCommunicationsPage.tsx`; unified Technology button styling to `bg-primary text-white`.
  - Updated `learning_plan_service.py` inline HTML email accent colors from teal (`#0F766E`) to primary blue (`#2563EB`) and added `LEARNING_ATTACHMENT_FILENAME=Learning_Material.docx` config/env placeholder.
  - Updated `.github/workflows/weekly-email.yml` cron to Mon–Fri `03:30 UTC` (`09:00 IST`).
  - Frontend route-level code-splitting (`React.lazy` + `Suspense`) in `App.tsx`, splitting the main bundle down to `224.76 kB` (`70.82 kB` gzip).

### Security
- **Users and Roles**: Legacy `users` rows with `role='intern'` are deactivated by migration and rejected at login (`403`).
- **Headers**: Added `X-Request-ID`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy` middleware.
- **Audit Results**:
  - `npm --prefix frontend audit --omit=dev --audit-level=moderate`: 2 advisories in `react-router-dom@6.28.0` / `react-router` (1 moderate, 1 high); upstream fix is a major breaking upgrade to `react-router-dom@7.18.8` (not auto-upgraded).
  - `pip-audit`: not installed in `backend/.venv`.

### Database migrations
- `0010_phase1_staff_only_roles.py`: Deactivates existing `users` with `role='intern'` (`is_active=FALSE`, sets `deactivated_at` and `deactivation_note`) without deleting rows or touching the `interns` table. **Deletes data: No.**
- `0011_phase2_scoring_slots_no_phase.py` (revision `0011_scoring_slots_no_phase`): Keeps only the latest row per `(intern_id, subtopic_id)` and `(intern_id, subject)`, drops `phase`, adds `saved_by` & `updated_at`, adds UNIQUE constraints and `CHECK (score >= 0 AND score <= 5)`. **Deletes data: Yes (older duplicate history rows only; latest score per intern/subject/subtopic is preserved).**

### Breaking changes
- **Staff-only logins**: Creating a user via `POST /people/users` with `role="intern"` now returns `422 Unprocessable Entity`. Create intern records via `POST /people/interns` or `POST /people/persons`.
- **Upgrading**: Back up PostgreSQL before running `alembic upgrade head`.

### Dependencies
- No new dependencies added in Phase 1.

### Assumptions
- Kept the existing `head` / `manager` shared permission helper (`require_head = require_head_or_manager`) unchanged as instructed in Phase 1 item 3.
- **Top Attendance ranking (`dashboard_service.py`)**: Ranks active programme interns (with `working_days_elapsed > 0`) by highest attendance percentage `(100 - leave_pct)` descending, with ties broken alphabetically by name, and exposes `attendance_pct` while preserving `top_leave_takers` and `days` fields for API compatibility.
- **Learning Topics count**: Week 1 `Pre-Induction` had 1 grouped summary topic, and placeholder weeks showed `"1"` inside a status badge. Replaced bare status badge numbers with neutral `Chip` (`"X topic(s)"` or `"No content"` for empty weeks).
