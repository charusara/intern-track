"""Curriculum workbook extractor reading exclusively from external TRAINING_MATERIAL_PATH.

Supports the 4 worksheets (Pre-Induction, SQL & Python, Data Fundamentals, Online Resources),
preserves explicit gaps in week numbering (Weeks 5 and 9), joins resource links to topics by
normalized topic name, and degrades cleanly without crashing when no workbook path is configured.
"""

from datetime import date
from io import BytesIO
import logging
from pathlib import Path
import re

from openpyxl import Workbook, load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import compute_week_working_dates, first_working_day_of_february
from app.models.curriculum import LearningResource, LearningTopic, LearningWeek

logger = logging.getLogger("interntrack.curriculum")

SHEET_PRE_INDUCTION = "Pre-Induction (Soft Skills, Exc"
SHEET_SQL_PYTHON = "SQL & Python"
SHEET_DATA_FUND = "Data Fundamentals"
SHEET_ONLINE_RES = "Online Resource"

_TOPIC_ALIAS_MAP = {
    "materilized views": "materialized views",
    "having vs where": "having and where vs having",
    "file operations": "file handling",
}

_WEEK_NUM_RE = re.compile(r"(\d+)")


def _normalize_topic(tech: str, topic: str) -> tuple[str, str]:
    t_norm = topic.strip().lower()
    t_norm = _TOPIC_ALIAS_MAP.get(t_norm, t_norm)
    return tech.strip().lower(), t_norm


def _parse_week_number(raw: object) -> int | None:
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        num = int(raw)
        return num if num >= 1 else None
    text = str(raw).strip()
    if not text:
        return None
    match = _WEEK_NUM_RE.search(text)
    if not match:
        return None
    num = int(match.group(1))
    return num if num >= 1 else None


def _split_links(raw_links: list[str]) -> list[str]:
    urls: list[str] = []
    for chunk in raw_links:
        for line in str(chunk or "").replace(",", "\n").splitlines():
            u = line.strip()
            if u and u not in urls:
                urls.append(u)
    return urls


def render_weekly_material_markdown(
    *,
    week_number: int,
    title: str,
    week_start_date: date,
    technologies: str,
    objectives: str,
    instructions: str,
    topics: list[tuple[str, str, str, str, list[str]]],
) -> str:
    lines = [
        f"# Week {week_number}: {title}",
        f"**Week Start Date (Working Day):** {week_start_date.isoformat()}",
        f"**Technologies:** {technologies}",
        "",
        "## Learning Objectives",
        objectives,
        "",
        "## Weekly Study Instructions",
        instructions,
        "",
        "## Topics & Subtopics",
    ]
    for tech, topic_name, subtopics_text, comments, urls in topics:
        lines.append(f"### {tech} — {topic_name}")
        if subtopics_text:
            lines.append(f"- **Subtopics:** {subtopics_text}")
        if comments:
            lines.append(f"- **Notes:** {comments}")
        for idx, url in enumerate(urls, start=1):
            lines.append(f"- **Reference {idx}:** {url}")
        lines.append("")
    return "\n".join(lines).strip()


def _classify_sheet_name(title: str) -> str | None:
    low = title.strip().lower()
    if low.startswith("pre-induction") or low == "pre_induction":
        return "pre_induction"
    if "sql" in low and "python" in low:
        return "sql_python"
    if "fundamental" in low or "fundamentatls" in low:
        return "data_fundamentals"
    if "online" in low and "resource" in low:
        return "online_resource"
    return None


def _parse_curriculum_wb(
    wb: Workbook,
) -> tuple[list[dict], list[tuple[str, str, str, list[str]]], list[str]]:
    """Parse an open openpyxl Workbook across Pre-Induction, SQL & Python, Data Fundamentals, and Online Resources."""
    online_resources: list[tuple[str, str, str, list[str]]] = []
    topics_by_week: dict[int, list[tuple[str, str, str, str, str, list[str]]]] = {}
    warnings: list[str] = []

    for ws in wb.worksheets:
        kind = _classify_sheet_name(ws.title)
        if kind is None:
            continue

        rows_iter = ws.iter_rows(values_only=False)
        header_cells = next(rows_iter, None)
        if not header_cells:
            continue
        headers = [str(c.value or "").strip().lower() for c in header_cells]
        col_idx = {h: idx for idx, h in enumerate(headers) if h}

        def _cell_val(row: tuple, *candidates: str) -> str:
            for cand in candidates:
                for h_name, idx in col_idx.items():
                    if cand == h_name or cand in h_name:
                        if idx < len(row) and row[idx].value is not None:
                            return str(row[idx].value).strip()
            return ""

        def _extract_links(row: tuple) -> list[str]:
            collected: list[str] = []
            for h_name, idx in col_idx.items():
                if idx >= len(row):
                    continue
                cell_obj = row[idx]
                is_link_col = "link" in h_name or "url" in h_name or "reference" in h_name
                hyperlink_target = (
                    cell_obj.hyperlink.target.strip()
                    if getattr(cell_obj, "hyperlink", None) and cell_obj.hyperlink.target
                    else ""
                )
                if is_link_col:
                    if hyperlink_target:
                        collected.append(hyperlink_target)
                    if cell_obj.value is not None:
                        val_str = str(cell_obj.value).strip()
                        if val_str and (
                            "http://" in val_str
                            or "https://" in val_str
                            or not hyperlink_target
                        ):
                            collected.append(val_str)
                elif hyperlink_target and hyperlink_target.startswith(("http://", "https://")):
                    collected.append(hyperlink_target)
            return _split_links(collected)

        for row in rows_iter:
            if not row or not any(c.value is not None for c in row):
                continue
            tech = _cell_val(row, "technology", "tech")
            topic_name = _cell_val(row, "topic")
            if not topic_name:
                continue
            sub_txt = _cell_val(row, "sub-topics", "sub topics", "subtopics", "sub_topics")
            comments = _cell_val(row, "comments", "comment", "notes")
            links = _extract_links(row)

            if kind == "online_resource":
                online_resources.append((tech or "General", topic_name, sub_txt, links))
                continue

            if kind == "pre_induction":
                wk_num = _parse_week_number(_cell_val(row, "week", "timeline")) or 1
                sheet_label = SHEET_PRE_INDUCTION
            elif kind == "data_fundamentals":
                wk_num = _parse_week_number(_cell_val(row, "week", "timeline")) or 10
                sheet_label = SHEET_DATA_FUND
            else:
                wk_num = _parse_week_number(_cell_val(row, "timeline", "week"))
                if wk_num is None:
                    warnings.append(f"Skipped topic '{topic_name}' in '{ws.title}' without week number.")
                    continue
                sheet_label = SHEET_SQL_PYTHON

            topics_by_week.setdefault(wk_num, []).append(
                (sheet_label, tech or "General", topic_name, sub_txt, comments, links)
            )

    weeks_out: list[dict] = []
    for wk_num in sorted(topics_by_week.keys()):
        items = topics_by_week[wk_num]
        primary_sheet = items[0][0]
        techs = ", ".join(dict.fromkeys(t[1] for t in items))
        topic_titles = ", ".join(t[2] for t in items[:3])
        title = (
            "Pre-Induction Fundamentals"
            if wk_num == 1
            else f"{techs}: {topic_titles}" if topic_titles else f"Week {wk_num}"
        )
        weeks_out.append(
            {
                "week_number": wk_num,
                "source_sheet": primary_sheet,
                "title": title[:250],
                "technologies": techs[:250],
                "learning_objectives": (
                    f"Complete all {wk_num == 1 and 'pre-induction' or f'Week {wk_num}'} topics."
                ),
                "study_instructions": "Review topics and complete linked study exercises.",
                "topics": [(t[1], t[2], t[3], t[4], t[5]) for t in items],
            }
        )
    return weeks_out, online_resources, warnings


def parse_curriculum_xlsx(
    file_path: Path,
) -> tuple[list[dict], list[tuple[str, str, str, list[str]]], list[str]]:
    """Parse an external .xlsx curriculum workbook including embedded Excel hyperlinks."""
    wb = load_workbook(filename=str(file_path), data_only=True, read_only=False)
    try:
        return _parse_curriculum_wb(wb)
    finally:
        wb.close()


def parse_curriculum_xlsx_bytes(
    xlsx_bytes: bytes,
) -> tuple[list[dict], list[tuple[str, str, str, list[str]]], list[str]]:
    """Parse uploaded or edited in-memory .xlsx workbook bytes cleanly."""
    wb = load_workbook(filename=BytesIO(xlsx_bytes), data_only=True, read_only=False)
    try:
        return _parse_curriculum_wb(wb)
    finally:
        wb.close()


def check_external_workbook_status() -> dict:
    """Return safe configuration status without leaking filesystem paths."""
    raw = (settings.training_material_path or "").strip()
    if not raw:
        return {
            "configured": False,
            "available": False,
            "status_message": "External training workbook is not configured. Manage weeks in the UI or upload a workbook.",
        }
    p = Path(raw)
    if not p.is_file():
        return {
            "configured": True,
            "available": False,
            "status_message": "Configured external training workbook was not found at startup; existing database curriculum remains active.",
        }
    return {
        "configured": True,
        "available": True,
        "status_message": "External training workbook source is configured.",
    }


def _upsert_parsed_curriculum(
    db: Session,
    *,
    weeks_data: list[dict],
    online_resources: list[tuple[str, str, str, list[str]]],
    warnings: list[str],
    batch_start_date: date | None = None,
    programme_year: int = 2027,
) -> dict:
    anchor = batch_start_date or first_working_day_of_february(programme_year)

    resource_lookup: dict[tuple[str, str], list[str]] = {}
    for tech, tname, _sub, urls in online_resources:
        key = _normalize_topic(tech, tname)
        bucket = resource_lookup.setdefault(key, [])
        for u in urls:
            if u not in bucket:
                bucket.append(u)

    existing_map = {
        w.week_number: w for w in db.scalars(select(LearningWeek)).all()
    }
    weeks_created = 0
    weeks_updated = 0
    topics_imported = 0
    links_imported = 0
    topic_by_norm: dict[tuple[str, str], LearningTopic] = {}

    for wk in weeks_data:
        wk_num = wk["week_number"]
        sheet_name = wk["source_sheet"]
        cal = compute_week_working_dates(anchor, wk_num)
        enriched_topics: list[tuple[str, str, str, str, list[str]]] = []
        for tech, tname, sub_txt, comments, inline_urls in wk["topics"]:
            matched_urls = list(inline_urls)
            for u in resource_lookup.get(_normalize_topic(tech, tname), []):
                if u not in matched_urls:
                    matched_urls.append(u)
            enriched_topics.append((tech, tname, sub_txt, comments, matched_urls))

        material_md = render_weekly_material_markdown(
            week_number=wk_num,
            title=wk["title"],
            week_start_date=cal["week_start_date"],
            technologies=wk["technologies"],
            objectives=wk["learning_objectives"],
            instructions=wk["study_instructions"],
            topics=enriched_topics,
        )

        week_row = existing_map.get(wk_num)
        if week_row is None:
            week_row = LearningWeek(
                week_number=wk_num,
                title=wk["title"],
                programme_year=programme_year,
                week_start_date=cal["week_start_date"],
                technologies=wk["technologies"],
                learning_objectives=wk["learning_objectives"],
                study_instructions=wk["study_instructions"],
                material_markdown=material_md,
                is_published=True,
            )
            db.add(week_row)
            db.flush()
            existing_map[wk_num] = week_row
            weeks_created += 1
        else:
            week_row.title = wk["title"]
            week_row.technologies = wk["technologies"]
            week_row.learning_objectives = wk["learning_objectives"]
            week_row.study_instructions = wk["study_instructions"]
            week_row.material_markdown = material_md
            if week_row.week_start_date is None:
                week_row.week_start_date = cal["week_start_date"]
            week_row.topics.clear()
            db.flush()
            weeks_updated += 1

        for order_idx, (tech, tname, sub_txt, comments, urls) in enumerate(enriched_topics, start=1):
            topic_row = LearningTopic(
                week=week_row,
                source_sheet=sheet_name,
                technology=tech,
                topic_name=tname,
                subtopics_text=sub_txt,
                comments=comments,
                display_order=order_idx,
            )
            db.add(topic_row)
            db.flush()
            topic_by_norm[_normalize_topic(tech, tname)] = topic_row
            topics_imported += 1

            for r_idx, url in enumerate(urls, start=1):
                res_source = (
                    sheet_name
                    if url
                    in dict.fromkeys(
                        next((x[4] for x in wk["topics"] if x[0] == tech and x[1] == tname), [])
                    )
                    else SHEET_ONLINE_RES
                )
                db.add(
                    LearningResource(
                        topic=topic_row,
                        source_sheet=res_source,
                        technology=tech,
                        topic_name=tname,
                        subtopics_text=sub_txt,
                        title=f"{tname} — Reference {r_idx}",
                        url=url,
                        display_order=r_idx,
                    )
                )
                links_imported += 1

    for old_orphan in db.scalars(
        select(LearningResource).where(
            LearningResource.topic_id.is_(None),
            LearningResource.source_sheet == SHEET_ONLINE_RES,
        )
    ).all():
        db.delete(old_orphan)
    db.flush()

    for row_idx, (tech, tname, sub_txt, urls) in enumerate(online_resources, start=1):
        matched_topic = topic_by_norm.get(_normalize_topic(tech, tname))
        if urls and matched_topic is None:
            for u_idx, u in enumerate(urls, start=1):
                db.add(
                    LearningResource(
                        topic_id=None,
                        source_sheet=SHEET_ONLINE_RES,
                        technology=tech,
                        topic_name=tname,
                        subtopics_text=sub_txt,
                        title=f"{tname} — Reference {u_idx}",
                        url=u,
                        display_order=u_idx,
                    )
                )
                links_imported += 1
        elif not urls:
            db.add(
                LearningResource(
                    topic_id=matched_topic.id if matched_topic else None,
                    source_sheet=SHEET_ONLINE_RES,
                    technology=tech,
                    topic_name=tname,
                    subtopics_text=sub_txt,
                    title=f"{tname} (No external link)",
                    url="",
                    display_order=row_idx,
                )
            )

    db.commit()
    return {
        "status": "imported",
        "message": f"Imported {weeks_created} new and {weeks_updated} updated week(s).",
        "weeks_created": weeks_created,
        "weeks_updated": weeks_updated,
        "topics_imported": topics_imported,
        "links_imported": links_imported,
        "warnings": warnings,
    }


def import_training_workbook_bytes(
    db: Session,
    *,
    xlsx_bytes: bytes,
    batch_start_date: date | None = None,
    programme_year: int = 2027,
) -> dict:
    """Parse `.xlsx` bytes uploaded or edited in the UI and sync curriculum weeks/topics/links."""
    weeks_data, online_resources, warnings = parse_curriculum_xlsx_bytes(xlsx_bytes)
    if not weeks_data:
        return {
            "status": "skipped",
            "message": "No curriculum week sheets recognized in workbook; keeping existing curriculum.",
            "weeks_created": 0,
            "weeks_updated": 0,
            "topics_imported": 0,
            "links_imported": 0,
            "warnings": warnings,
        }
    return _upsert_parsed_curriculum(
        db,
        weeks_data=weeks_data,
        online_resources=online_resources,
        warnings=warnings,
        batch_start_date=batch_start_date,
        programme_year=programme_year,
    )


def import_training_workbook(
    db: Session,
    *,
    workbook_path: str | Path | None = None,
    batch_start_date: date | None = None,
    programme_year: int = 2027,
) -> dict:
    """Idempotently import or update curriculum weeks, topics, and links from an external .xlsx file.

    Preserves week gaps cleanly and returns a non-fatal status summary if the path is missing.
    """
    raw_path = str(
        workbook_path if workbook_path is not None else settings.training_material_path or ""
    ).strip()
    if not raw_path:
        msg = "No workbook path supplied and TRAINING_MATERIAL_PATH is empty; nothing imported."
        logger.info(msg)
        return {
            "status": "missing",
            "message": msg,
            "weeks_created": 0,
            "weeks_updated": 0,
            "topics_imported": 0,
            "links_imported": 0,
            "warnings": [],
        }

    resolved = Path(raw_path)
    if not resolved.is_file():
        msg = "Training workbook file not found at supplied path; keeping existing database curriculum."
        logger.warning(msg)
        return {
            "status": "missing",
            "message": msg,
            "weeks_created": 0,
            "weeks_updated": 0,
            "topics_imported": 0,
            "links_imported": 0,
            "warnings": [],
        }

    weeks_data, online_resources, warnings = parse_curriculum_xlsx(resolved)
    return _upsert_parsed_curriculum(
        db,
        weeks_data=weeks_data,
        online_resources=online_resources,
        warnings=warnings,
        batch_start_date=batch_start_date,
        programme_year=programme_year,
    )


def seed_workbook_curriculum(
    db: Session,
    *,
    batch_start_date: date | None = None,
    programme_year: int = 2027,
    workbook_path: str | Path | None = None,
) -> int:
    """Idempotently populate learning_weeks, learning_topics, and learning_resources
    from configured external TRAINING_MATERIAL_PATH without crashing if absent.
    """
    existing_weeks = {w.week_number for w in db.scalars(select(LearningWeek)).all()}
    if existing_weeks:
        return 0

    raw_path = str(workbook_path if workbook_path is not None else settings.training_material_path or "").strip()
    if not raw_path:
        logger.info("TRAINING_MATERIAL_PATH is not configured; skipping external Excel curriculum import.")
        return 0

    resolved = Path(raw_path)
    if not resolved.is_file():
        logger.warning("Configured TRAINING_MATERIAL_PATH does not point to an accessible .xlsx file; keeping empty curriculum.")
        return 0

    try:
        weeks_data, online_resources, warnings = parse_curriculum_xlsx(resolved)
    except Exception as exc:
        logger.warning("Failed to read external training workbook: %s", exc)
        return 0

    for w_msg in warnings:
        logger.info("Curriculum import note: %s", w_msg)

    anchor = batch_start_date or first_working_day_of_february(programme_year)
    resource_lookup: dict[tuple[str, str], list[str]] = {}
    for tech, tname, _sub, urls in online_resources:
        key = _normalize_topic(tech, tname)
        bucket = resource_lookup.setdefault(key, [])
        for u in urls:
            if u not in bucket:
                bucket.append(u)

    created_weeks = 0
    topic_by_norm: dict[tuple[str, str], LearningTopic] = {}

    for wk in weeks_data:
        wk_num = wk["week_number"]
        sheet_name = wk["source_sheet"]
        cal = compute_week_working_dates(anchor, wk_num)
        enriched_topics: list[tuple[str, str, str, str, list[str]]] = []
        for tech, tname, sub_txt, comments, inline_urls in wk["topics"]:
            matched_urls = list(inline_urls)
            for u in resource_lookup.get(_normalize_topic(tech, tname), []):
                if u not in matched_urls:
                    matched_urls.append(u)
            enriched_topics.append((tech, tname, sub_txt, comments, matched_urls))

        material_md = render_weekly_material_markdown(
            week_number=wk_num,
            title=wk["title"],
            week_start_date=cal["week_start_date"],
            technologies=wk["technologies"],
            objectives=wk["learning_objectives"],
            instructions=wk["study_instructions"],
            topics=enriched_topics,
        )

        week_row = LearningWeek(
            week_number=wk_num,
            title=wk["title"],
            programme_year=programme_year,
            week_start_date=cal["week_start_date"],
            technologies=wk["technologies"],
            learning_objectives=wk["learning_objectives"],
            study_instructions=wk["study_instructions"],
            material_markdown=material_md,
            is_published=True,
        )
        db.add(week_row)
        db.flush()

        for order_idx, (tech, tname, sub_txt, comments, urls) in enumerate(enriched_topics, start=1):
            topic_row = LearningTopic(
                week_id=week_row.id,
                source_sheet=sheet_name,
                technology=tech,
                topic_name=tname,
                subtopics_text=sub_txt,
                comments=comments,
                display_order=order_idx,
            )
            db.add(topic_row)
            db.flush()
            topic_by_norm[_normalize_topic(tech, tname)] = topic_row

            for r_idx, url in enumerate(urls, start=1):
                res_source = (
                    sheet_name
                    if url
                    in dict.fromkeys(
                        next((x[4] for x in wk["topics"] if x[0] == tech and x[1] == tname), [])
                    )
                    else SHEET_ONLINE_RES
                )
                db.add(
                    LearningResource(
                        topic_id=topic_row.id,
                        source_sheet=res_source,
                        technology=tech,
                        topic_name=tname,
                        subtopics_text=sub_txt,
                        title=f"{tname} — Reference {r_idx}",
                        url=url,
                        display_order=r_idx,
                    )
                )
        created_weeks += 1

    for row_idx, (tech, tname, sub_txt, urls) in enumerate(online_resources, start=1):
        matched_topic = topic_by_norm.get(_normalize_topic(tech, tname))
        if urls:
            if matched_topic is None:
                for u_idx, u in enumerate(urls, start=1):
                    db.add(
                        LearningResource(
                            topic_id=None,
                            source_sheet=SHEET_ONLINE_RES,
                            technology=tech,
                            topic_name=tname,
                            subtopics_text=sub_txt,
                            title=f"{tname} — Reference {u_idx}",
                            url=u,
                            display_order=u_idx,
                        )
                    )
        else:
            db.add(
                LearningResource(
                    topic_id=matched_topic.id if matched_topic else None,
                    source_sheet=SHEET_ONLINE_RES,
                    technology=tech,
                    topic_name=tname,
                    subtopics_text=sub_txt,
                    title=f"{tname} (No external link)",
                    url="",
                    display_order=row_idx,
                )
            )

    db.commit()
    return created_weeks


DEFAULT_TRAINING_SPECS: list[tuple[int, str, str, str, list[tuple[str, str, str, str, list[str]]]]] = [
    (
        1,
        SHEET_PRE_INDUCTION,
        "Pre-Induction Fundamentals",
        "Soft Skill - NPTEL Course, Excel(Data Warm-Up), SQL, Python",
        [
            (
                "Soft Skill - NPTEL Course",
                "Email, Presentation, Communication, etc",
                "",
                "Soft Skill Course",
                ["https://nptel.ac.in/courses/109104107"],
            ),
            (
                "Excel(Data Warm-Up)",
                "Functions",
                "Agg functions, Numeric functions, Statistical functions, String functions, "
                "Date functions, Error handling, Vlookup, Hlookup, Xlookup, Logical functions, "
                "Index, Transpose, Subtotal",
                "",
                [],
            ),
            (
                "Excel(Data Warm-Up)",
                "Features",
                "Chart and Slicers, Pivot Tables, Data Formatting(Types), "
                "Conditional Formatting, Get Data, Data Validation",
                "",
                [],
            ),
            ("SQL", "Tables and Database", "", "", []),
            (
                "SQL",
                "Data types in SQL",
                "",
                "Focus more on SQL Server since it will be used during internship",
                ["https://www.tpointtech.com/sql-data-types"],
            ),
            ("SQL", "SQL Operators", "", "", ["https://www.tpointtech.com/sql-operators"]),
            (
                "SQL",
                "Types of SQL Commands",
                "DQL, DDL, DML, TCL, DCL",
                "",
                ["https://www.youtube.com/watch?v=6eiGB5f_4EQ&list=PLrL_PSQ6q063x8ssXJKYNNQ68k8jxbqF0&index=2"],
            ),
            (
                "SQL",
                "SQL DDL Commands",
                "Create, Drop, Alter, Truncate, Rename",
                "Focus on DDL comments only for Database and Table.",
                ["https://www.tpointtech.com/ddl-commands-in-sql"],
            ),
            (
                "SQL",
                "SQL DML Commands",
                "Insert, Update, Delete",
                "",
                ["https://www.tpointtech.com/dml-commands-in-sql"],
            ),
            (
                "Python",
                "Case Study",
                "1. Extract data from the 3 tables present in the given PDF.\n"
                "2. Save the extracted tables locally as CSV files.\n"
                "3. Create corresponding tables in Microsoft SQL Server and insert the data.\n"
                "4. Use appropriate column names and data types in SQL Server.\n"
                "5. Convert comma-separated lists in examples 1 and 3 into tables.\n"
                "6. Repeat steps 2 to 4 for the table extracted from examples 1 and 3.",
                "",
                ["https://drive.google.com/file/d/13D5UJIdRwIoL68PL3uyA9aq61mys7lNs/view?usp=sharing"],
            ),
        ],
    ),
    (
        2,
        SHEET_SQL_PYTHON,
        "SQL: Querying, Aggregations & Joins",
        "SQL",
        [
            ("SQL", "Null handling", "", "", ["https://www.youtube.com/watch?v=vWkfGv7dJzE"]),
            ("SQL", "String Functions", "", "", ["https://www.tpointtech.com/sql-string-functions"]),
            (
                "SQL",
                "Set Operators",
                "Union, Union All, Except, Minus, Intersect",
                "",
                [
                    "https://learnsql.com/blog/introducing-sql-set-operators-union-union-minus-intersect/",
                    "https://docs.exasol.com/db/latest/sql/table_operators.htm#:~:text=Purpose,without%20duplicates%20from%20two%20subqueries.",
                    "https://www.tpointtech.com/set-operators-in-sql",
                ],
            ),
            (
                "SQL",
                "Where Clause",
                "",
                "",
                [
                    "https://www.tpointtech.com/sql-where",
                    "https://www.youtube.com/watch?v=FIsTyMX3SnU",
                ],
            ),
            ("SQL", "Aliases", "", "", ["https://www.w3schools.com/sql/sql_alias.asp"]),
            (
                "SQL",
                "Aggregate Functions",
                "Count, Sum, Avg, Max, Min",
                "",
                ["https://www.tpointtech.com/dbms-sql-aggregate-function"],
            ),
            (
                "SQL",
                "Order by, Group by",
                "",
                "",
                ["https://www.tpointtech.com/group-by-vs-order-by"],
            ),
            (
                "SQL",
                "Having vs Where",
                "",
                "",
                [
                    "https://www.tpointtech.com/having-clause-in-sql",
                    "https://www.tpointtech.com/where-vs-having",
                ],
            ),
            (
                "SQL",
                "Keys",
                "Primary, Candidate, Super, Foreign, Alternate, Composite, Artificial, and Surrogate",
                "",
                ["https://www.tpointtech.com/dbms-keys"],
            ),
            (
                "SQL",
                "Constraints",
                "Not null, Unique, Primary Key, Foreign Key, Check, Default",
                "",
                ["https://www.tpointtech.com/constraints-in-sql"],
            ),
            ("SQL", "Cross Join", "", "", ["https://www.tpointtech.com/sql-cross-join"]),
            (
                "SQL",
                "Joins",
                "Left, Right, Inner, and Self",
                "",
                ["https://www.geeksforgeeks.org/sql-join-set-1-inner-left-right-and-full-joins/"],
            ),
        ],
    ),
    (
        3,
        SHEET_SQL_PYTHON,
        "SQL: Window Functions, Views & Merge",
        "SQL",
        [
            (
                "SQL",
                "Window Functions",
                "Aggregate window function, Rank window function, Value window function",
                "",
                [
                    "https://www.tpointtech.com/sql-server-window-functions",
                    "https://www.geeksforgeeks.org/sql/window-functions-in-sql/",
                    "https://www.stratascratch.com/blog/the-ultimate-guide-to-sql-window-functions",
                ],
            ),
            (
                "SQL",
                "Case Statement",
                "",
                "",
                [
                    "https://www.tpointtech.com/sql-server-case",
                    "https://www.geeksforgeeks.org/sql/sql-case-statement/",
                    "https://www.tutorialspoint.com/sql/sql-case.htm",
                ],
            ),
            (
                "SQL",
                "Synonyms",
                "",
                "",
                [
                    "https://www.tpointtech.com/synonyms-in-sql",
                    "https://www.geeksforgeeks.org/sql-server/synonyms-in-sql-server/",
                    "https://codingsight.com/synonyms-in-sql-server-an-overview/",
                ],
            ),
            (
                "SQL",
                "Views",
                "",
                "",
                [
                    "https://www.tpointtech.com/sql-view",
                    "https://www.tutorialtpoint.net/2023/04/sql-views-and-types-of-views.html",
                    "https://www.tutorialspoint.com/sql/sql-using-views.htm",
                ],
            ),
            (
                "SQL",
                "Materilized Views",
                "",
                "",
                [
                    "https://www.tpointtech.com/materialized-view-vs-view",
                    "https://www.tutorialspoint.com/difference-between-views-and-materialized-views-in-sql",
                    "https://www.geeksforgeeks.org/difference-between-view-and-materialized-view/",
                ],
            ),
            (
                "SQL",
                "Temp Table",
                "",
                "",
                [
                    "https://www.tpointtech.com/sql-temporary-tables",
                    "https://www.scaler.com/topics/temporary-table-in-sql/",
                    "https://learn.microsoft.com/en-us/sql/t-sql/statements/create-table-transact-sql?view=sql-server-ver16#local-temporary-tables",
                ],
            ),
            (
                "SQL",
                "Upsert/Merge",
                "",
                "",
                [
                    "https://www.tpointtech.com/merge-statement-in-sql",
                    "https://www.geeksforgeeks.org/sql/merge-statement-sql-explained/",
                    "https://learn.microsoft.com/en-us/sql/t-sql/statements/merge-transact-sql?view=sql-server-ver16",
                ],
            ),
        ],
    ),
    (
        4,
        SHEET_SQL_PYTHON,
        "SQL: CTEs, Sub Queries, TCL & DCL",
        "SQL",
        [
            ("SQL", "CTE", "", "", ["https://www.tpointtech.com/common-table-expression-in-sql-server"]),
            ("SQL", "Sub Queries", "", "", ["https://www.tpointtech.com/sql-subquery"]),
            (
                "SQL",
                "Types of Sub Queries",
                "Single row, Multiple row, Multiple column, Correlated, Nested",
                "",
                ["https://www.scaler.com/topics/sql/types-of-subqueries-in-sql/"],
            ),
            (
                "SQL",
                "CTE vs Sub queries vs Temp table",
                "",
                "",
                ["https://favtutor.com/blogs/cte-vs-subquery-sql"],
            ),
            (
                "SQL",
                "SQL TCL and DCL Commands",
                "",
                "",
                ["https://www.tpointtech.com/dbms-sql-command"],
            ),
        ],
    ),
    (
        6,
        SHEET_SQL_PYTHON,
        "Python: Foundations, Control Flow & Collections",
        "Python",
        [
            (
                "Python",
                "Basic Data Types",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-data-types",
                    "https://www.digitalocean.com/community/tutorials/python-data-types",
                ],
            ),
            (
                "Python",
                "Variables",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-variables",
                    "https://www.geeksforgeeks.org/python-variables/",
                ],
            ),
            (
                "Python",
                "Literals",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-literals",
                    "https://www.geeksforgeeks.org/literals-in-python/",
                    "https://www.scaler.com/topics/python/literals-in-python/",
                ],
            ),
            (
                "Python",
                "Comments",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-comments",
                    "https://www.w3schools.com/python/python_comments.asp",
                ],
            ),
            (
                "Python",
                "Operators",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-operators",
                    "https://www.geeksforgeeks.org/python-operators/",
                ],
            ),
            (
                "Python",
                "String",
                "String Formatting, String Operations, String Functions",
                "",
                [
                    "https://www.tpointtech.com/python-strings",
                    "https://www.w3schools.com/python/python_strings.asp",
                    "https://developers.google.com/edu/python/strings",
                ],
            ),
            (
                "Python",
                "Regex",
                "",
                "",
                [
                    "https://www.w3schools.com/python/python_regex.asp",
                    "https://www.geeksforgeeks.org/regular-expression-python-examples/",
                    "https://docs.python.org/3/howto/regex.html",
                ],
            ),
            (
                "Python",
                "Control Structures",
                "Decision control statements and Loops",
                "",
                [
                    "https://www.tpointtech.com/control-structures-in-python",
                    "https://www.educative.io/answers/what-are-control-flow-statements-in-python",
                    "https://www.tpointtech.com/python-break",
                    "https://www.tpointtech.com/python-continue",
                    "https://www.tpointtech.com/python-pass",
                    "https://www.geeksforgeeks.org/break-continue-and-pass-in-python/",
                    "https://www.digitalocean.com/community/tutorials/how-to-use-break-continue-and-pass-statements-when-working-with-loops-in-python-3",
                ],
            ),
            (
                "Python",
                "Control Structures",
                "Break, Continue, and Pass",
                "",
                [
                    "https://www.tpointtech.com/control-structures-in-python",
                    "https://www.educative.io/answers/what-are-control-flow-statements-in-python",
                    "https://www.tpointtech.com/python-break",
                    "https://www.tpointtech.com/python-continue",
                    "https://www.tpointtech.com/python-pass",
                    "https://www.geeksforgeeks.org/break-continue-and-pass-in-python/",
                    "https://www.digitalocean.com/community/tutorials/how-to-use-break-continue-and-pass-statements-when-working-with-loops-in-python-3",
                ],
            ),
            (
                "Python",
                "Lists",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-lists",
                    "https://www.digitalocean.com/community/tutorials/understanding-lists-in-python-3",
                ],
            ),
            (
                "Python",
                "Tuples",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-tuples",
                    "https://www.tpointtech.com/python-list-vs-tuple",
                    "https://www.geeksforgeeks.org/python-tuples/",
                    "https://realpython.com/python-tuple/",
                ],
            ),
            (
                "Python",
                "Sets",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-set",
                    "https://www.geeksforgeeks.org/python-sets/",
                ],
            ),
            (
                "Python",
                "Dictionary",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-dictionary",
                    "https://www.geeksforgeeks.org/python-dictionary/",
                    "https://realpython.com/python-dicts/",
                ],
            ),
        ],
    ),
    (
        7,
        SHEET_SQL_PYTHON,
        "Python: Comprehensions, Functions & Numpy",
        "Python",
        [
            (
                "Python",
                "List Comprehension",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-list-comprehension",
                    "https://www.digitalocean.com/community/tutorials/understanding-list-comprehensions-in-python-3",
                    "https://www.datacamp.com/tutorial/python-list-comprehension",
                ],
            ),
            (
                "Python",
                "Exceptions",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-exception-handling",
                    "https://www.geeksforgeeks.org/python-exception-handling/",
                ],
            ),
            (
                "Python",
                "Built-In Functions",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-built-in-functions",
                    "https://www.wscubetech.com/resources/python/built-in-function",
                ],
            ),
            (
                "Python",
                "User Defined Functions",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-functions",
                    "https://www.geeksforgeeks.org/python-user-defined-functions/",
                ],
            ),
            (
                "Python",
                "Lambda Functions",
                "",
                "",
                [
                    "https://www.tpointtech.com/python-lambda-functions",
                    "https://www.w3schools.com/python/python_lambda.asp",
                    "https://www.geeksforgeeks.org/python-lambda/",
                ],
            ),
            (
                "Python",
                "File Operations",
                "",
                "",
                [
                    "https://www.geeksforgeeks.org/file-handling-python/",
                    "https://www.digitalocean.com/community/tutorials/python-read-file-open-write-delete-copy",
                ],
            ),
            (
                "Python",
                "Numpy",
                "Creation, Indexing, Slicing, Data Types, Shape, Reshape, Iteration, Join, Split, Search, Sort, and Filter",
                "",
                [
                    "https://www.w3schools.com/python/numpy/numpy_intro.asp",
                    "https://realpython.com/numpy-tutorial/",
                ],
            ),
        ],
    ),
    (
        8,
        SHEET_SQL_PYTHON,
        "Python: Pandas, Matplotlib, Seaborn & Plotly",
        "Python",
        [
            (
                "Python",
                "Pandas",
                "Creation, Indexing, Slicing, Functions, and Operations",
                "",
                [
                    "https://www.geeksforgeeks.org/pandas-tutorial/?ref=lbp",
                    "https://www.tpointtech.com/python-pandas",
                    "https://www.tpointtech.com/pandas-vs-numpy",
                    "https://pandas.pydata.org/docs/user_guide/10min.html",
                    "https://www.geeksforgeeks.org/pandas-tutorial/",
                ],
            ),
            (
                "Python",
                "Matplotlib",
                "All the available charts",
                "",
                [
                    "https://www.tpointtech.com/matplotlib",
                    "https://www.geeksforgeeks.org/matplotlib-tutorial/",
                    "https://www.w3schools.com/python/matplotlib_intro.asp",
                ],
            ),
            (
                "Python",
                "Seaborn",
                "All the available charts",
                "",
                ["https://www.geeksforgeeks.org/python-seaborn-tutorial/"],
            ),
            (
                "Python",
                "Plotly",
                "All the available charts",
                "",
                ["https://www.geeksforgeeks.org/python-plotly-tutorial/"],
            ),
        ],
    ),
    (
        10,
        SHEET_DATA_FUND,
        "Data Fundamentals: Modeling, Warehousing & Governance",
        "Data Fundamentals",
        [
            ("Data Fundamentals", "Overview of data analysis", "Descriptive, Diagnostic, Predictive, Prescriptive, and Cognitive", "", []),
            ("Data Fundamentals", "ACID Transactions", "", "", []),
            ("Data Fundamentals", "OLAP and OLTP", "", "", []),
            ("Data Fundamentals", "OLAP Operations and Types of OLAP", "", "", []),
            ("Data Fundamentals", "Incremental Refresh and Full Load", "", "", []),
            ("Data Fundamentals", "Facts & Dimension", "", "", []),
            ("Data Fundamentals", "Types of Facts", "", "", []),
            ("Data Fundamentals", "Types of Dimensions", "", "", []),
            ("Data Fundamentals", "Star & Snowflake Schema", "", "", []),
            ("Data Fundamentals", "Fact Constellation Schema", "", "", []),
            ("Data Fundamentals", "What is a Datawarehouse?", "", "", []),
            ("Data Fundamentals", "Difference b/w Data Base and Datawarehouse", "", "", []),
            ("Data Fundamentals", "What is Data Mart", "", "", []),
            ("Data Fundamentals", "What is Data Lake", "", "", []),
            ("Data Fundamentals", "ETL Pipeline", "", "", []),
            ("Data Fundamentals", "ETL vs ELT", "", "", []),
            ("Data Fundamentals", "What is Data Modeling", "", "", []),
            ("Data Fundamentals", "Medallion Architecture", "", "", []),
            ("Data Fundamentals", "Change Data Capture(CDC)", "", "", []),
            ("Data Fundamentals", "Slowly Changing Dimension (SCD)", "What is SCD, Types of SCD", "", []),
            ("Data Fundamentals", "Normalization & De-Normalization", "", "", []),
            ("Data Fundamentals", "NoSQL Databases", "", "", []),
            ("Data Fundamentals", "Data Quality and Governance", "", "", []),
            ("Data Fundamentals", "Query Execution Plan", "", "", []),
        ],
    ),
]


def seed_synthetic_demo_curriculum(
    db: Session,
    *,
    batch_start_date: date | None = None,
    programme_year: int = 2027,
) -> int:
    """Populate default training curriculum across Pre-Induction, SQL & Python, and Data Fundamentals."""
    existing_weeks = {w.week_number for w in db.scalars(select(LearningWeek)).all()}
    if existing_weeks:
        return 0
    weeks_data = [
        {
            "week_number": wk_num,
            "source_sheet": sheet_name,
            "title": title,
            "technologies": techs,
            "learning_objectives": f"Complete all {'pre-induction' if wk_num == 1 else f'Week {wk_num}'} topics.",
            "study_instructions": "Review topics and complete linked study exercises.",
            "topics": topics,
        }
        for wk_num, sheet_name, title, techs, topics in DEFAULT_TRAINING_SPECS
    ]
    res = _upsert_parsed_curriculum(
        db,
        weeks_data=weeks_data,
        online_resources=[],
        warnings=[],
        batch_start_date=batch_start_date,
        programme_year=programme_year,
    )
    return int(res.get("weeks_created", 0))


def sync_default_curriculum_now(
    db: Session,
    *,
    batch_start_date: date | None = None,
    programme_year: int = 2027,
) -> dict:
    """Upsert default training curriculum cleanly while preserving existing week schedules."""
    weeks_data = [
        {
            "week_number": wk_num,
            "source_sheet": sheet_name,
            "title": title,
            "technologies": techs,
            "learning_objectives": f"Complete all {'pre-induction' if wk_num == 1 else f'Week {wk_num}'} topics.",
            "study_instructions": "Review topics and complete linked study exercises.",
            "topics": topics,
        }
        for wk_num, sheet_name, title, techs, topics in DEFAULT_TRAINING_SPECS
    ]
    return _upsert_parsed_curriculum(
        db,
        weeks_data=weeks_data,
        online_resources=[],
        warnings=[],
        batch_start_date=batch_start_date,
        programme_year=programme_year,
    )
