VALID_LEAVE_TYPES = {"sick", "casual", "planned", "college", "other"}
VALID_LEAVE_CATEGORIES = VALID_LEAVE_TYPES | {"bereavement", "menstrual", "optional"}
VALID_DAY_TYPES = {"full", "half"}

LEAVE_TYPE_CODES = {
    "sick": "S",
    "casual": "C",
    "planned": "P",
    "college": "CL",
    "other": "O",
}


def normalize_day_type(raw_day_type: str) -> tuple[str, float]:
    """Normalize Leave Type ('Full Day' / 'Half Day') to (day_type, days)."""
    cleaned = raw_day_type.strip().lower()
    if cleaned in {"full", "full day", "fullday"}:
        return "full", 1.0
    if cleaned in {"half", "half day", "halfday"}:
        return "half", 0.5
    raise ValueError(f"Invalid leave day type: {raw_day_type!r}")


def normalize_category(raw_category: str) -> str:
    """Normalize Leave Category against the supported values."""
    cleaned = raw_category.strip().lower()
    if cleaned == "college leave":
        return "college"
    if cleaned not in VALID_LEAVE_CATEGORIES:
        raise ValueError(f"Invalid leave category: {raw_category!r}")
    return cleaned


def normalize_leave_type(raw_leave_type: str) -> str:
    """Map any category or leave_type string to one of: sick, casual, planned, college, other."""
    cleaned = raw_leave_type.strip().lower()
    if cleaned in {"sick", "menstrual", "medical"}:
        return "sick"
    if cleaned in {"casual"}:
        return "casual"
    if cleaned in {"planned", "optional"}:
        return "planned"
    if cleaned in {"college", "college leave", "exam", "academic"}:
        return "college"
    if cleaned in {"other", "bereavement"}:
        return "other"
    raise ValueError(f"Invalid leave type: {raw_leave_type!r}")


def summarize_leave_records(records: list[dict]) -> dict:
    """Aggregate leave totals across interns and leave types."""
    total_days = 0.0
    by_category: dict[str, float] = {lt: 0.0 for lt in sorted(VALID_LEAVE_TYPES)}
    by_intern: dict[int, dict] = {}

    for rec in records:
        days = float(rec["days"])
        category = rec.get("leave_type") or rec.get("category") or "other"
        intern_id = rec["intern_id"]
        intern_name = rec.get("intern_name", f"Intern {intern_id}")

        total_days += days
        by_category[category] = round(by_category.get(category, 0.0) + days, 2)

        entry = by_intern.setdefault(
            intern_id,
            {
                "intern_id": intern_id,
                "intern_name": intern_name,
                "total_days": 0.0,
                "record_count": 0,
                "by_category": {},
            },
        )
        entry["total_days"] = round(entry["total_days"] + days, 2)
        entry["record_count"] += 1
        entry["by_category"][category] = round(
            entry["by_category"].get(category, 0.0) + days, 2
        )

    intern_totals = sorted(
        by_intern.values(),
        key=lambda item: (-item["total_days"], item["intern_name"].lower()),
    )
    return {
        "total_days": round(total_days, 2),
        "total_records": len(records),
        "by_category": by_category,
        "by_intern": intern_totals,
    }


def compute_intern_attendance_stats(
    attendance_records: list,
    leave_records: list,
    wfh_records: list,
) -> dict:
    """Single source of truth for intern attendance % across Intern Detail, Attendance Page, and Dashboard.

    Reconciles attendance_records, leave_records, and wfh_records by unique date so overlapping
    records never double-count. WFH always counts as PRESENT (never as absence).
    """
    by_date: dict = {}

    # 1. Base explicit attendance records
    for r in attendance_records:
        st = getattr(r, "status", None) or r["status"]
        dt = getattr(r, "date", None) or r["date"]
        by_date[dt] = st

    # 2. Overlay leave_records unless already recorded on that date
    for lr in leave_records:
        dt = getattr(lr, "date", None) or lr["date"]
        is_half = bool(getattr(lr, "half_day", False)) or float(getattr(lr, "days", 1.0)) == 0.5
        # Only overwrite absent/leave or missing; WFH below takes precedence as present
        if dt not in by_date or by_date[dt] in {"absent", "leave"}:
            by_date[dt] = "half_day" if is_half else "leave"

    # 3. Overlay wfh_records — WFH counts as PRESENT, never as absence
    for wr in wfh_records:
        dt = getattr(wr, "date", None) or wr["date"]
        by_date[dt] = "present"

    total = len(by_date)
    present_weight = 0.0
    absent_weight = 0.0
    half_days = 0
    full_present = 0
    full_absent = 0

    for st in by_date.values():
        if st == "present":
            present_weight += 1.0
            full_present += 1
        elif st == "half_day":
            present_weight += 0.5
            absent_weight += 0.5
            half_days += 1
        else:
            absent_weight += 1.0
            full_absent += 1

    pct = round((present_weight / total) * 100.0, 1) if total > 0 else None
    return {
        "total_working_days": total,
        "days_present": full_present,
        "days_absent": full_absent,
        "half_days": half_days,
        "attendance_percentage": pct,
    }
