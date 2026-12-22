from datetime import date, datetime, timezone
import html
import json
import re

from sqlalchemy import select, update
from sqlalchemy.orm import Session, selectinload

from app.adapters.gmail import GmailAdapter
from app.config import settings
from app.domain.dates import (
    compute_week_working_dates,
    first_working_day_of_february,
    format_ist_date,
)
from app.domain.email_merge import (
    build_context_lookup_from_rows,
    extract_available_placeholders,
    extract_contacts_from_sheet,
    is_valid_email,
    render_template_with_context,
)
from app.models.batch import Batch
from app.models.curriculum import LearningResource, LearningTopic, LearningWeek, LearningWorkbook
from app.models.email_schedule import EmailDeliveryLog, EmailRecipient, EmailSchedule
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.repositories.user_repo import UserRepository
from app.services import export_service
from app.services.curriculum_extractor import (
    SHEET_DATA_FUND,
    SHEET_ONLINE_RES,
    SHEET_PRE_INDUCTION,
    SHEET_SQL_PYTHON,
    check_external_workbook_status,
    import_training_workbook_bytes,
    render_weekly_material_markdown,
    seed_workbook_curriculum,
)
from app.services.exceptions import ConflictError, NotFoundError
from app.services.xlsx_builder import (
    build_cumulative_learning_xlsx_bytes,
    build_grid_xlsx_bytes,
    build_xlsx_bytes,
    group_sections_by_sheet,
    parse_workbook_to_grid,
)

MAX_EMAIL_RETRIES = 3

SHEET_DISPLAY_LABELS = {
    SHEET_PRE_INDUCTION: "Pre-Induction",
    SHEET_SQL_PYTHON: "SQL & Python",
    SHEET_DATA_FUND: "Data Fundamentals",
    "Data Fundamentals": "Data Fundamentals",
    SHEET_ONLINE_RES: "Online Resources",
    "Online Resources": "Online Resources",
}

DEFAULT_WORKBOOK_FILENAME = "Learning_Material.xlsx"
WORKBOOK_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_URL_RE = re.compile(r"https?://[^\s<>'\"]+")


def get_learning_attachment_filename() -> str:
    """Return configured attachment filename enforced to .xlsx."""
    raw = (settings.learning_attachment_filename or DEFAULT_WORKBOOK_FILENAME).strip()
    if not raw:
        return DEFAULT_WORKBOOK_FILENAME
    if not raw.lower().endswith(".xlsx"):
        stem = raw.rsplit(".", 1)[0] if "." in raw else raw
        return f"{stem}.xlsx"
    return raw


def _build_default_workbook_bytes(db: Session) -> bytes:
    """Build a multi-sheet .xlsx workbook directly from seeded curriculum rows."""
    sheets_data = get_workbook_sheets(db)["sheets"]
    built: list[tuple[str, list[list[str]]]] = []
    for s in sheets_data:
        if s["key"] == "online_resource":
            rows = [["Technology", "Topic", "Sub-Topics", "Reference Links"]]
            for r in s["rows"]:
                rows.append([
                    r["technology"],
                    r["topic"],
                    r.get("sub_topics", ""),
                    "\n".join(r.get("links", [])),
                ])
        else:
            rows = [["Week", "Technology", "Topic", "Sub-Topics", "Comments", "Reference Links"]]
            for r in s["rows"]:
                rows.append([
                    f"Week {r['week_number']}" if r.get("week_number") else "",
                    r["technology"],
                    r["topic"],
                    r.get("sub_topics", ""),
                    r.get("comments", ""),
                    "\n".join(r.get("links", [])),
                ])
        built.append((s["display_name"], rows))
    return build_xlsx_bytes(built)


def ensure_workbook_stored(db: Session) -> LearningWorkbook:
    """Ensure a curriculum (.xlsx) workbook is stored in PostgreSQL."""
    wb = db.scalar(select(LearningWorkbook).order_by(LearningWorkbook.id.desc()))
    if wb is not None:
        return wb
    xlsx_bytes = _build_default_workbook_bytes(db)
    wb = LearningWorkbook(
        filename=DEFAULT_WORKBOOK_FILENAME,
        content_type=WORKBOOK_MIME_TYPE,
        file_bytes=xlsx_bytes,
        file_size=len(xlsx_bytes),
    )
    db.add(wb)
    db.commit()
    db.refresh(wb)
    return wb


def get_workbook_info(db: Session) -> dict:
    ensure_curriculum_seeded(db)
    wb = ensure_workbook_stored(db)
    return {
        "id": wb.id,
        "filename": wb.filename,
        "file_size": wb.file_size,
        "updated_at": wb.updated_at,
        "external_source_status": check_external_workbook_status(),
    }


def get_workbook_file(db: Session) -> tuple[str, bytes, str]:
    ensure_curriculum_seeded(db)
    wb = ensure_workbook_stored(db)
    return wb.filename, bytes(wb.file_bytes), wb.content_type


def replace_workbook_file(
    db: Session,
    *,
    filename: str,
    content_type: str,
    file_bytes: bytes,
    actor: User,
) -> dict:
    if not file_bytes:
        raise ValueError("Uploaded workbook file is empty.")
    if not filename.lower().endswith(".xlsx"):
        raise ValueError("Workbook must be an .xlsx file.")
    wb = db.scalar(select(LearningWorkbook).order_by(LearningWorkbook.id.desc()))
    if wb is None:
        wb = LearningWorkbook(
            filename=filename,
            content_type=content_type or WORKBOOK_MIME_TYPE,
            file_bytes=file_bytes,
            file_size=len(file_bytes),
            uploaded_by=actor.id,
        )
        db.add(wb)
    else:
        wb.filename = filename
        wb.content_type = content_type or WORKBOOK_MIME_TYPE
        wb.file_bytes = file_bytes
        wb.file_size = len(file_bytes)
        wb.uploaded_by = actor.id
    db.commit()
    db.refresh(wb)
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="learning_workbook",
        entity_id=str(wb.id),
        action="replaced",
        details=f"Replaced learning workbook: {wb.filename} ({wb.file_size} bytes)",
    )
    try:
        import_training_workbook_bytes(db, xlsx_bytes=file_bytes)
    except Exception:
        pass
    return {
        "id": wb.id,
        "filename": wb.filename,
        "file_size": wb.file_size,
        "updated_at": wb.updated_at,
    }


def get_workbook_grid(db: Session) -> dict:
    """Return editable worksheet grids parsed from the active stored `.xlsx` workbook."""
    ensure_curriculum_seeded(db)
    wb = ensure_workbook_stored(db)
    parsed_from_file = True
    try:
        sheets = parse_workbook_to_grid(bytes(wb.file_bytes))
    except Exception:
        parsed_from_file = False
        fallback_bytes = _build_default_workbook_bytes(db)
        sheets = parse_workbook_to_grid(fallback_bytes)

    return {
        "id": wb.id,
        "filename": wb.filename,
        "file_size": wb.file_size,
        "updated_at": wb.updated_at,
        "parsed_from_file": parsed_from_file,
        "external_source_status": check_external_workbook_status(),
        "sheets": sheets,
    }


def save_workbook_grid(
    db: Session,
    *,
    sheets: list[dict],
    filename: str | None = None,
    actor: User,
) -> dict:
    """Serialize edited Excel sheets (`{name, columns, rows}`) back into `learning_workbooks`."""
    if not sheets:
        raise ValueError("At least one worksheet is required.")
    xlsx_bytes = build_grid_xlsx_bytes(sheets=sheets)
    wb = db.scalar(select(LearningWorkbook).order_by(LearningWorkbook.id.desc()))
    clean_filename = (filename or (wb.filename if wb else DEFAULT_WORKBOOK_FILENAME)).strip()
    if not clean_filename.lower().endswith(".xlsx"):
        clean_filename = f"{clean_filename}.xlsx"

    if wb is None:
        wb = LearningWorkbook(
            filename=clean_filename,
            content_type=WORKBOOK_MIME_TYPE,
            file_bytes=xlsx_bytes,
            file_size=len(xlsx_bytes),
            uploaded_by=actor.id,
        )
        db.add(wb)
    else:
        wb.filename = clean_filename
        wb.content_type = WORKBOOK_MIME_TYPE
        wb.file_bytes = xlsx_bytes
        wb.file_size = len(xlsx_bytes)
        wb.uploaded_by = actor.id
    db.commit()
    db.refresh(wb)
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="learning_workbook",
        entity_id=str(wb.id),
        action="grid_saved",
        details=f"Edited spreadsheet grid: {wb.filename} ({len(sheets)} sheet(s), {wb.file_size} bytes)",
    )
    try:
        import_training_workbook_bytes(db, xlsx_bytes=xlsx_bytes)
    except Exception:
        pass
    return get_workbook_grid(db)


def ensure_curriculum_seeded(db: Session) -> None:
    seed_workbook_curriculum(db)


def list_weeks(db: Session, *, batch_id: int | None = None) -> list[dict]:
    ensure_curriculum_seeded(db)
    batch: Batch | None = db.get(Batch, batch_id) if batch_id is not None else None
    if batch is None:
        batch = db.scalar(select(Batch).where(Batch.is_active.is_(True)).order_by(Batch.id.asc()))

    weeks = list(
        db.scalars(
            select(LearningWeek)
            .options(selectinload(LearningWeek.topics))
            .order_by(LearningWeek.week_number.asc())
        ).all()
    )
    sched_stmt = (
        select(EmailSchedule)
        .where(EmailSchedule.schedule_type == "weekly")
        .order_by(EmailSchedule.id.desc())
    )
    if batch is not None and batch_id is not None:
        sched_stmt = sched_stmt.where(
            (EmailSchedule.batch_id == batch.id) | (EmailSchedule.batch_id.is_(None))
        )
    schedules = list(db.scalars(sched_stmt).all())
    latest_sched_by_week: dict[int, EmailSchedule] = {}
    for s in schedules:
        if s.week_id is not None and s.week_id not in latest_sched_by_week:
            latest_sched_by_week[s.week_id] = s

    anchor_date = batch.start_date if batch is not None else None
    prog_year = batch.programme_year if batch is not None else None

    result: list[dict] = []
    for w in weeks:
        sched = latest_sched_by_week.get(w.id)
        cal = (
            compute_week_working_dates(anchor_date, w.week_number)
            if anchor_date is not None
            else (
                compute_week_working_dates(w.week_start_date, 1)
                if w.week_start_date
                else None
            )
        )
        eff_week_start = cal["week_start_date"] if cal else w.week_start_date
        default_sched = cal["default_schedule_utc"] if cal else None
        result.append(
            {
                "id": w.id,
                "week_number": w.week_number,
                "title": w.title,
                "programme_year": prog_year or w.programme_year,
                "week_start_date": eff_week_start,
                "technologies": w.technologies,
                "topics_count": len(w.topics),
                "is_published": w.is_published,
                "scheduled_email_at": sched.scheduled_for if sched else default_sched,
                "email_status": sched.status if sched else "not_scheduled",
                "email_status_reason": (
                    sched.last_error
                    if sched is not None and sched.status in {"skipped", "failed"} and sched.last_error
                    else None
                ),
                "schedule_id": sched.id if sched else None,
            }
        )
    return result


def _format_week_range(week_start: date | None) -> str:
    if not week_start:
        return ""
    cal = compute_week_working_dates(week_start, 1)
    days = cal.get("working_days") or [week_start]
    start_d = days[0]
    end_d = cal.get("week_end_date") or days[-1]
    if start_d.month == end_d.month:
        return f"{start_d.strftime('%d')}–{end_d.strftime('%d %b')}"
    return f"{start_d.strftime('%d %b')}–{end_d.strftime('%d %b')}"


def get_workbook_sheets(db: Session) -> dict:
    """Return all 4 curriculum worksheets directly from PostgreSQL."""
    ensure_curriculum_seeded(db)
    weeks = list(
        db.scalars(
            select(LearningWeek)
            .options(selectinload(LearningWeek.topics).selectinload(LearningTopic.resources))
            .order_by(LearningWeek.week_number.asc())
        ).all()
    )
    all_resources = list(
        db.scalars(
            select(LearningResource).order_by(LearningResource.id.asc())
        ).all()
    )

    pre_induction_rows: list[dict] = []
    sql_python_rows: list[dict] = []
    data_fund_rows: list[dict] = []

    for w in weeks:
        wk_range = _format_week_range(w.week_start_date)
        for t in sorted(w.topics, key=lambda x: (x.display_order, x.id)):
            links = [r.url for r in t.resources if r.url]
            row = {
                "id": t.id,
                "week_number": w.week_number,
                "timeline": wk_range or f"Week {w.week_number}",
                "technology": t.technology,
                "topic": t.topic_name,
                "sub_topics": t.subtopics_text,
                "comments": t.comments,
                "links": links,
            }
            if t.source_sheet == SHEET_PRE_INDUCTION:
                pre_induction_rows.append(row)
            elif t.source_sheet in {SHEET_DATA_FUND, "Data Fundamentals"}:
                data_fund_rows.append(row)
            else:
                sql_python_rows.append(row)

    online_grouped: dict[tuple[str, str, str], list[str]] = {}
    for res in all_resources:
        if res.source_sheet not in {SHEET_ONLINE_RES, "Online Resources"}:
            continue
        key = (res.technology, res.topic_name, res.subtopics_text)
        bucket = online_grouped.setdefault(key, [])
        if res.url and res.url not in bucket:
            bucket.append(res.url)

    if not online_grouped:
        for res in all_resources:
            if res.technology.strip().lower() not in {"sql", "python"}:
                continue
            key = (res.technology, res.topic_name, res.subtopics_text)
            bucket = online_grouped.setdefault(key, [])
            if res.url and res.url not in bucket:
                bucket.append(res.url)

    online_resource_rows = [
        {
            "id": idx,
            "technology": tech,
            "topic": topic,
            "sub_topics": sub,
            "links": urls,
        }
        for idx, ((tech, topic, sub), urls) in enumerate(online_grouped.items(), start=1)
    ]

    return {
        "sheets": [
            {
                "key": "pre_induction",
                "name": SHEET_PRE_INDUCTION,
                "display_name": "Pre-Induction",
                "rows": pre_induction_rows,
            },
            {
                "key": "sql_python",
                "name": SHEET_SQL_PYTHON,
                "display_name": "SQL & Python",
                "rows": sql_python_rows,
            },
            {
                "key": "data_fundamentals",
                "name": SHEET_DATA_FUND,
                "display_name": "Data Fundamentals",
                "rows": data_fund_rows,
            },
            {
                "key": "online_resource",
                "name": SHEET_ONLINE_RES,
                "display_name": "Online Resources",
                "rows": online_resource_rows,
            },
        ]
    }


def _format_week_detail(
    db: Session,
    week: LearningWeek,
    *,
    batch_id: int | None = None,
) -> dict:
    topics = sorted(week.topics, key=lambda t: (t.display_order, t.id))
    batch: Batch | None = db.get(Batch, batch_id) if batch_id is not None else None
    if batch is None and batch_id is None:
        batch = db.scalar(select(Batch).where(Batch.is_active.is_(True)).order_by(Batch.id.asc()))

    eff_start = week.week_start_date
    working_days: list[date] = []
    if batch is not None:
        cal = compute_week_working_dates(batch.start_date, week.week_number)
        eff_start = cal["week_start_date"]
        working_days = cal["working_days"]
    elif week.week_start_date:
        working_days = compute_week_working_dates(week.week_start_date, 1)["working_days"]

    sched_stmt = select(EmailSchedule).where(EmailSchedule.week_id == week.id)
    if batch_id is not None:
        sched_stmt = sched_stmt.where(
            (EmailSchedule.batch_id == batch_id) | (EmailSchedule.batch_id.is_(None))
        )
    schedules = list(db.scalars(sched_stmt.order_by(EmailSchedule.id.desc())).all())

    return {
        "id": week.id,
        "week_number": week.week_number,
        "title": week.title,
        "programme_year": batch.programme_year if batch else week.programme_year,
        "week_start_date": eff_start,
        "working_days": working_days,
        "technologies": week.technologies,
        "learning_objectives": week.learning_objectives,
        "study_instructions": week.study_instructions,
        "material_markdown": week.material_markdown,
        "is_published": week.is_published,
        "updated_at": week.updated_at,
        "topics": [
            {
                "id": t.id,
                "source_sheet": t.source_sheet,
                "technology": t.technology,
                "topic_name": t.topic_name,
                "subtopics_text": t.subtopics_text,
                "comments": t.comments,
                "display_order": t.display_order,
                "resources": [
                    {"id": r.id, "title": r.title, "url": r.url}
                    for r in t.resources
                    if r.url
                ],
            }
            for t in topics
        ],
        "schedules": [_serialize_schedule(db, s) for s in schedules],
    }


def get_week_detail(
    db: Session,
    *,
    week_number: int,
    batch_id: int | None = None,
) -> dict:
    ensure_curriculum_seeded(db)
    week = db.scalar(
        select(LearningWeek)
        .options(selectinload(LearningWeek.topics).selectinload(LearningTopic.resources))
        .where(LearningWeek.week_number == week_number)
    )
    if week is None:
        raise NotFoundError(f"Learning week {week_number} not found.")
    return _format_week_detail(db, week, batch_id=batch_id)


def update_week(
    db: Session,
    *,
    week_number: int,
    actor: User | None = None,
    **fields,
) -> dict:
    week = db.scalar(
        select(LearningWeek)
        .options(selectinload(LearningWeek.topics).selectinload(LearningTopic.resources))
        .where(LearningWeek.week_number == week_number)
    )
    if week is None:
        raise NotFoundError(f"Learning week {week_number} not found.")
    for key, value in fields.items():
        if value is not None:
            setattr(week, key, value)
    db.commit()
    db.refresh(week)
    if actor:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="learning_week",
            entity_id=str(week.week_number),
            action="updated",
            details=f"Updated Week {week.week_number} material (published={week.is_published})",
        )
    return _format_week_detail(db, week)


def recalculate_calendar(
    db: Session,
    *,
    batch_id: int | None = None,
    programme_year: int | None = None,
    batch_start_date: date,
    actor: User | None = None,
) -> list[dict]:
    """Update the selected batch start date and recompute working-day week start dates."""
    ensure_curriculum_seeded(db)
    batch: Batch | None = db.get(Batch, batch_id) if batch_id is not None else None
    if batch is None and batch_id is None:
        batch = db.scalar(select(Batch).where(Batch.is_active.is_(True)).order_by(Batch.id.asc()))

    eff_year = programme_year or (batch.programme_year if batch else batch_start_date.year)
    anchor = batch_start_date or first_working_day_of_february(eff_year)
    if batch is not None:
        batch.start_date = anchor
        if programme_year is not None:
            batch.programme_year = programme_year

    weeks = list(
        db.scalars(
            select(LearningWeek)
            .options(selectinload(LearningWeek.topics).selectinload(LearningTopic.resources))
            .order_by(LearningWeek.week_number.asc())
        ).all()
    )
    for w in weeks:
        cal = compute_week_working_dates(anchor, w.week_number)
        w.programme_year = eff_year
        w.week_start_date = cal["week_start_date"]
        topics_tuple = [
            (
                t.technology,
                t.topic_name,
                t.subtopics_text,
                t.comments,
                [r.url for r in t.resources if r.url],
            )
            for t in sorted(w.topics, key=lambda x: (x.display_order, x.id))
        ]
        w.material_markdown = render_weekly_material_markdown(
            week_number=w.week_number,
            title=w.title,
            week_start_date=cal["week_start_date"],
            technologies=w.technologies,
            objectives=w.learning_objectives,
            instructions=w.study_instructions,
            topics=topics_tuple,
        )
    db.commit()
    if actor:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="learning_calendar",
            entity_id=str(batch.id if batch else eff_year),
            action="recalculated",
            details=f"Updated batch start date to {anchor.isoformat()}",
        )
    return list_weeks(db, batch_id=batch.id if batch else None)


def generate_weekly_document(
    db: Session, *, week_number: int, fmt: str = "pdf"
) -> tuple[str, bytes, str]:
    detail = get_week_detail(db, week_number=week_number)
    title = f"InternTrack - Week {detail['week_number']}: {detail['title']}"
    start_str = detail["week_start_date"].isoformat() if detail["week_start_date"] else "TBD"
    subtitle = f"Week Start (Working Day): {start_str} | Technologies: {detail['technologies']}"
    md_content = detail["material_markdown"] or f"# {title}\n\n{detail['learning_objectives']}"

    cleaned_fmt = fmt.strip().lower()
    if cleaned_fmt == "docx":
        return (
            f"week-{week_number}-learning-material.docx",
            export_service.generate_report_docx(title, subtitle, md_content),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    if cleaned_fmt == "md":
        return (
            f"week-{week_number}-learning-material.md",
            md_content.encode("utf-8"),
            "text/markdown",
        )
    return (
        f"week-{week_number}-learning-material.pdf",
        export_service.generate_report_pdf(title, subtitle, md_content),
        "application/pdf",
    )


# ==============================================================================
# Editable Email Recipients & Weekly Email Automation
# ==============================================================================
def list_recipients(db: Session) -> dict:
    saved = list(
        db.scalars(
            select(EmailRecipient).order_by(
                EmailRecipient.recipient_type.asc(), EmailRecipient.email.asc()
            )
        ).all()
    )
    interns = InternRepository(db).list_interns(include_inactive=False)
    batches = {b.id: b.name for b in InternRepository(db).list_batches(include_inactive=True)}
    eligible_interns = [
        {
            "id": i.id,
            "intern_code": i.intern_code,
            "name": i.name,
            "email": i.email,
            "batch_id": i.batch_id,
            "batch_name": batches.get(i.batch_id) if i.batch_id else None,
            "status": i.status,
        }
        for i in interns
        if i.status == "active"
    ]
    return {
        "saved_recipients": saved,
        "eligible_interns": eligible_interns,
    }


def create_recipient(
    db: Session, *, name: str, email: str, recipient_type: str = "custom"
) -> EmailRecipient:
    normalized = email.strip().lower()
    existing = db.scalar(select(EmailRecipient).where(EmailRecipient.email == normalized))
    if existing is not None:
        raise ConflictError(f"Recipient {normalized} already exists.")
    rec = EmailRecipient(
        name=name.strip(),
        email=normalized,
        recipient_type=recipient_type,
        is_active=True,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec


def update_recipient(db: Session, *, recipient_id: int, **fields) -> EmailRecipient:
    rec = db.get(EmailRecipient, recipient_id)
    if rec is None:
        raise NotFoundError(f"Recipient {recipient_id} not found.")
    for k, v in fields.items():
        if v is not None:
            if k == "email":
                v = v.strip().lower()
            elif isinstance(v, str):
                v = v.strip()
            setattr(rec, k, v)
    db.commit()
    db.refresh(rec)
    return rec


def delete_recipient(db: Session, *, recipient_id: int) -> None:
    rec = db.get(EmailRecipient, recipient_id)
    if rec is None:
        raise NotFoundError(f"Recipient {recipient_id} not found.")
    db.delete(rec)
    db.commit()


def bulk_import_recipients(
    db: Session,
    *,
    recipients: list[dict],
    actor: User,
) -> dict:
    """Upsert contacts extracted from the editable Excel grid without failing on duplicates."""
    existing_map = {
        r.email.strip().lower(): r for r in db.scalars(select(EmailRecipient)).all()
    }
    created = 0
    updated = 0
    skipped = 0
    for item in recipients:
        clean_email = str(item.get("email") or "").strip().lower()
        clean_name = str(item.get("name") or "").strip()
        rec_type = str(item.get("recipient_type") or "custom").strip() or "custom"
        if not is_valid_email(clean_email):
            skipped += 1
            continue
        existing = existing_map.get(clean_email)
        if existing is None:
            rec = EmailRecipient(
                name=clean_name,
                email=clean_email,
                recipient_type=rec_type if rec_type in {"head", "intern", "custom"} else "custom",
                is_active=True,
            )
            db.add(rec)
            existing_map[clean_email] = rec
            created += 1
        else:
            changed = False
            if not existing.is_active:
                existing.is_active = True
                changed = True
            if clean_name and not existing.name:
                existing.name = clean_name
                changed = True
            if changed:
                updated += 1
            else:
                skipped += 1
    db.commit()
    if created or updated:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="email_recipient",
            entity_id="bulk",
            action="imported_from_sheet",
            details=f"Imported recipients from sheet (created={created}, updated={updated}, skipped={skipped})",
        )
    listing = list_recipients(db)
    return {
        "created": created,
        "updated": updated,
        "skipped": skipped,
        "saved_recipients": listing["saved_recipients"],
        "eligible_interns": listing["eligible_interns"],
    }


def _format_week_date_range_for_export(
    *,
    week_number: int,
    week_start_date: date | None,
    anchor_date: date | None,
) -> str:
    cal = (
        compute_week_working_dates(anchor_date, week_number)
        if anchor_date is not None
        else (compute_week_working_dates(week_start_date, 1) if week_start_date else None)
    )
    if not cal or not cal.get("working_days"):
        return ""
    days = cal["working_days"]
    start_d = days[0]
    end_d = cal.get("week_end_date") or days[-1]
    if start_d == end_d:
        return format_ist_date(start_d)
    return f"{format_ist_date(start_d)} – {format_ist_date(end_d)}"


def build_cumulative_attachment_data(
    db: Session,
    *,
    week_number: int,
    batch_id: int | None = None,
) -> tuple[str, bytes, str, dict]:
    """Build cumulative Learning_Material.xlsx (Weeks 1..N with content) and preview metadata."""
    ensure_curriculum_seeded(db)
    target_week = db.scalar(select(LearningWeek).where(LearningWeek.week_number == week_number))
    if target_week is None:
        raise NotFoundError(f"Learning week {week_number} not found.")

    batch: Batch | None = db.get(Batch, batch_id) if batch_id is not None else None
    if batch is None and batch_id is None:
        batch = db.scalar(select(Batch).where(Batch.is_active.is_(True)).order_by(Batch.id.asc()))
    anchor_date = batch.start_date if batch is not None else None

    weeks = list(
        db.scalars(
            select(LearningWeek)
            .where(LearningWeek.week_number <= week_number)
            .options(selectinload(LearningWeek.topics).selectinload(LearningTopic.resources))
            .order_by(LearningWeek.week_number.asc())
        ).all()
    )

    sections: list[dict] = []
    target_has_content = False
    for w in weeks:
        ordered_topics = sorted(w.topics, key=lambda t: (t.display_order, t.id))
        if w.week_number == week_number and len(ordered_topics) > 0:
            target_has_content = True
        if not ordered_topics:
            continue
        date_range = _format_week_date_range_for_export(
            week_number=w.week_number,
            week_start_date=w.week_start_date,
            anchor_date=anchor_date,
        )
        topic_rows = []
        for t in ordered_topics:
            urls = [
                r.url.strip()
                for r in sorted(t.resources, key=lambda r: (r.display_order, r.id))
                if (r.url or "").strip()
            ]
            topic_rows.append(
                {
                    "technology": t.technology,
                    "source_sheet": t.source_sheet,
                    "topic_name": t.topic_name,
                    "subtopics_text": t.subtopics_text,
                    "comments": t.comments,
                    "links": urls,
                }
            )
        sections.append(
            {
                "week_number": w.week_number,
                "title": w.title,
                "date_range": date_range,
                "topics": topic_rows,
            }
        )

    filename = get_learning_attachment_filename()
    sheet_groups = group_sections_by_sheet(sections)
    xlsx_bytes = build_cumulative_learning_xlsx_bytes(week_sections=sections)
    preview = {
        "filename": filename,
        "mime_type": WORKBOOK_MIME_TYPE,
        "estimated_size": len(xlsx_bytes),
        "through_week": week_number,
        "has_content": target_has_content,
        "skip_reason": None if target_has_content else "Skipped: no content",
        "included_weeks": sections,
        "sheets": sheet_groups,
    }
    return filename, xlsx_bytes, WORKBOOK_MIME_TYPE, preview


def build_cumulative_attachment_preview(
    db: Session,
    *,
    week_number: int,
    batch_id: int | None = None,
) -> dict:
    _, _, _, preview = build_cumulative_attachment_data(
        db, week_number=week_number, batch_id=batch_id
    )
    return preview


def build_cumulative_attachment_file(
    db: Session,
    *,
    week_number: int,
    batch_id: int | None = None,
) -> tuple[str, bytes, str]:
    filename, xlsx_bytes, mime_type, _ = build_cumulative_attachment_data(
        db, week_number=week_number, batch_id=batch_id
    )
    return filename, xlsx_bytes, mime_type


def get_schedule_attachment_file(
    db: Session, *, schedule_id: int
) -> tuple[str, bytes, str]:
    sched = db.get(EmailSchedule, schedule_id)
    if sched is None:
        raise NotFoundError(f"Email schedule {schedule_id} not found.")
    if sched.attachment_bytes:
        return (
            sched.attachment_filename or get_learning_attachment_filename(),
            sched.attachment_bytes,
            WORKBOOK_MIME_TYPE,
        )
    if sched.week_id is not None:
        week = db.get(LearningWeek, sched.week_id)
        if week is not None:
            return build_cumulative_attachment_file(
                db, week_number=week.week_number, batch_id=sched.batch_id
            )
    raise NotFoundError("No downloadable attachment was recorded for this email schedule.")


def _default_week_email_content(
    detail: dict,
    *,
    prior_weeks: list[dict] | None = None,
) -> tuple[str, str]:
    """Generate dynamic, week-specific email subject & body aligned with Week N learning topics."""
    week_num = detail["week_number"]
    subject = f"Week {week_num}: {detail['title']}"

    days = detail.get("working_days") or []
    if days:
        week_range = (
            f"{format_ist_date(days[0])} to {format_ist_date(days[-1])}"
            if days[-1] != days[0]
            else format_ist_date(days[0])
        )
    elif detail.get("week_start_date"):
        week_range = format_ist_date(detail["week_start_date"])
    else:
        week_range = ""

    grouped: dict[str, list[str]] = {}
    for t in detail["topics"]:
        tech = t["technology"]
        urls = [r["url"] for r in (t.get("resources") or []) if (r.get("url") or "").strip()]
        sub_txt = (t.get("subtopics_text") or "").strip()
        comments_txt = (t.get("comments") or "").strip()

        lines_for_topic = [f"  • {t['topic_name']}"]
        if sub_txt:
            lines_for_topic.append(f"    Sub-topics: {sub_txt}")
        if comments_txt:
            lines_for_topic.append(f"    Notes: {comments_txt}")
        if urls:
            lines_for_topic.append(f"    Resources: {', '.join(urls)}")
        grouped.setdefault(tech, []).append("\n".join(lines_for_topic))

    topic_lines: list[str] = []
    for tech, bullets in grouped.items():
        topic_lines.append(f"{tech}:")
        topic_lines.extend(bullets)

    topics_block = (
        "\n".join(topic_lines)
        if topic_lines
        else "  • No curriculum topics configured for this week (delivery will be skipped)."
    )

    sections: list[str] = []
    range_suffix = f" ({week_range})" if week_range else ""
    sections.append("Hi [Intern Name],")
    sections.append(f"Welcome to Week {week_num}: {detail['title']}{range_suffix}.")

    objectives = (detail.get("learning_objectives") or "").strip()
    if objectives:
        sections.append(f"Week {week_num} Focus:\n{objectives}")

    sections.append(f"This week's topics:\n{topics_block}")

    instructions = (detail.get("study_instructions") or "").strip()
    if instructions:
        sections.append(f"Study Guidance:\n{instructions}")

    if prior_weeks:
        prior_summary = ", ".join(
            f"Week {pw['week_number']} ({pw['title']})" for pw in prior_weeks if pw.get("title")
        )
        if prior_summary:
            sections.append(f"Curriculum Continuity:\nBuilds on prior weeks covered: {prior_summary}.")

    att_name = get_learning_attachment_filename()
    sections.append(
        f"Attached is {att_name}, containing your cumulative study topics, descriptions, and "
        f"clickable resource links for Weeks 1 to {week_num}."
    )
    sections.append("Best regards,\nInternTrack Team")
    return subject, "\n\n".join(sections)


def _linkify_escaped_line(line: str) -> str:
    parts: list[str] = []
    last = 0
    for match in _URL_RE.finditer(line):
        url = match.group(0).rstrip(".,);")
        end_pos = match.start() + len(url)
        parts.append(html.escape(line[last:match.start()]))
        esc_url = html.escape(url, quote=True)
        parts.append(
            f'<a href="{esc_url}" target="_blank" rel="noreferrer" '
            f'style="color:#2B5797;text-decoration:underline">{esc_url}</a>'
        )
        last = end_pos
    parts.append(html.escape(line[last:]))
    return "".join(parts)


def _render_clean_email_html(personalized_text: str) -> str:
    escaped_lines = [_linkify_escaped_line(line) for line in personalized_text.split("\n")]
    body_html = "<br>".join(escaped_lines)
    return (
        "<div style=\"font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"
        "max-width:600px;margin:0 auto;padding:24px;background:#ffffff;color:#0F1E36;"
        "border:1px solid #E1E8F2;border-radius:12px;line-height:1.6;font-size:14px\">"
        "<div style=\"border-bottom:2px solid #14305F;padding-bottom:10px;margin-bottom:16px;"
        "font-weight:700;font-size:16px;color:#0B1F3F\">InternTrack Weekly Learning Plan</div>"
        f"<div>{body_html}</div>"
        "</div>"
    )


def preview_weekly_email(
    db: Session,
    *,
    week_number: int,
    batch_id: int | None = None,
    recipient_emails: list[str] | None = None,
    subject: str | None = None,
    body: str | None = None,
    attach_material: bool | None = None,
) -> dict:
    detail = get_week_detail(db, week_number=week_number, batch_id=batch_id)
    prior_weeks_rows = list(
        db.scalars(
            select(LearningWeek)
            .where(LearningWeek.week_number < week_number)
            .options(selectinload(LearningWeek.topics))
            .order_by(LearningWeek.week_number.asc())
        ).all()
    )
    prior_weeks = [
        {"week_number": pw.week_number, "title": pw.title}
        for pw in prior_weeks_rows
        if len(pw.topics) > 0
    ]
    default_subject, default_body = _default_week_email_content(detail, prior_weeks=prior_weeks)
    eff_subject = subject.strip() if subject else default_subject
    eff_body = body if body else default_body

    batch: Batch | None = db.get(Batch, batch_id) if batch_id is not None else None
    if batch is None and batch_id is None:
        batch = db.scalar(select(Batch).where(Batch.is_active.is_(True)).order_by(Batch.id.asc()))

    if recipient_emails is not None:
        resolved_recipients = [e.strip().lower() for e in recipient_emails if e.strip()]
    else:
        rec_data = list_recipients(db)
        batch_interns = [
            i
            for i in rec_data["eligible_interns"]
            if batch_id is None or i["batch_id"] == batch_id
        ]
        resolved_recipients = list(
            dict.fromkeys([i["email"].strip().lower() for i in batch_interns if i["email"]])
        )
        if not resolved_recipients:
            resolved_recipients = list(
                dict.fromkeys(r.email.strip().lower() for r in rec_data["saved_recipients"] if r.is_active)
            )

    if batch is not None:
        cal = compute_week_working_dates(batch.start_date, week_number)
        week_start_eff = cal["week_start_date"]
        default_sched = cal["default_schedule_utc"]
    else:
        start_anchor = detail["week_start_date"] or first_working_day_of_february(2027)
        cal = compute_week_working_dates(start_anchor, 1)
        week_start_eff = cal["week_start_date"]
        default_sched = cal["default_schedule_utc"]

    has_content = len(detail["topics"]) > 0
    should_attach = attach_material if attach_material is not None else has_content
    attachments = [get_learning_attachment_filename()] if should_attach else []

    return {
        "week_number": week_number,
        "week_start_date": week_start_eff,
        "subject": eff_subject,
        "body": eff_body,
        "default_subject": default_subject,
        "default_body": default_body,
        "recipient_emails": resolved_recipients,
        "attachments": attachments,
        "default_scheduled_for": default_sched,
    }


def _serialize_schedule(db: Session, sched: EmailSchedule) -> dict:
    logs = list(
        db.scalars(
            select(EmailDeliveryLog)
            .where(EmailDeliveryLog.schedule_id == sched.id)
            .order_by(EmailDeliveryLog.attempted_at.desc(), EmailDeliveryLog.id.desc())
        ).all()
    )
    return {
        "id": sched.id,
        "schedule_type": sched.schedule_type,
        "week_id": sched.week_id,
        "batch_id": sched.batch_id,
        "technology": sched.technology,
        "subject": sched.subject,
        "body": sched.body,
        "attachments": json.loads(sched.attachments_json or "[]"),
        "attachment_filename": sched.attachment_filename,
        "attachment_size": sched.attachment_size,
        "has_attachment_blob": bool(sched.attachment_bytes),
        "recipient_emails": json.loads(sched.recipient_emails_json or "[]"),
        "scheduled_for": sched.scheduled_for,
        "status": sched.status,
        "retry_count": sched.retry_count,
        "last_error": sched.last_error,
        "sent_at": sched.sent_at,
        "created_at": sched.created_at,
        "delivery_logs": [
            {
                "id": log_item.id,
                "schedule_id": log_item.schedule_id,
                "recipient_email": log_item.recipient_email,
                "status": log_item.status,
                "provider_message_id": log_item.provider_message_id,
                "error_detail": log_item.error_detail,
                "attempted_at": log_item.attempted_at,
            }
            for log_item in logs
        ],
    }


def list_email_schedules(db: Session) -> list[dict]:
    rows = list(
        db.scalars(
            select(EmailSchedule).order_by(EmailSchedule.scheduled_for.desc(), EmailSchedule.id.desc())
        ).all()
    )
    return [_serialize_schedule(db, s) for s in rows]


def create_email_schedule(
    db: Session,
    *,
    week_number: int,
    subject: str,
    body: str,
    recipient_emails: list[str],
    scheduled_for: datetime,
    attachments: list[str],
    send_immediately: bool,
    batch_id: int | None,
    actor: User,
    gmail_adapter: GmailAdapter | None = None,
) -> dict:
    ensure_curriculum_seeded(db)
    week = db.scalar(select(LearningWeek).where(LearningWeek.week_number == week_number))
    if week is None:
        raise NotFoundError(f"Learning week {week_number} not found.")

    cleaned_recipients = list(dict.fromkeys(e.strip().lower() for e in recipient_emails if e.strip()))
    if not cleaned_recipients:
        raise ValueError("At least one valid recipient email is required.")

    existing_sent = db.scalar(
        select(EmailSchedule).where(
            EmailSchedule.schedule_type == "weekly",
            EmailSchedule.week_id == week.id,
            EmailSchedule.status == "sent",
        )
    )
    if existing_sent is not None and not send_immediately:
        raise ConflictError(
            f"Week {week_number} already has a sent email schedule (#{existing_sent.id})."
        )

    sched_dt = scheduled_for if scheduled_for.tzinfo else scheduled_for.replace(tzinfo=timezone.utc)
    sched = EmailSchedule(
        schedule_type="weekly",
        week_id=week.id,
        batch_id=batch_id,
        subject=subject.strip(),
        body=body,
        attachments_json=json.dumps(attachments),
        recipient_emails_json=json.dumps(cleaned_recipients),
        scheduled_for=sched_dt,
        status="scheduled",
        created_by=actor.id,
    )
    db.add(sched)
    db.commit()
    db.refresh(sched)

    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="email_schedule",
        entity_id=str(sched.id),
        action="scheduled",
        details=f"Week {week_number} scheduled for {sched_dt.isoformat()} ({len(cleaned_recipients)} recipients)",
    )

    if send_immediately and gmail_adapter is not None:
        return dispatch_schedule_by_id(
            db, schedule_id=sched.id, gmail_adapter=gmail_adapter, actor=actor
        )
    return _serialize_schedule(db, sched)


def update_email_schedule(
    db: Session,
    *,
    schedule_id: int,
    actor: User,
    subject: str | None = None,
    body: str | None = None,
    recipient_emails: list[str] | None = None,
    scheduled_for: datetime | None = None,
    attachments: list[str] | None = None,
    status: str | None = None,
) -> dict:
    sched = db.get(EmailSchedule, schedule_id)
    if sched is None:
        raise NotFoundError(f"Email schedule {schedule_id} not found.")
    if sched.status == "sent":
        raise ConflictError("Cannot edit an email schedule that has already been sent.")

    if subject is not None:
        sched.subject = subject.strip()
    if body is not None:
        sched.body = body
    if recipient_emails is not None:
        cleaned = list(dict.fromkeys(e.strip().lower() for e in recipient_emails if e.strip()))
        if not cleaned:
            raise ValueError("Recipient list cannot be empty.")
        sched.recipient_emails_json = json.dumps(cleaned)
    if scheduled_for is not None:
        sched.scheduled_for = (
            scheduled_for if scheduled_for.tzinfo else scheduled_for.replace(tzinfo=timezone.utc)
        )
    if attachments is not None:
        sched.attachments_json = json.dumps(attachments)
    if status is not None:
        sched.status = status

    db.commit()
    db.refresh(sched)
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="email_schedule",
        entity_id=str(sched.id),
        action="updated",
        details=f"Updated schedule #{sched.id} (status={sched.status})",
    )
    return _serialize_schedule(db, sched)


def _lookup_recipient_names(db: Session) -> dict[str, str]:
    names: dict[str, str] = {}
    for rec in db.scalars(select(EmailRecipient)).all():
        if rec.name:
            names[rec.email.strip().lower()] = rec.name
    for u in UserRepository(db).list_users(include_inactive=True):
        names.setdefault(u.email.strip().lower(), u.name)
    for i in InternRepository(db).list_interns(include_inactive=True):
        names[i.email.strip().lower()] = i.name
    return names


def dispatch_schedule_by_id(
    db: Session,
    *,
    schedule_id: int,
    gmail_adapter: GmailAdapter,
    actor: User | None = None,
) -> dict:
    res = db.execute(
        update(EmailSchedule)
        .where(
            EmailSchedule.id == schedule_id,
            EmailSchedule.status.in_(["scheduled", "failed"]),
        )
        .values(status="processing")
    )
    db.commit()

    sched = db.get(EmailSchedule, schedule_id)
    if sched is None:
        raise NotFoundError(f"Email schedule {schedule_id} not found.")
    if res.rowcount == 0:
        if sched.status == "sent":
            raise ConflictError("This email schedule has already been sent (duplicate prevented).")
        raise ConflictError(f"Cannot dispatch email schedule in status '{sched.status}'.")

    recipients: list[str] = json.loads(sched.recipient_emails_json or "[]")
    attachment_names: list[str] = json.loads(sched.attachments_json or "[]")

    week: LearningWeek | None = None
    if sched.week_id is not None:
        week = db.scalar(
            select(LearningWeek)
            .where(LearningWeek.id == sched.week_id)
            .options(selectinload(LearningWeek.topics))
        )
        if week is not None and sched.schedule_type == "weekly" and len(week.topics) == 0:
            sched.status = "skipped"
            sched.last_error = "Skipped: no content"
            sched.sent_at = None
            db.commit()
            lc = LifecycleRepository(db)
            lc.create_notification(
                category="email_delivery",
                title=f"Email '{sched.subject}': skipped",
                message=f"Week {week.week_number} has no content (Skipped: no content).",
            )
            if actor:
                lc.add_audit_log(
                    actor_id=actor.id,
                    actor_email=actor.email,
                    entity_type="email_schedule",
                    entity_id=str(sched.id),
                    action="skipped",
                    details="Skipped: no content",
                )
            db.refresh(sched)
            return _serialize_schedule(db, sched)

    attachments: list[tuple[str, bytes, str]] = []
    if sched.attachment_bytes and (
        sched.schedule_type == "custom"
        or attachment_names == ["workbook"]
        or (sched.attachment_filename and sched.attachment_filename in attachment_names and sched.week_id is None)
    ):
        attachments.append(
            (
                sched.attachment_filename or get_learning_attachment_filename(),
                bytes(sched.attachment_bytes),
                WORKBOOK_MIME_TYPE,
            )
        )
    elif week is not None and (attachment_names or week.week_number == 1):
        att_name, att_bytes, att_mime = build_cumulative_attachment_file(
            db, week_number=week.week_number, batch_id=sched.batch_id
        )
        sched.attachment_filename = att_name
        sched.attachment_size = len(att_bytes)
        sched.attachment_bytes = att_bytes
        db.commit()
        attachments.append((att_name, att_bytes, att_mime))

    merge_ctx: dict = {}
    if getattr(sched, "merge_context_json", None):
        try:
            merge_ctx = json.loads(sched.merge_context_json or "{}")
        except Exception:
            merge_ctx = {}
    by_email_ctx: dict[str, dict[str, str]] = merge_ctx.get("by_email") or {}
    fallback_ctx: dict[str, str] = merge_ctx.get("fallback") or {}
    sheet_names_by_email: dict[str, str] = merge_ctx.get("names_by_email") or {}

    name_map = _lookup_recipient_names(db)
    for k, v in sheet_names_by_email.items():
        if v and k.lower() not in name_map:
            name_map[k.lower()] = v

    sent_count = 0
    failed_count = 0
    errors: list[str] = []

    for email in recipients:
        norm_email = email.strip().lower()
        r_name = name_map.get(norm_email, "Intern")
        row_data = by_email_ctx.get(norm_email) or fallback_ctx
        personalized_subject = render_template_with_context(
            sched.subject,
            recipient_name=r_name,
            recipient_email=email,
            row_data=row_data,
        )
        personalized_text = render_template_with_context(
            sched.body,
            recipient_name=r_name,
            recipient_email=email,
            row_data=row_data,
        )
        body_html = _render_clean_email_html(personalized_text)
        try:
            send_res = gmail_adapter.send_email(
                to_emails=[email],
                subject=personalized_subject,
                body_text=personalized_text,
                body_html=body_html,
                use_bcc=False,
                attachments=attachments or None,
            )
            msg_id = str(send_res.get("message_id") or "")
            if not msg_id:
                raise RuntimeError("Email provider did not confirm send with a message_id.")
            db.add(
                EmailDeliveryLog(
                    schedule_id=sched.id,
                    recipient_email=email,
                    status="sent",
                    provider_message_id=msg_id,
                )
            )
            sent_count += 1
        except Exception as exc:
            failed_count += 1
            err_msg = str(exc)
            errors.append(f"{email}: {err_msg}")
            db.add(
                EmailDeliveryLog(
                    schedule_id=sched.id,
                    recipient_email=email,
                    status="failed",
                    error_detail=err_msg,
                )
            )

    sched.status = "sent" if failed_count == 0 and sent_count > 0 else "failed"
    sched.sent_at = datetime.now(timezone.utc) if sent_count > 0 else None
    sched.last_error = "; ".join(errors[:5])
    if failed_count > 0:
        sched.retry_count += 1
    db.commit()

    lc = LifecycleRepository(db)
    lc.create_notification(
        category="email_delivery",
        title=f"Email '{sched.subject}': {sched.status}",
        message=f"Sent to {sent_count}/{len(recipients)} recipient(s)."
        + (f" Errors: {sched.last_error}" if sched.last_error else ""),
    )
    if actor:
        lc.add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="email_schedule",
            entity_id=str(sched.id),
            action=sched.status,
            details=f"sent={sent_count}, failed={failed_count}",
        )
    db.refresh(sched)
    return _serialize_schedule(db, sched)


def send_test_weekly_email(
    db: Session,
    *,
    week_number: int | None,
    actor: User,
    gmail_adapter: GmailAdapter,
    recipient_email: str | None = None,
    preview_recipient_name: str | None = None,
    subject: str | None = None,
    body: str | None = None,
    batch_id: int | None = None,
    attach_material: bool = True,
    attachment_source: str | None = None,
    preview_row_data: dict[str, str] | None = None,
    sheet_columns: list[str] | None = None,
    sheet_rows: list[dict[str, str]] | None = None,
) -> dict:
    """Send an immediate test copy of a weekly or custom sheet email to the chosen test inbox."""
    target_email = (recipient_email if recipient_email is not None else actor.email or "").strip().lower()
    if not target_email or not is_valid_email(target_email):
        raise ValueError(
            "Enter a valid email address to receive the test email (for example, you@gmail.com)."
        )
    # Prevent silent bounces when using Dev Quick Sign-In (@example.com) with the real Gmail adapter.
    if target_email.endswith("@example.com") and type(gmail_adapter) is GmailAdapter:
        raise ValueError(
            f"Cannot send a real test email to synthetic address '{target_email}'. "
            "Enter a real inbox address in the Send Test prompt."
        )

    eff_source = attachment_source or ("weekly_cumulative" if week_number is not None else "workbook")
    if week_number is not None and not (subject and body):
        preview = preview_weekly_email(
            db,
            week_number=week_number,
            batch_id=batch_id,
            subject=subject,
            body=body,
        )
        eff_subject = preview["subject"]
        eff_body = preview["body"]
    else:
        eff_subject = (subject or "InternTrack Update").strip()
        eff_body = body or ""

    name_map = _lookup_recipient_names(db)
    chosen_name = (
        (preview_recipient_name or "").strip()
        or name_map.get(target_email)
        or actor.name
        or "Intern Head"
    )
    ctx_lookup = build_context_lookup_from_rows(sheet_columns or [], sheet_rows or [])
    row_data = (
        ctx_lookup.get(target_email)
        or preview_row_data
        or (sheet_rows[0] if sheet_rows else {})
    )
    resolved_subject = render_template_with_context(
        eff_subject,
        recipient_name=chosen_name,
        recipient_email=target_email,
        row_data=row_data,
    )
    personalized_text = render_template_with_context(
        eff_body,
        recipient_name=chosen_name,
        recipient_email=target_email,
        row_data=row_data,
    )
    body_html = _render_clean_email_html(personalized_text)
    attachments: list[tuple[str, bytes, str]] = []
    att_name: str | None = None
    att_size: int | None = None
    if attach_material:
        if week_number is not None and eff_source == "weekly_cumulative":
            att_name, att_bytes, att_mime = build_cumulative_attachment_file(
                db, week_number=week_number, batch_id=batch_id
            )
            att_size = len(att_bytes)
            attachments.append((att_name, att_bytes, att_mime))
        else:
            wb = ensure_workbook_stored(db)
            att_name = wb.filename
            att_size = wb.file_size
            attachments.append((att_name, bytes(wb.file_bytes), WORKBOOK_MIME_TYPE))

    test_subject = f"[TEST] {resolved_subject}"
    res = gmail_adapter.send_email(
        to_emails=[target_email],
        subject=test_subject,
        body_text=personalized_text,
        body_html=body_html,
        use_bcc=False,
        attachments=attachments or None,
    )
    msg_id = str(res.get("message_id") or "")
    if not msg_id:
        raise RuntimeError("Email provider did not confirm send with a message_id.")
    return {
        "sent_to": target_email,
        "subject": test_subject,
        "message_id": msg_id,
        "attachment_filename": att_name,
        "attachment_size": att_size,
    }


def preview_unified_email(
    db: Session,
    *,
    week_number: int | None,
    batch_id: int | None,
    subject: str,
    body: str,
    recipient_emails: list[str],
    preview_recipient_email: str | None,
    preview_row_data: dict[str, str] | None,
    sheet_columns: list[str],
    sheet_rows: list[dict[str, str]],
    attach_material: bool,
    attachment_source: str,
) -> dict:
    """Resolve dynamic placeholders, HTML body, and live attachment info for the unified email studio."""
    name_map = _lookup_recipient_names(db)
    contacts = extract_contacts_from_sheet(sheet_columns, sheet_rows)
    for c in contacts:
        if c["name"] and c["email"] not in name_map:
            name_map[c["email"]] = c["name"]

    ctx_lookup = build_context_lookup_from_rows(sheet_columns, sheet_rows)
    cleaned_emails = list(dict.fromkeys(e.strip().lower() for e in recipient_emails if e.strip()))
    chosen_email = (preview_recipient_email or "").strip().lower() or (
        cleaned_emails[0] if cleaned_emails else (contacts[0]["email"] if contacts else "")
    )
    chosen_name = name_map.get(chosen_email, "Intern" if chosen_email else "Preview Recipient")
    row_data = (
        ctx_lookup.get(chosen_email)
        or preview_row_data
        or (sheet_rows[0] if sheet_rows else {})
    )

    resolved_subject = render_template_with_context(
        subject or (f"Week {week_number}" if week_number else "InternTrack Update"),
        recipient_name=chosen_name,
        recipient_email=chosen_email or "intern@example.com",
        row_data=row_data,
    )
    resolved_body = render_template_with_context(
        body,
        recipient_name=chosen_name,
        recipient_email=chosen_email or "intern@example.com",
        row_data=row_data,
    )
    resolved_html = _render_clean_email_html(resolved_body)

    att_filename: str | None = None
    att_size: int | None = None
    if attach_material:
        if week_number is not None and attachment_source == "weekly_cumulative":
            try:
                fname, fbytes, _mime, _meta = build_cumulative_attachment_data(
                    db, week_number=week_number, batch_id=batch_id
                )
                att_filename = fname
                att_size = len(fbytes)
            except NotFoundError:
                att_filename = None
                att_size = None
        else:
            wb = ensure_workbook_stored(db)
            att_filename = wb.filename
            att_size = wb.file_size

    return {
        "resolved_subject": resolved_subject,
        "resolved_body": resolved_body,
        "resolved_html": resolved_html,
        "preview_recipient_name": chosen_name,
        "preview_recipient_email": chosen_email,
        "recipient_count": len(cleaned_emails),
        "attachment_filename": att_filename,
        "attachment_size": att_size,
        "available_placeholders": extract_available_placeholders(sheet_columns),
    }


def send_or_schedule_unified_email(
    db: Session,
    *,
    week_number: int | None,
    batch_id: int | None,
    subject: str,
    body: str,
    recipient_emails: list[str],
    scheduled_for: datetime | None,
    send_immediately: bool,
    attach_material: bool,
    attachment_source: str,
    sheet_columns: list[str],
    sheet_rows: list[dict[str, str]],
    fallback_row_data: dict[str, str] | None,
    actor: User,
    gmail_adapter: GmailAdapter,
) -> dict:
    """Create and immediately dispatch or schedule a custom or weekly email from the unified workspace."""
    ensure_curriculum_seeded(db)
    cleaned_recipients = list(
        dict.fromkeys(e.strip().lower() for e in recipient_emails if is_valid_email(e))
    )
    if not cleaned_recipients:
        raise ValueError("At least one valid recipient email is required.")

    week: LearningWeek | None = None
    if week_number is not None:
        week = db.scalar(select(LearningWeek).where(LearningWeek.week_number == week_number))
        if week is None:
            raise NotFoundError(f"Learning week {week_number} not found.")

    use_weekly_cumulative = (
        week is not None and attach_material and attachment_source == "weekly_cumulative"
    )
    schedule_type = "weekly" if (week is not None and attachment_source == "weekly_cumulative") else "custom"

    contacts = extract_contacts_from_sheet(sheet_columns, sheet_rows)
    merge_ctx = {
        "by_email": build_context_lookup_from_rows(sheet_columns, sheet_rows),
        "fallback": fallback_row_data or (sheet_rows[0] if sheet_rows else {}),
        "names_by_email": {c["email"]: c["name"] for c in contacts},
    }

    att_filename: str | None = None
    att_size: int | None = None
    att_bytes: bytes | None = None
    attachments_meta: list[str] = []

    if attach_material:
        if use_weekly_cumulative and week is not None:
            att_filename = get_learning_attachment_filename()
            attachments_meta = [att_filename]
        else:
            wb = ensure_workbook_stored(db)
            att_filename = wb.filename
            att_size = wb.file_size
            att_bytes = bytes(wb.file_bytes)
            attachments_meta = [att_filename]

    eff_sched_dt = scheduled_for or datetime.now(timezone.utc)
    if eff_sched_dt.tzinfo is None:
        eff_sched_dt = eff_sched_dt.replace(tzinfo=timezone.utc)

    sched = EmailSchedule(
        schedule_type=schedule_type,
        week_id=week.id if week else None,
        batch_id=batch_id,
        subject=subject.strip(),
        body=body,
        attachments_json=json.dumps(attachments_meta),
        attachment_filename=att_filename,
        attachment_size=att_size,
        attachment_bytes=att_bytes,
        merge_context_json=json.dumps(merge_ctx),
        recipient_emails_json=json.dumps(cleaned_recipients),
        scheduled_for=eff_sched_dt,
        status="scheduled",
        created_by=actor.id,
    )
    db.add(sched)
    db.commit()
    db.refresh(sched)

    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="email_schedule",
        entity_id=str(sched.id),
        action="scheduled" if not send_immediately else "queued_immediate",
        details=f"Unified {schedule_type} email #{sched.id} ({len(cleaned_recipients)} recipients)",
    )

    if send_immediately:
        return dispatch_schedule_by_id(
            db, schedule_id=sched.id, gmail_adapter=gmail_adapter, actor=actor
        )
    return _serialize_schedule(db, sched)


def dispatch_due_email_schedules(
    db: Session, *, gmail_adapter: GmailAdapter
) -> dict:
    now = datetime.now(timezone.utc)
    due = list(
        db.scalars(
            select(EmailSchedule)
            .where(
                EmailSchedule.scheduled_for <= now,
                (
                    (EmailSchedule.status == "scheduled")
                    | (
                        (EmailSchedule.status == "failed")
                        & (EmailSchedule.retry_count < MAX_EMAIL_RETRIES)
                    )
                ),
            )
            .order_by(EmailSchedule.scheduled_for.asc())
        ).all()
    )
    processed = 0
    sent = 0
    failed = 0
    for sched in due:
        processed += 1
        try:
            res = dispatch_schedule_by_id(
                db, schedule_id=sched.id, gmail_adapter=gmail_adapter
            )
            if res["status"] == "sent":
                sent += 1
            else:
                failed += 1
        except ConflictError:
            continue
    return {"processed": processed, "sent": sent, "failed": failed}
