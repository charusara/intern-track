"""Curriculum workbook extractor reading exclusively from external TRAINING_MATERIAL_PATH.

Supports the 4 worksheets (Pre-Induction, SQL & Python, Data Fundamentals, Online Resources),
preserves explicit gaps in week numbering (Weeks 5 and 9), joins resource links to topics by
normalized topic name, and degrades cleanly without crashing when no workbook path is configured.
"""

from datetime import date
import logging
from pathlib import Path
import re

from openpyxl import load_workbook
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


def parse_curriculum_xlsx(
    file_path: Path,
) -> tuple[list[dict], list[tuple[str, str, str, list[str]]], list[str]]:
    """Parse an external .xlsx curriculum workbook including embedded Excel hyperlinks."""
    wb = load_workbook(filename=str(file_path), data_only=True, read_only=False)
    try:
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
                    "learning_objectives": f"Complete all {wk_num == 1 and 'pre-induction' or f'Week {wk_num}'} topics.",
                    "study_instructions": "Review topics and complete linked study exercises.",
                    "topics": [(t[1], t[2], t[3], t[4], t[5]) for t in items],
                }
            )
        return weeks_out, online_resources, warnings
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

    # Idempotently refresh unattached Online Resource rows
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


def seed_synthetic_demo_curriculum(
    db: Session,
    *,
    batch_start_date: date | None = None,
    programme_year: int = 2027,
) -> int:
    """Create tiny synthetic demo weeks in development when no external workbook is set."""
    existing_weeks = {w.week_number for w in db.scalars(select(LearningWeek)).all()}
    if existing_weeks:
        return 0
    anchor = batch_start_date or first_working_day_of_february(programme_year)
    demo_specs = [
        (1, SHEET_PRE_INDUCTION, "Pre-Induction & Orientation", "Excel, SQL, Python", [("Excel", "Lookup Formulas", "XLOOKUP, INDEX/MATCH", ["https://example.org/excel"])]),
        (2, SHEET_SQL_PYTHON, "SQL Filtering & Joins", "SQL", [("SQL", "Joins & Aggregations", "INNER JOIN, LEFT JOIN, GROUP BY", ["https://example.org/sql-joins"])]),
        (3, SHEET_SQL_PYTHON, "Window Functions & Views", "SQL", [("SQL", "Window Functions", "ROW_NUMBER, RANK", ["https://example.org/sql-windows"])]),
        (4, SHEET_SQL_PYTHON, "CTEs & Subqueries", "SQL", [("SQL", "CTE Patterns", "Common table expressions", ["https://example.org/sql-ctes"])]),
        (6, SHEET_SQL_PYTHON, "Python Collections & Control Flow", "Python", [("Python", "Lists & Dictionaries", "Comprehensions and iteration", ["https://example.org/python-dict"])]),
        (7, SHEET_SQL_PYTHON, "Pandas & Data Wrangling", "Python", [("Python", "Pandas DataFrames", "Filtering and grouping", ["https://example.org/pandas-df"])]),
        (8, SHEET_SQL_PYTHON, "File Handling & Plotting", "Python", [("Python", "File Handling", "CSV and JSON IO", ["https://example.org/python-files"])]),
        (10, SHEET_DATA_FUND, "Data Modeling & Normalization", "Data Fundamentals", [("Data Fundamentals", "Dimensional Modeling", "Star schema basics", ["https://example.org/data-modeling"])]),
    ]
    for wk_num, sheet_name, title, techs, topics in demo_specs:
        cal = compute_week_working_dates(anchor, wk_num)
        w = LearningWeek(
            week_number=wk_num,
            title=title,
            programme_year=programme_year,
            week_start_date=cal["week_start_date"],
            technologies=techs,
            learning_objectives=f"Complete {title}.",
            study_instructions="Practice exercises cleanly.",
            material_markdown=f"# Week {wk_num}: {title}",
            is_published=True,
        )
        db.add(w)
        db.flush()
        for idx, (tech, tname, sub_txt, urls) in enumerate(topics, start=1):
            tp = LearningTopic(
                week_id=w.id,
                source_sheet=sheet_name,
                technology=tech,
                topic_name=tname,
                subtopics_text=sub_txt,
                comments="",
                display_order=idx,
            )
            db.add(tp)
            db.flush()
            for u_idx, url in enumerate(urls, start=1):
                db.add(
                    LearningResource(
                        topic_id=tp.id,
                        source_sheet=SHEET_ONLINE_RES,
                        technology=tech,
                        topic_name=tname,
                        subtopics_text=sub_txt,
                        title=f"{tname} — Reference {u_idx}",
                        url=url,
                        display_order=u_idx,
                    )
                )
    db.commit()
    return len(demo_specs)
