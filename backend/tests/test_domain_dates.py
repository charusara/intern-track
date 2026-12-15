from datetime import date, datetime, timezone

from app.domain.dates import (
    is_intern_active_in_period,
    is_intern_active_on,
    resolve_learning_plan_week,
    to_ist,
)


def test_to_ist_converts_utc_correctly():
    utc_dt = datetime(2026, 12, 14, 3, 30, tzinfo=timezone.utc)
    ist_dt = to_ist(utc_dt, "Asia/Kolkata")
    assert ist_dt.hour == 9
    assert ist_dt.minute == 0


def test_intern_active_dates_respect_mid_programme_join_and_leave():
    start = date(2026, 12, 10)
    end = date(2026, 12, 20)
    assert not is_intern_active_on(start, end, True, date(2026, 12, 9))
    assert is_intern_active_on(start, end, True, date(2026, 12, 15))
    assert not is_intern_active_on(start, end, True, date(2026, 12, 21))
    assert not is_intern_active_on(start, end, False, date(2026, 12, 15))

    assert is_intern_active_in_period(
        start, end, True, date(2026, 12, 1), date(2026, 12, 12)
    )
    assert not is_intern_active_in_period(
        start, end, True, date(2026, 12, 1), date(2026, 12, 5)
    )


def test_learning_plan_shift_and_skip_rules():
    start = date(2026, 12, 7)  # Week 1 Monday
    holidays = {date(2026, 12, 14)}  # Week 2 Monday is a holiday

    # Week 1 active
    w1 = resolve_learning_plan_week(start, date(2026, 12, 7), holidays, "shift")
    assert w1["status"] == "active" and w1["week_number"] == 1

    # Week 2 holiday
    w2 = resolve_learning_plan_week(start, date(2026, 12, 14), holidays, "shift")
    assert w2["status"] == "holiday" and w2["week_number"] is None

    # Week 3 under 'shift' delivers Week 2 template
    w3_shift = resolve_learning_plan_week(start, date(2026, 12, 21), holidays, "shift")
    assert w3_shift["status"] == "active" and w3_shift["week_number"] == 2

    # Week 3 under 'skip' delivers Week 3 template
    w3_skip = resolve_learning_plan_week(start, date(2026, 12, 21), holidays, "skip")
    assert w3_skip["status"] == "active" and w3_skip["week_number"] == 3
