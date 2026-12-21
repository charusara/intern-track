"""Pure domain helpers for Excel-backed recipient detection and dynamic email placeholder merging."""

import re

_EMAIL_VALUE_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_MUSTACHE_PLACEHOLDER_RE = re.compile(r"\{\{\s*([^{}]+?)\s*\}\}")
_EMAIL_HEADER_HINTS = ("email", "e-mail", "mail", "recipient")
_NAME_HEADER_HINTS = ("name", "intern", "recipient", "student", "full name", "fullname")


def is_valid_email(value: str | None) -> bool:
    """Return True if value matches a practical recipient email format."""
    cleaned = (value or "").strip()
    return bool(cleaned and _EMAIL_VALUE_RE.match(cleaned))


def detect_email_columns(columns: list[str], rows: list[dict[str, str]]) -> list[str]:
    """Identify column headers likely containing email addresses."""
    detected: list[str] = []
    for col in columns:
        norm = col.strip().lower()
        values = [str(r.get(col, "") or "").strip() for r in rows]
        non_empty = [v for v in values if v]
        header_match = any(hint in norm for hint in _EMAIL_HEADER_HINTS)
        value_match_count = sum(1 for v in non_empty if is_valid_email(v))
        if header_match or (non_empty and value_match_count >= max(1, len(non_empty) // 2)):
            detected.append(col)
    return detected


def guess_name_column(columns: list[str], email_col: str | None = None) -> str | None:
    """Pick the best column header representing a person's display name."""
    candidates = [c for c in columns if c != email_col]
    for hint in _NAME_HEADER_HINTS:
        for col in candidates:
            low = col.strip().lower()
            if low == hint or (hint in low and "email" not in low):
                return col
    return None


def extract_contacts_from_sheet(
    columns: list[str],
    rows: list[dict[str, str]],
) -> list[dict]:
    """Extract normalized `{name, email, row_index, row_data}` entries from spreadsheet rows."""
    email_cols = detect_email_columns(columns, rows)
    if not email_cols:
        return []
    primary_email_col = email_cols[0]
    name_col = guess_name_column(columns, primary_email_col)

    seen_emails: set[str] = set()
    contacts: list[dict] = []
    for idx, row in enumerate(rows):
        raw_email = str(row.get(primary_email_col, "") or "").strip().lower()
        if not is_valid_email(raw_email) or raw_email in seen_emails:
            continue
        seen_emails.add(raw_email)
        raw_name = str(row.get(name_col, "") or "").strip() if name_col else ""
        if not raw_name:
            raw_name = raw_email.split("@", 1)[0].replace(".", " ").title()
        contacts.append(
            {
                "name": raw_name,
                "email": raw_email,
                "row_index": idx,
                "row_data": {k: str(v or "") for k, v in row.items()},
            }
        )
    return contacts


def extract_available_placeholders(columns: list[str]) -> list[str]:
    """List standard + Excel-derived dynamic placeholder tokens for UI insertion."""
    tokens = ["[Intern Name]", "{{Name}}", "{{Email}}"]
    seen_lower = {t.lower() for t in tokens}
    for col in columns:
        clean = col.strip()
        if not clean:
            continue
        tok = f"{{{{{clean}}}}}"
        if tok.lower() not in seen_lower:
            seen_lower.add(tok.lower())
            tokens.append(tok)
    return tokens


def build_context_lookup_from_rows(
    columns: list[str],
    rows: list[dict[str, str]],
) -> dict[str, dict[str, str]]:
    """Map normalized email -> row dict for per-recipient dynamic email rendering."""
    contacts = extract_contacts_from_sheet(columns, rows)
    return {c["email"]: c["row_data"] for c in contacts}


def render_template_with_context(
    template: str,
    *,
    recipient_name: str,
    recipient_email: str,
    row_data: dict[str, str] | None = None,
) -> str:
    """Substitute `[Intern Name]` and `{{Column}}` placeholders from recipient + Excel row."""
    if not template:
        return ""
    safe_name = (recipient_name or "").strip() or (
        recipient_email.split("@", 1)[0].replace(".", " ").title()
        if "@" in (recipient_email or "")
        else "Intern"
    )
    rendered = template.replace("[Intern Name]", safe_name)

    norm_map: dict[str, str] = {
        "name": safe_name,
        "intern name": safe_name,
        "intern_name": safe_name,
        "email": (recipient_email or "").strip(),
    }
    if row_data:
        for k, v in row_data.items():
            key_norm = k.strip().lower()
            if not key_norm:
                continue
            str_val = str(v if v is not None else "")
            if key_norm in {"name", "email"} and not str_val.strip():
                continue
            norm_map[key_norm] = str_val

    def _replace(match: re.Match[str]) -> str:
        raw_key = match.group(1).strip()
        lookup = norm_map.get(raw_key.lower())
        if lookup is not None:
            return lookup
        return match.group(0)

    return _MUSTACHE_PLACEHOLDER_RE.sub(_replace, rendered)
