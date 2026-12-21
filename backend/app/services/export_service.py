from io import BytesIO
import re
import textwrap
from xml.sax.saxutils import escape
import zipfile


def _strip_markdown(line: str) -> str:
    cleaned = re.sub(r"^#{1,6}\s+", "", line.strip())
    cleaned = re.sub(r"\*\*(.*?)\*\*", r"\1", cleaned)
    cleaned = re.sub(r"`(.*?)`", r"\1", cleaned)
    return cleaned


def generate_report_pdf(title: str, subtitle: str, body_markdown: str) -> bytes:
    """Generate a clean multi-page PDF 1.4 document with zero external dependencies."""
    lines: list[str] = [title, subtitle, "=" * 72, ""]
    for raw_line in body_markdown.splitlines():
        stripped = _strip_markdown(raw_line)
        if not stripped:
            lines.append("")
            continue
        wrapped = textwrap.wrap(stripped, width=84) or [""]
        lines.extend(wrapped)

    lines_per_page = 46
    pages = [
        lines[i : i + lines_per_page] for i in range(0, max(1, len(lines)), lines_per_page)
    ]

    objects: list[bytes] = []

    def add_obj(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    # 1: Catalog, 2: Pages, 3: Font (placeholders filled after page creation)
    add_obj(b"")  # 1
    add_obj(b"")  # 2
    font_id = add_obj(
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
    )

    page_ids: list[int] = []
    for page_idx, page_lines in enumerate(pages, start=1):
        stream_cmds = ["BT", "/F1 10 Tf", "50 755 Td", "14 TL"]
        for line in page_lines:
            safe_line = (
                line.encode("latin-1", "replace")
                .decode("latin-1")
                .replace("\\", "\\\\")
                .replace("(", "\\(")
                .replace(")", "\\)")
            )
            stream_cmds.append(f"({safe_line}) Tj T*")
        stream_cmds.append("ET")
        stream_cmds.append(
            f"BT /F1 8 Tf 50 30 Td (InternTrack Manager Report - Page {page_idx}/{len(pages)}) Tj ET"
        )
        stream_bytes = "\n".join(stream_cmds).encode("latin-1")
        content_id = add_obj(
            f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream"
        )
        page_id = add_obj(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 {font_id} 0 R >> >> "
            f"/Contents {content_id} 0 R >>".encode("ascii")
        )
        page_ids.append(page_id)

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")

    buffer = BytesIO()
    buffer.write(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for idx, obj in enumerate(objects, start=1):
        offsets.append(buffer.tell())
        buffer.write(f"{idx} 0 obj\n".encode("ascii"))
        buffer.write(obj)
        buffer.write(b"\nendobj\n")

    xref_pos = buffer.tell()
    buffer.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    buffer.write(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        buffer.write(f"{offset:010d} 00000 n \n".encode("ascii"))

    buffer.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return buffer.getvalue()


def generate_report_docx(title: str, subtitle: str, body_markdown: str) -> bytes:
    """Generate a valid Word (.docx) OOXML document using pure Python zipfile."""
    paragraphs: list[str] = [
        f"<w:p><w:r><w:rPr><w:b/><w:color w:val='0B1F3F'/><w:sz w:val='32'/></w:rPr>"
        f"<w:t>{escape(title)}</w:t></w:r></w:p>",
        f"<w:p><w:r><w:rPr><w:i/><w:color w:val='5A6880'/></w:rPr>"
        f"<w:t>{escape(subtitle)}</w:t></w:r></w:p>",
    ]

    for raw_line in body_markdown.splitlines():
        stripped = raw_line.strip()
        if not stripped:
            paragraphs.append("<w:p/>")
            continue
        is_heading = stripped.startswith("#")
        text = _strip_markdown(stripped)
        if is_heading:
            paragraphs.append(
                f"<w:p><w:r><w:rPr><w:b/><w:color w:val='14305F'/><w:sz w:val='24'/></w:rPr>"
                f"<w:t>{escape(text)}</w:t></w:r></w:p>"
            )
        else:
            paragraphs.append(
                f"<w:p><w:r><w:t xml:space='preserve'>{escape(text)}</w:t></w:r></w:p>"
            )

    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{''.join(paragraphs)}<w:sectPr/></w:body></w:document>"
    )

    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )

    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )

    buf = BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", document_xml)
    return buf.getvalue()
