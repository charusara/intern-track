"""OOXML (.xlsx) workbook builders for curriculum and cumulative weekly email attachments."""

from io import BytesIO
from math import ceil
from xml.sax.saxutils import escape
import zipfile

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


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


def build_cumulative_learning_xlsx_bytes(*, week_sections: list[dict]) -> bytes:
    """Build a styled cumulative Learning_Material.xlsx workbook with live hyperlinks.

    `week_sections` contains weeks `1..N` that have topics, each with:
    `week_number`, `title`, `date_range`, and `topics` (`technology`, `topic_name`,
    `subtopics_text`, `comments`, `links`).
    """
    max_links = max(
        (len(t.get("links") or []) for s in week_sections for t in s.get("topics") or []),
        default=1,
    )
    max_links = max(1, max_links)

    wb = Workbook()
    try:
        ws = wb.active
        ws.title = "Learning Material"
        ws.views.sheetView[0].showGridLines = True

        link_headers = [f"Resource Link {idx}" for idx in range(1, max_links + 1)]
        headers = ["Technology", "Topic", "Sub-Topics", *link_headers, "Notes"]
        total_cols = len(headers)

        header_fill = PatternFill(start_color="0B1F3F", end_color="0B1F3F", fill_type="solid")
        header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        section_fill = PatternFill(start_color="E8EEF7", end_color="E8EEF7", fill_type="solid")
        section_font = Font(name="Calibri", size=10, bold=True, color="0B1F3F")
        body_font = Font(name="Calibri", size=10, color="0F1E36")
        link_font = Font(name="Calibri", size=10, color="2B5797", underline="single")
        thin_side = Side(style="thin", color="D5E3E6")
        cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

        ws.append(headers)
        ws.row_dimensions[1].height = 24
        for c_idx in range(1, total_cols + 1):
            c = ws.cell(row=1, column=c_idx)
            c.fill = header_fill
            c.font = header_font
            c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            c.border = cell_border

        ws.freeze_panes = "A2"

        row_cursor = 2
        for sec in week_sections:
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
                c.fill = section_fill
                c.font = section_font
                c.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
                c.border = cell_border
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
                    cell.border = cell_border
                    is_link_col = 4 <= c_idx < 4 + max_links
                    if is_link_col and val and val.startswith(("http://", "https://")):
                        cell.hyperlink = val
                        cell.font = link_font
                    else:
                        cell.font = body_font
                    col_width = 18 if c_idx == 1 else (30 if c_idx == 2 else (42 if c_idx == 3 else (38 if is_link_col else 28)))
                    if val:
                        est_lines = sum(max(1, ceil(len(ln) / max(10, col_width - 4))) for ln in str(val).splitlines())
                        max_wrapped_lines = max(max_wrapped_lines, est_lines)

                ws.row_dimensions[row_cursor].height = max(20, min(140, max_wrapped_lines * 14 + 6))
                row_cursor += 1

        # Set readable widths across all columns
        ws.column_dimensions["A"].width = 18
        ws.column_dimensions["B"].width = 30
        ws.column_dimensions["C"].width = 42
        for idx in range(max_links):
            ws.column_dimensions[get_column_letter(4 + idx)].width = 38
        ws.column_dimensions[get_column_letter(total_cols)].width = 28

        buf = BytesIO()
        wb.save(buf)
        return buf.getvalue()
    finally:
        wb.close()
