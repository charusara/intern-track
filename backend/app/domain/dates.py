from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo


def to_ist(dt: datetime, tz_name: str = "Asia/Kolkata") -> datetime:
    """Convert a datetime (naive assumed UTC) to the configured display timezone."""
    tz = ZoneInfo(tz_name)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=ZoneInfo("UTC"))
    return dt.astimezone(tz)


def format_ist_date(d: date | datetime | None, tz_name: str = "Asia/Kolkata") -> str:
    """Format a date/datetime as '29 Oct 2026' in IST."""
    if d is None:
        return "—"
    if isinstance(d, datetime):
        d = to_ist(d, tz_name).date()
    return f"{d.day} {d.strftime('%b %Y')}"


def format_ist_datetime(dt: datetime | None, tz_name: str = "Asia/Kolkata") -> str:
    """Format a datetime as '29 Oct 2026, 9:30 am' in IST (lowercase am/pm)."""
    if dt is None:
        return "—"
    local_dt = to_ist(dt, tz_name)
    hour_12 = local_dt.strftime("%I").lstrip("0") or "12"
    am_pm = local_dt.strftime("%p").lower()
    return f"{local_dt.day} {local_dt.strftime('%b %Y')}, {hour_12}:{local_dt.strftime('%M')} {am_pm}"


def today_in_tz(tz_name: str = "Asia/Kolkata") -> date:
    """Return today's calendar date in the configured timezone."""
    return datetime.now(ZoneInfo(tz_name)).date()


def first_working_day_of_february(year: int = 2027) -> date:
    """Return the first Monday-Friday working day of February for the given year."""
    d = date(year, 2, 1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def next_working_day(d: date) -> date:
    """Advance d to Monday if it falls on Saturday or Sunday."""
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def get_public_holidays(year: int) -> dict[date, str]:
    """Return fixed Indian programme public holidays for the given year."""
    return {
        date(year, 1, 1): "New Year's Day",
        date(year, 1, 26): "Republic Day",
        date(year, 5, 1): "May Day",
        date(year, 8, 15): "Independence Day",
        date(year, 10, 2): "Gandhi Jayanti",
        date(year, 12, 25): "Christmas Day",
    }


def is_working_day(d: date, holiday_dates: set[date] | None = None) -> bool:
    """Return True if date is Monday-Friday and not a public/configured holiday."""
    if d.weekday() >= 5:
        return False
    holidays = holiday_dates if holiday_dates is not None else set(get_public_holidays(d.year).keys())
    return d not in holidays


def first_working_day_of_week(week_start: date, holiday_dates: set[date] | None = None) -> date:
    """Return the first working day (Mon-Fri, non-holiday) starting from week_start."""
    holidays = holiday_dates if holiday_dates is not None else set(get_public_holidays(week_start.year).keys())
    d = week_start
    for _ in range(7):
        if is_working_day(d, holidays):
            return d
        d += timedelta(days=1)
    return next_working_day(week_start)


def compute_week_working_dates(batch_start_date: date, week_number: int) -> dict:
    """Compute working-day start date, working days (Mon-Fri non-holiday), and Week-start 09:30 IST schedule.

    Each week's email defaults to the first working day of that week (skipping weekends and holidays) at 09:30 IST.
    """
    anchor = first_working_day_of_week(batch_start_date)
    monday_of_anchor = anchor - timedelta(days=anchor.weekday())
    week_monday = monday_of_anchor + timedelta(days=(week_number - 1) * 7)
    raw_week_start = max(anchor, week_monday) if week_number == 1 else week_monday
    week_start = first_working_day_of_week(raw_week_start)
    week_end = week_monday + timedelta(days=4)
    holiday_set = set(get_public_holidays(week_monday.year).keys())
    working_days = [
        week_monday + timedelta(days=offset)
        for offset in range(5)
        if (week_monday + timedelta(days=offset)) >= raw_week_start
        and is_working_day(week_monday + timedelta(days=offset), holiday_set)
    ]
    if not working_days:
        working_days = [week_start]
    send_ist = datetime.combine(week_start, time(9, 30), tzinfo=ZoneInfo("Asia/Kolkata"))
    return {
        "week_start_date": week_start,
        "week_end_date": week_end,
        "working_days": working_days,
        "friday_date": week_end,
        "default_schedule_ist": send_ist,
        "default_schedule_utc": send_ist.astimezone(ZoneInfo("UTC")),
    }


def is_intern_active_on(
    start_date: date,
    end_date: date | None,
    is_active: bool,
    on_date: date,
) -> bool:
    """Return True if an intern is active on the given calendar date."""
    if not is_active:
        return False
    if start_date > on_date:
        return False
    if end_date is not None and end_date < on_date:
        return False
    return True


def is_intern_active_in_period(
    start_date: date,
    end_date: date | None,
    is_active: bool,
    period_start: date,
    period_end: date,
) -> bool:
    """Return True if an intern is active and overlaps [period_start, period_end]."""
    if not is_active:
        return False
    if start_date > period_end:
        return False
    if end_date is not None and end_date < period_start:
        return False
    return True


def is_week_holiday(week_start: date, holiday_dates: set[date]) -> bool:
    """Return True if the scheduled start/send day of a programme week is a holiday."""
    return week_start in holiday_dates


def resolve_learning_plan_week(
    programme_start_date: date,
    target_date: date,
    holiday_dates: set[date],
    holiday_rule: str = "shift",
) -> dict:
    """Legacy schedule helper retained for compatibility with scheduled jobs."""
    if holiday_rule not in {"skip", "shift"}:
        raise ValueError(f"Unsupported holiday_rule: {holiday_rule}")

    if target_date < programme_start_date:
        return {
            "status": "not_started",
            "calendar_week": None,
            "week_number": None,
            "reason": "Programme has not started yet.",
        }

    days_elapsed = (target_date - programme_start_date).days
    week_idx = days_elapsed // 7
    calendar_week = week_idx + 1
    current_week_start = programme_start_date + timedelta(days=week_idx * 7)

    if target_date in holiday_dates or is_week_holiday(current_week_start, holiday_dates):
        return {
            "status": "holiday",
            "calendar_week": calendar_week,
            "week_number": None,
            "reason": "Scheduled date falls on a configured holiday.",
        }

    if holiday_rule == "skip":
        return {
            "status": "active",
            "calendar_week": calendar_week,
            "week_number": calendar_week,
            "reason": "Calendar week mapped directly (skip rule).",
        }

    active_before = 0
    for idx in range(week_idx):
        wk_start = programme_start_date + timedelta(days=idx * 7)
        if not is_week_holiday(wk_start, holiday_dates):
            active_before += 1

    return {
        "status": "active",
        "calendar_week": calendar_week,
        "week_number": active_before + 1,
        "reason": "Active week shifted for prior holidays (shift rule).",
    }
