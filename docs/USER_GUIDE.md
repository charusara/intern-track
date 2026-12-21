# InternTrack — User Guide (`v1.1.1`)

## 1. Staff Roles vs Intern Records

- **Staff accounts (`Users` page)** are the **only** people who can sign in:
  - **Intern Head (`head`)**
  - **Manager (`manager`)**
  - **Mentor (`mentor`)**
- **Interns (`Interns` page)** are programme records only — they do **not** have logins or passwords. Weekly learning and use-case emails are sent to each intern's email address.

## 2. Managing Users vs Interns

- **Create a staff user**: Open **My access → Manage Users → + Add Person**, choose `Mentor`, `Manager`, or `Intern Head`, fill name and email, then save. A mentor must exist as an active staff user before they can be assigned to an intern.
- **Deactivate a staff user**: Click **Deactivate** on the Users page. A mandatory reason note is required. If the mentor still has assigned interns, the **Replace & Deactivate Mentor** dialog lets you reassign them (one mentor for all or per intern) in a single transaction before deactivation completes. Deactivated users lose login access immediately and cannot be chosen for new mentor allocations, while historical records remain intact.
- **Create an intern record**: Open **Interns → + Add Person**, choose **Intern (Record Only — No Login)**, pick the batch and dates, and click **Save** or **Save and add another**. Duplicate emails return a clear conflict error.

## 3. Changing Mentors

- Open any intern profile (**Interns → Open → Overview**).
- Under **First Mentor (Excel & SQL)** or **Second Mentor (Python & Fundamentals)**, click **Change mentor**.
- Pick an active mentor using the searchable dropdown and confirm in the dialog.
- One person cannot hold both mentor slots for the same intern. Changing a mentor preserves all existing scores (labelled with who saved them) and writes an audit log entry capturing old → new mentor.
- Batch rotation shuffles (**Interns → Shuffle / Allocation**) use the exact same shared backend service.

## 4. Scoring Rules & Permission Matrix

InternTrack uses a **0 to 5** scale with **one current score** per `(intern, subject)` and per `(intern, subtopic)` (no phases, no version history). Every save records `saved_by` and `updated_at` and writes an entry to `audit_logs`.

| Role / Slot | Excel | SQL | Python | Data Fundamentals | View Scorecard & Role Fit |
| --- | :---: | :---: | :---: | :---: | :---: |
| **Intern Head** | View & Edit | View & Edit | View & Edit | View & Edit | Yes |
| **Manager** | View & Edit | View & Edit | View & Edit | View & Edit | Yes |
| **First Mentor (`mentor_id`)** | View & Edit | View & Edit | Read-only (`Scored by second mentor`) | Read-only (`Scored by second mentor`) | No (`403`) |
| **Second Mentor (`second_mentor_id`)** | Read-only (`Scored by first mentor`) | Read-only (`Scored by first mentor`) | View & Edit | View & Edit | No (`403`) |
| **Unrelated Mentor** | No access (`403`) | No access (`403`) | No access (`403`) | No access (`403`) | No (`403`) |

- Missing scores are stored as `null` (`N/A`), **never** `0`.
- On the **Scoring** page (`/scoring`), the left intern list stays visible while you scroll and edit on the right. The **Save changes** button appears only when a value has changed, and switching interns with unsaved edits prompts for confirmation.
- Deep links use the modal-route format (`/interns/<ID>?tab=scoring` or `/interns/<ID>?tab=attendance`), preserving background page scroll and filters when closed.

## 5. Pages Overview

- **Dashboard (`/`)**: 6 identical KPI cards (Total Interns, Total Mentors, Upcoming, Active, Completed, Exited summary card) linking to filtered Interns views, plus 4 fixed-size cards (**Most leave taken** ranked by leave days descending, **Top WFH**, **Top Scores** for Head/Manager with Champagne `#1` badge, and **Mentors & Scoring Progress**). Every row links straight to the intern's corresponding tab.
- **Interns (`/interns`)**: Search, status/mentor filters, sorting, **Shuffle / Allocation**, single **Open** action, and unified profile modal (`Overview`, `Mentors History`, `Attendance`, `Scores`, `Notes`). The `Attendance` tab displays total duration from joining date to current date alongside structured breakdown columns (`Working Days`, `Days Present`, and total `Leave Taken` / `WFH Days`).
- **Attendance (`/attendance`)**: Per-intern table showing **Intern**, **Status**, **Total days** (calendar duration from joining date to current date), **Leave taken** (total days taken), and **WFH taken** (total days taken), alongside `"On Leave Today"` & `"WFH Today"` cards, Google Sheets sync, and a monthly-grouped detail drawer listing Leave and WFH entries.
- **Scoring (`/scoring`)**: Split-pane scoring workspace with `All / Scored / Pending` filter, pagination, slot-enforced forms, and Head/Manager-only **Scorecard** tab featuring search, **Department** filters (`Data Engineering`, `Power BI`, `Data Science`), **Weightage** range filters (`Min`–`Max`), **Clear filters**, editable weights, and dot-free colour-coded role-fit badges.
- **Learning (`/learning`)**: Head/Manager-only **Weekly Plan** (with Batch start date recalculation, workbook Download/Replace, and 26-week table), interactive **Excel Workbook** (`WorkbookSheetEditor` with multi-sheet cell editing, row/column/sheet add & delete, upload `.xlsx`, save, and download — auto-syncing curriculum weeks/topics), and **Use Cases** (`Library`, `Assign`, `Confirmed`). Clicking any **week row** opens a **Week Topics** modal showing all covered topics, sub-topics, comments, reference links, and a **Download Week Excel** button (`Learning_Material.xlsx`, cumulatively scoped to `Weeks 1..N` under the same filename). Clicking **Configure** opens an in-place single email compose workspace directly inside **Learning** featuring:
  - **In-Modal Week Switcher & Topics Context**: Step across weeks (`<` / week selector / `>`), view synced week topics, or click **Sync from Week N Plan**.
  - **Single Email Compose Surface (`To`, `Subject`, `Body`, `Attachment`, `Schedule`)**: Review or click **Edit Recipients** right inside the `To:` row (search, select/deselect, add, edit, remove), edit `Subject` & `Email Body` across the full width, click **View Excel Sheet** to inspect the cumulative `Learning_Material.xlsx` attachment rows, set IST schedule timing, and click **Preview Email** to inspect rendered output in a dedicated popup on demand.
- **Exited Interns**: Switch the **Current | Exited** toggle on **Interns**, **Attendance**, or **Scoring** (or click the Dashboard **Exited** card) to view `resigned` (`withdrawn`) and `terminated` interns with exit dates, reasons, and read-only profiles. Post-exit mutations are blocked (`409 intern_exited`) and sheet sync ignores dates after an intern's exit date; CSV exports exclude exited interns unless `?include_exited=true` is passed.
- **Users (`/users`)**: Head/Manager-only staff account management with role changes, **Paste from Excel**, and mandatory-note deactivation.
