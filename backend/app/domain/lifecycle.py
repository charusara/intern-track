from collections import defaultdict
from datetime import date

VALID_INTERN_STATUSES = (
    "selected",
    "active",
    "completed",
    "resigned",
    "terminated",
)

EXIT_INTERN_STATUSES = {"completed", "resigned", "terminated"}
EXITED_STATUSES = frozenset({"resigned", "terminated"})
MANDATORY_NOTE_EXIT_STATUSES = EXITED_STATUSES
MIN_EXIT_REASON_LENGTH = 3


def is_exited_status(status: str | None) -> bool:
    """Return True if status represents an exited intern (resigned/withdrawn or terminated)."""
    if not status:
        return False
    normalized = STATUS_ALIASES.get(status.strip().lower(), status.strip().lower())
    return normalized in EXITED_STATUSES


def is_active_in_programme(status: str | None) -> bool:
    """Return True if intern is NOT exited (completed and on_hold remain visible)."""
    return not is_exited_status(status)

STATUS_ALIASES = {
    "upcoming": "selected",
    "on_hold": "active",
    "on hold": "active",
    "on progress": "active",
    "on_progress": "active",
    "withdrawn": "resigned",
    "left on their own": "resigned",
    "left_on_their_own": "resigned",
}

VALID_ALLOCATED_DEPARTMENTS = ("Data Engineering", "Power BI", "Data Science")

ALLOWED_STATUS_TRANSITIONS: dict[str, set[str]] = {
    "selected": {"active", "completed", "resigned", "terminated"},
    "active": {"selected", "completed", "resigned", "terminated"},
    "completed": {"active"},
    "resigned": {"active"},
    "terminated": {"active"},
}


def validate_status(status: str) -> str:
    raw = status.strip().lower()
    cleaned = STATUS_ALIASES.get(raw, raw)
    if cleaned not in VALID_INTERN_STATUSES:
        raise ValueError(
            f"Invalid internship status {status!r}. Allowed: {', '.join(VALID_INTERN_STATUSES)}"
        )
    return cleaned


def validate_department_allocation(department: str | None) -> str | None:
    if department is None or not department.strip():
        return None
    cleaned = department.strip()
    if cleaned not in VALID_ALLOCATED_DEPARTMENTS:
        raise ValueError(
            f"Invalid department allocation {department!r}. "
            f"Allowed: {', '.join(VALID_ALLOCATED_DEPARTMENTS)}"
        )
    return cleaned


def validate_status_transition(current_status: str, new_status: str) -> None:
    if current_status == new_status:
        return
    allowed = ALLOWED_STATUS_TRANSITIONS.get(current_status, set())
    if new_status not in allowed:
        raise ValueError(
            f"Cannot transition internship from '{current_status}' to '{new_status}'. "
            f"Allowed next statuses: {', '.join(sorted(allowed)) or 'none'}."
        )


def validate_intern_dates_and_status(
    *,
    start_date: date,
    end_date: date | None,
    status: str,
) -> None:
    if end_date is not None and end_date < start_date and status not in {"resigned", "terminated"}:
        raise ValueError("End date cannot be earlier than start date.")
    if status == "completed" and end_date is None:
        raise ValueError("Completed internships must have an end date.")


def detect_data_quality_issues(
    *,
    interns: list[dict],
    today: date,
) -> list[dict]:
    """Identify data-quality issues across intern records without mutating anything."""
    issues: list[dict] = []
    name_buckets: dict[str, list[dict]] = defaultdict(list)

    for intern in interns:
        iid = intern["id"]
        name = intern["name"]
        status = intern["status"]
        start_date = intern["start_date"]
        end_date = intern["end_date"]
        name_buckets[name.strip().lower()].append(intern)

        if not intern.get("intern_code"):
            issues.append(
                {
                    "severity": "low",
                    "category": "missing_identifier",
                    "intern_id": iid,
                    "intern_name": name,
                    "message": "Missing Intern ID code (e.g. INT-2026-001).",
                }
            )

        if status in {"selected", "active"} and not intern.get("mentor_id"):
            issues.append(
                {
                    "severity": "high",
                    "category": "missing_mentor",
                    "intern_id": iid,
                    "intern_name": name,
                    "message": "No mentor/supervisor assigned.",
                }
            )

        if status == "active" and end_date is not None and end_date < today:
            issues.append(
                {
                    "severity": "high",
                    "category": "overdue_completion",
                    "intern_id": iid,
                    "intern_name": name,
                    "message": f"Status is still 'active' even though end date ({end_date}) has passed.",
                }
            )

        if status == "selected" and start_date <= today:
            issues.append(
                {
                    "severity": "medium",
                    "category": "should_be_active",
                    "intern_id": iid,
                    "intern_name": name,
                    "message": f"Status is 'selected' even though start date ({start_date}) has arrived.",
                }
            )

    for _, matches in name_buckets.items():
        if len(matches) > 1:
            names = ", ".join(f"{m['name']} (#{m['id']})" for m in matches)
            issues.append(
                {
                    "severity": "medium",
                    "category": "potential_duplicate",
                    "intern_id": matches[0]["id"],
                    "intern_name": matches[0]["name"],
                    "message": f"Potential duplicate intern name detected: {names}.",
                }
            )

    severity_rank = {"high": 0, "medium": 1, "low": 2}
    return sorted(issues, key=lambda i: (severity_rank.get(i["severity"], 9), i["intern_name"]))
