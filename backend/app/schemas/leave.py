from datetime import date, datetime

from pydantic import BaseModel


class LeaveRecordResponse(BaseModel):
    id: int
    intern_id: int
    intern_name: str
    date: date
    requested_date: date | None
    day_type: str
    category: str
    days: float
    approver: str
    reason: str
    comments: str
    synced_at: datetime


class LeaveSyncResult(BaseModel):
    processed: int
    created: int
    updated: int
    skipped_unknown_interns: list[str]
    errors: list[str]


class LeaveInternTotal(BaseModel):
    intern_id: int
    intern_name: str
    total_days: float
    record_count: int
    by_category: dict[str, float]


class LeaveSummaryResponse(BaseModel):
    total_days: float
    total_records: int
    by_category: dict[str, float]
    by_intern: list[LeaveInternTotal]
