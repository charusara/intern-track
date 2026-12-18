from datetime import date, timedelta

VALID_LEAVE_TYPES = {"sick", "casual", "optional", "planned", "college", "other"}
VALID_LEAVE_CATEGORIES = VALID_LEAVE_TYPES | {"bereavement", "menstrual"}
VALID_DAY_TYPES = {"full", "half"}

LEAVE_TYPE_CODES = {
    "sick": "S",
    "casual": "C",
    "optional": "OP",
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
    """Map any category or leave_type string to canonical leave types."""
    cleaned = raw_leave_type.strip().lower()
    if cleaned in {"sick", "menstrual", "medical"}:
        return "sick"
    if cleaned in {"casual"}:
        return "casual"
    if cleaned in {"optional"}:
        return "optional"
    if cleaned in {"planned"}:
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


def count_working_days_elapsed(
    start_date: date,
    as_of_date: date,
    fixed_holidays: set[date],
) -> int:
    """Count Mon-Fri working days from start_date through as_of_date excluding fixed holidays."""
    if as_of_date < start_date:
        return 0
    count = 0
    cur = start_date
    while cur <= as_of_date:
        if cur.weekday() < 5 and cur not in fixed_holidays:
            count += 1
        cur += timedelta(days=1)
    return count


def compute_intern_period_leave_wfh_summary(
    *,
    start_date: date,
    as_of_date: date,
    fixed_holidays: set[date],
    leave_records: list,
    wfh_records: list,
) -> dict:
    """Compute per-intern leave/WFH days, elapsed working days, percentages, and readable breakdown."""
    working_days = count_working_days_elapsed(start_date, as_of_date, fixed_holidays)
    leave_by_type: dict[str, float] = {}
    leave_days = 0.0
    for rec in leave_records:
        rec_date = getattr(rec, "date", None) or rec["date"]
        if rec_date < start_date or rec_date > as_of_date:
            continue
        days = float(getattr(rec, "days", None) if hasattr(rec, "days") else rec.get("days", 1.0))
        ltype = getattr(rec, "leave_type", None) or rec.get("leave_type") or "other"
        leave_days += days
        leave_by_type[ltype] = round(leave_by_type.get(ltype, 0.0) + days, 2)

    wfh_dates: set[date] = set()
    for wr in wfh_records:
        w_date = getattr(wr, "date", None) or wr["date"]
        if start_date <= w_date <= as_of_date:
            wfh_dates.add(w_date)
    wfh_days = float(len(wfh_dates))

    def _fmt_days(val: float) -> str:
        return str(int(val)) if float(val).is_integer() else f"{val:.1f}"

    label_order = [
        ("sick", "Sick"),
        ("casual", "Casual"),
        ("optional", "Optional"),
        ("planned", "Planned"),
        ("college", "College"),
        ("other", "Other"),
    ]
    parts = [
        f"{_fmt_days(leave_by_type[k])} {label}"
        for k, label in label_order
        if leave_by_type.get(k, 0.0) > 0
    ]
    if wfh_days > 0:
        parts.append(f"{_fmt_days(wfh_days)} WFH")
    summary_text = " · ".join(parts) if parts else "No leave or WFH"

    leave_pct = round((leave_days / working_days) * 100.0, 1) if working_days > 0 else 0.0
    wfh_pct = round((wfh_days / working_days) * 100.0, 1) if working_days > 0 else 0.0

    return {
        "working_days_elapsed": working_days,
        "leave_days": round(leave_days, 2),
        "wfh_days": round(wfh_days, 2),
        "leave_pct": leave_pct,
        "wfh_pct": wfh_pct,
        "leave_by_type": leave_by_type,
        "summary_text": summary_text,
    }
