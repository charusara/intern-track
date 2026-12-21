"""OOXML (.xlsx) workbook builders for curriculum and cumulative weekly email attachments."""

from io import BytesIO
from math import ceil
from xml.sax.saxutils import escape
import zipfile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.domain.email_merge import (
    detect_email_columns,
    extract_available_placeholders,
    extract_contacts_from_sheet,
)


def _col_letter(idx: int) -> str:
    """Convert 1-based column index to Excel column letters (e.g. 1 -> A, 27 -> AA)."""
    out = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        out = chr(65 + rem) + out
    return out


def _sheet_xml(rows: list[list[str]]) -> str:
    row_xml: list[str] = []
    for r_idx, row in enumerate(rows, start=1):
        cells: list[str] = []
        style_attr = ' s="1"' if r_idx == 1 else ""
        for c_idx, raw_val in enumerate(row, start=1):
            ref = f"{_col_letter(c_idx)}{r_idx}"
            val = escape("" if raw_val is None else str(raw_val))
            cells.append(f'<c r="{ref}" t="inlineStr"{style_attr}><is><t xml:space="preserve">{val}</t></is></c>')
        row_xml.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetData>{"".join(row_xml)}</sheetData>'
        "</worksheet>"
    )


def build_xlsx_bytes(sheets: list[tuple[str, list[list[str]]]]) -> bytes:
    """Build a valid multi-worksheet .xlsx archive in memory using stdlib zipfile."""
    buf = BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        override_lines = "\n".join(
            f'  <Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(sheets) + 1)
        )
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
            '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
            '  <Default Extension="xml" ContentType="application/xml"/>\n'
            '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>\n'
            '  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>\n'
            f"{override_lines}\n"
            "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
            '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>\n'
            "</Relationships>",
        )

        sheet_tags = "\n".join(
            f'    <sheet name="{escape(title[:31])}" sheetId="{i}" r:id="rId{i}"/>'
            for i, (title, _rows) in enumerate(sheets, start=1)
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">\n'
            "  <sheets>\n"
            f"{sheet_tags}\n"
            "  </sheets>\n"
            "</workbook>",
        )

        rel_tags = "\n".join(
            f'  <Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>'
            for i in range(1, len(sheets) + 1)
        )
        styles_rel_id = len(sheets) + 1
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
            f"{rel_tags}\n"
            f'  <Relationship Id="rId{styles_rel_id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>\n'
            "</Relationships>",
        )

        zf.writestr(
            "xl/styles.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\n'
            '  <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>\n'
            '  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>\n'
            '  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\n'
            '  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>\n'
            '  <cellXfs count="2">\n'
            '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>\n'
            '    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>\n'
            "  </cellXfs>\n"
            "</styleSheet>",
        )

        for i, (_title, rows) in enumerate(sheets, start=1):
            zf.writestr(f"xl/worksheets/sheet{i}.xml", _sheet_xml(rows))

    return buf.getvalue()


CUMULATIVE_SHEET_ORDER: tuple[str, ...] = (
    "Pre-Induction",
    "SQL",
    "Python",
    "Data Fundamentals",
    "Excel",
    "Power BI",
    "Soft Skills",
    "Additional Topics",
)


def classify_learning_sheet(
    *,
    week_number: int,
    technology: str,
    source_sheet: str = "",
) -> str:
    """Route a week topic into its cumulative worksheet tab (`Pre-Induction`, `SQL`, `Python`, `Data Fundamentals`, ...)."""
    tech = (technology or "").strip().lower()
    src = (source_sheet or "").strip().lower()

    if week_number == 1:
        return "Pre-Induction"
    if "sql" in tech:
        return "SQL"
    if "python" in tech:
        return "Python"
    if "fundamental" in tech or "fundamentatls" in tech or "warehouse" in tech or "fundamental" in src:
        return "Data Fundamentals"
    if "excel" in tech:
        return "Excel"
    if "power bi" in tech or "powerbi" in tech:
        return "Power BI"
    if "soft" in tech:
        return "Soft Skills"
    if src.startswith("pre-induction") or src == "pre_induction":
        return "Pre-Induction"
    return "Additional Topics"


def group_sections_by_sheet(week_sections: list[dict]) -> list[dict]:
    """Group cumulative week sections into ordered sheets (`Pre-Induction`, `SQL`, `Python`, `Data Fundamentals`, ...)."""
    buckets: dict[str, list[dict]] = {}
    for sec in week_sections:
        wk_num = int(sec["week_number"])
        per_sheet_topics: dict[str, list[dict]] = {}
        for tp in sec.get("topics") or []:
            sname = classify_learning_sheet(
                week_number=wk_num,
                technology=str(tp.get("technology") or ""),
                source_sheet=str(tp.get("source_sheet") or ""),
            )
            per_sheet_topics.setdefault(sname, []).append(tp)

        for sname, tp_list in per_sheet_topics.items():
            buckets.setdefault(sname, []).append(
                {
                    "week_number": wk_num,
                    "title": sec.get("title") or f"Week {wk_num}",
                    "date_range": sec.get("date_range") or "",
                    "topics": tp_list,
                }
            )

    grouped: list[dict] = []
    for sname in CUMULATIVE_SHEET_ORDER:
        secs = buckets.get(sname)
        if not secs:
            continue
        grouped.append(
            {
                "sheet_name": sname,
                "row_count": sum(len(s["topics"]) for s in secs),
                "week_sections": secs,
            }
        )
    return grouped


def _populate_cumulative_sheet(
    ws,
    *,
    sheet_week_sections: list[dict],
    styles: dict,
) -> None:
    """Populate a single worksheet with headers, frozen top row, week banners, and hyperlink rows."""
    ws.views.sheetView[0].showGridLines = True
    max_links = max(
        (len(t.get("links") or []) for s in sheet_week_sections for t in s.get("topics") or []),
        default=1,
    )
    max_links = max(1, max_links)

    link_headers = [f"Resource Link {idx}" for idx in range(1, max_links + 1)]
    headers = ["Week", "Technology", "Topic", "Sub-Topics", *link_headers, "Notes"]
    total_cols = len(headers)

    ws.append(headers)
    ws.row_dimensions[1].height = 24
    for c_idx in range(1, total_cols + 1):
        c = ws.cell(row=1, column=c_idx)
        c.fill = styles["header_fill"]
        c.font = styles["header_font"]
        c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
        c.border = styles["cell_border"]

    ws.freeze_panes = "A2"

    row_cursor = 2
    for sec in sheet_week_sections:
        topics = sec.get("topics") or []
        if not topics:
            continue
        wk_num = sec["week_number"]
        wk_title = sec.get("title") or f"Week {wk_num}"
        date_range = (sec.get("date_range") or "").strip()
        heading_text = (
            f"Week {wk_num}: {wk_title}, {date_range}"
            if date_range
            else f"Week {wk_num}: {wk_title}"
        )
        ws.merge_cells(
            start_row=row_cursor,
            start_column=1,
            end_row=row_cursor,
            end_column=total_cols,
        )
        for c_idx in range(1, total_cols + 1):
            c = ws.cell(row=row_cursor, column=c_idx)
            c.fill = styles["section_fill"]
            c.font = styles["section_font"]
            c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            c.border = styles["cell_border"]
        ws.cell(row=row_cursor, column=1, value=heading_text)
        ws.row_dimensions[row_cursor].height = 22
        row_cursor += 1

        for tp in topics:
            links = list(tp.get("links") or [])
            tech = tp.get("technology") or "General"
            tname = tp.get("topic_name") or ""
            subtopics = tp.get("subtopics_text") or ""
            comments = tp.get("comments") or ""
            row_values: list[str] = [
                f"Week {wk_num}",
                tech,
                tname,
                subtopics,
                *[links[idx] if idx < len(links) else "" for idx in range(max_links)],
                comments,
            ]
            max_wrapped_lines = 1
            for c_idx, val in enumerate(row_values, start=1):
                cell = ws.cell(row=row_cursor, column=c_idx, value=val)
                cell.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
                cell.border = styles["cell_border"]
                is_link_col = 5 <= c_idx < 5 + max_links
                if is_link_col and val and val.startswith(("http://", "https://")):
                    cell.hyperlink = val
                    cell.font = styles["link_font"]
                else:
                    cell.font = styles["body_font"]
                col_width = (
                    11
                    if c_idx == 1
                    else (
                        18
                        if c_idx == 2
                        else (28 if c_idx == 3 else (40 if c_idx == 4 else (38 if is_link_col else 26)))
                    )
                )
                if val:
                    est_lines = sum(
                        max(1, ceil(len(ln) / max(10, col_width - 4)))
                        for ln in str(val).splitlines()
                    )
                    max_wrapped_lines = max(max_wrapped_lines, est_lines)

            ws.row_dimensions[row_cursor].height = max(20, min(140, max_wrapped_lines * 14 + 6))
            row_cursor += 1

    ws.column_dimensions["A"].width = 11
    ws.column_dimensions["B"].width = 18
    ws.column_dimensions["C"].width = 28
    ws.column_dimensions["D"].width = 40
    for idx in range(max_links):
        ws.column_dimensions[get_column_letter(5 + idx)].width = 38
    ws.column_dimensions[get_column_letter(total_cols)].width = 26


def build_cumulative_learning_xlsx_bytes(*, week_sections: list[dict]) -> bytes:
    """Build a multi-sheet styled cumulative Learning_Material.xlsx (`Pre-Induction`, `SQL`, `Python`, ...)."""
    sheet_groups = group_sections_by_sheet(week_sections)

    wb = Workbook()
    try:
        thin_side = Side(style="thin", color="D5E3E6")
        styles = {
            "header_fill": PatternFill(start_color="0B1F3F", end_color="0B1F3F", fill_type="solid"),
            "header_font": Font(name="Calibri", size=10, bold=True, color="FFFFFF"),
            "section_fill": PatternFill(start_color="E8EEF7", end_color="E8EEF7", fill_type="solid"),
            "section_font": Font(name="Calibri", size=10, bold=True, color="0B1F3F"),
            "body_font": Font(name="Calibri", size=10, color="0F1E36"),
            "link_font": Font(name="Calibri", size=10, color="2B5797", underline="single"),
            "cell_border": Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side),
        }

        if not sheet_groups:
            ws = wb.active
            ws.title = "Pre-Induction"
            _populate_cumulative_sheet(ws, sheet_week_sections=[], styles=styles)
        else:
            for idx, grp in enumerate(sheet_groups):
                ws = wb.active if idx == 0 else wb.create_sheet()
                ws.title = grp["sheet_name"][:31]
                _populate_cumulative_sheet(
                    ws,
                    sheet_week_sections=grp["week_sections"],
                    styles=styles,
                )

        buf = BytesIO()
        wb.save(buf)
        return buf.getvalue()
    finally:
        wb.close()


def _unique_column_headers(raw_headers: list[str]) -> list[str]:
    seen: dict[str, int] = {}
    resolved: list[str] = []
    for idx, raw in enumerate(raw_headers, start=1):
        base = raw.strip() or f"Column {idx}"
        count = seen.get(base.lower(), 0) + 1
        seen[base.lower()] = count
        resolved.append(base if count == 1 else f"{base} ({count})")
    return resolved


def parse_workbook_to_grid(xlsx_bytes: bytes) -> list[dict]:
    """Parse `.xlsx` bytes into editable `{name, columns, rows, ...}` structures per worksheet."""
    wb = load_workbook(filename=BytesIO(xlsx_bytes), data_only=True, read_only=False)
    try:
        sheets_out: list[dict] = []
        for ws in wb.worksheets:
            all_rows = list(ws.iter_rows(values_only=False))
            header_idx = None
            for idx, r in enumerate(all_rows):
                if any(c.value is not None and str(c.value).strip() for c in r):
                    header_idx = idx
                    break
            if header_idx is None:
                columns = ["Column 1", "Column 2"]
                rows: list[dict[str, str]] = []
            else:
                header_cells = all_rows[header_idx]
                max_col = max(
                    len(header_cells),
                    max((len(r) for r in all_rows[header_idx + 1 :]), default=0),
                )
                raw_headers = [
                    str(header_cells[c_i].value or "").strip() if c_i < len(header_cells) else ""
                    for c_i in range(max_col)
                ]
                while len(raw_headers) > 1 and not raw_headers[-1]:
                    # Drop trailing completely empty columns unless data exists beneath them
                    last_idx = len(raw_headers) - 1
                    has_data_below = any(
                        last_idx < len(r)
                        and (
                            r[last_idx].value is not None
                            or (getattr(r[last_idx], "hyperlink", None) and r[last_idx].hyperlink.target)
                        )
                        for r in all_rows[header_idx + 1 :]
                    )
                    if has_data_below:
                        break
                    raw_headers.pop()

                columns = _unique_column_headers(raw_headers)
                rows = []
                for r in all_rows[header_idx + 1 :]:
                    row_dict: dict[str, str] = {}
                    has_any = False
                    for c_i, col_name in enumerate(columns):
                        val_str = ""
                        if c_i < len(r):
                            cell_obj = r[c_i]
                            link_target = (
                                cell_obj.hyperlink.target.strip()
                                if getattr(cell_obj, "hyperlink", None) and cell_obj.hyperlink.target
                                else ""
                            )
                            cell_val = str(cell_obj.value).strip() if cell_obj.value is not None else ""
                            if link_target and (
                                not cell_val or cell_val.lower() in {"click here", "link", "reference"}
                            ):
                                val_str = link_target
                            else:
                                val_str = cell_val or link_target
                        if val_str:
                            has_any = True
                        row_dict[col_name] = val_str
                    if has_any:
                        rows.append(row_dict)

            email_columns = detect_email_columns(columns, rows)
            contacts = extract_contacts_from_sheet(columns, rows)
            placeholders = extract_available_placeholders(columns)
            sheets_out.append(
                {
                    "name": ws.title,
                    "columns": columns,
                    "rows": rows,
                    "email_columns": email_columns,
                    "detected_contacts": [
                        {"name": c["name"], "email": c["email"], "row_index": c["row_index"]}
                        for c in contacts
                    ],
                    "placeholders": placeholders,
                }
            )
        return sheets_out
    finally:
        wb.close()


def build_grid_xlsx_bytes(*, sheets: list[dict]) -> bytes:
    """Serialize edited worksheet grids `{name, columns, rows}` into a styled `.xlsx` binary."""
    wb = Workbook()
    try:
        # Remove the default sheet only after creating edited sheets cleanly
        default_ws = wb.active
        header_fill = PatternFill(start_color="0B1F3F", end_color="0B1F3F", fill_type="solid")
        header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        body_font = Font(name="Calibri", size=10, color="0F1E36")
        link_font = Font(name="Calibri", size=10, color="2B5797", underline="single")
        thin_side = Side(style="thin", color="D5E3E6")
        cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

        used_titles: set[str] = set()
        for idx, sheet_spec in enumerate(sheets):
            raw_title = str(sheet_spec.get("name") or f"Sheet {idx + 1}").strip()[:31] or f"Sheet {idx + 1}"
            safe_title = raw_title
            suffix = 2
            while safe_title.lower() in used_titles:
                tag = f" ({suffix})"
                safe_title = f"{raw_title[: 31 - len(tag)]}{tag}"
                suffix += 1
            used_titles.add(safe_title.lower())

            ws = default_ws if idx == 0 else wb.create_sheet(title=safe_title)
            if idx == 0:
                ws.title = safe_title
            ws.views.sheetView[0].showGridLines = True

            columns = [str(c).strip() or f"Column {c_i + 1}" for c_i, c in enumerate(sheet_spec.get("columns") or [])]
            if not columns:
                columns = ["Column 1"]

            ws.append(columns)
            ws.row_dimensions[1].height = 24
            for c_idx in range(1, len(columns) + 1):
                hcell = ws.cell(row=1, column=c_idx)
                hcell.fill = header_fill
                hcell.font = header_font
                hcell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
                hcell.border = cell_border
            ws.freeze_panes = "A2"

            rows = sheet_spec.get("rows") or []
            col_max_lens = [max(14, min(42, len(col) + 4)) for col in columns]
            for r_idx, row_dict in enumerate(rows, start=2):
                max_wrapped = 1
                for c_idx, col_name in enumerate(columns, start=1):
                    val = str((row_dict or {}).get(col_name, "") or "")
                    cell = ws.cell(row=r_idx, column=c_idx, value=val)
                    cell.alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)
                    cell.border = cell_border
                    if val.startswith(("http://", "https://")) and "\n" not in val:
                        cell.hyperlink = val
                        cell.font = link_font
                    else:
                        cell.font = body_font
                    if val:
                        longest_line = max((len(line) for line in val.splitlines()), default=0)
                        col_max_lens[c_idx - 1] = max(col_max_lens[c_idx - 1], min(44, longest_line + 4))
                        est_lines = sum(max(1, ceil(len(ln) / 36)) for ln in val.splitlines())
                        max_wrapped = max(max_wrapped, est_lines)
                ws.row_dimensions[r_idx].height = max(20, min(120, max_wrapped * 14 + 6))

            for c_idx, width in enumerate(col_max_lens, start=1):
                ws.column_dimensions[get_column_letter(c_idx)].width = width

        buf = BytesIO()
        wb.save(buf)
        return buf.getvalue()
    finally:
        wb.close()
