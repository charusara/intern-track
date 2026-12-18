from datetime import date

import pytest

from app.adapters.sheets import parse_sheet_date
from app.domain.leave import normalize_category, normalize_day_type, summarize_leave_records


def test_leave_normalization_and_summary():
    assert normalize_day_type("Full Day") == ("full", 1.0)
    assert normalize_day_type("Half Day") == ("half", 0.5)
    assert normalize_category("Menstrual") == "menstrual"

    with pytest.raises(ValueError):
        normalize_day_type("Quarter Day")

    summary = summarize_leave_records(
        [
            {"intern_id": 1, "intern_name": "A", "days": 1.0, "category": "sick"},
            {"intern_id": 1, "intern_name": "A", "days": 0.5, "category": "casual"},
            {"intern_id": 2, "intern_name": "B", "days": 1.0, "category": "optional"},
        ]
    )
    assert summary["total_days"] == 2.5
    assert summary["by_intern"][0]["intern_name"] == "A"
    assert summary["by_intern"][0]["total_days"] == 1.5


def test_parse_sheet_date_variants():
    assert parse_sheet_date("2026-12-10") == date(2026, 12, 10)
    assert parse_sheet_date("10/12/2026") == date(2026, 12, 10)
