from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

RoleType = Literal[
    "head",
    "manager",
    "mentor",
]
PersonCreateRoleType = Literal[
    "head",
    "manager",
    "mentor",
    "intern",
]
InternStatusType = Literal[
    "selected",
    "active",
    "completed",
    "resigned",
    "terminated",
]
AllocatedDepartmentType = Literal["Data Engineering", "Power BI", "Data Science"]


class BatchCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=128)
    programme_year: int = Field(default=2026, ge=2024, le=2035)
    start_date: date
    end_date: date | None = None
    is_current: bool = False
    mentor_ids: list[int] = Field(default_factory=list)


class BatchUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=128)
    programme_year: int | None = Field(default=None, ge=2024, le=2035)
    start_date: date | None = None
    end_date: date | None = None
    is_active: bool | None = None
    is_current: bool | None = None
    mentor_ids: list[int] | None = None


class BatchResponse(BaseModel):
    id: int
    name: str
    programme_year: int
    start_date: date
    end_date: date | None
    is_active: bool
    is_current: bool = False
    mentor_ids: list[int] = Field(default_factory=list)
    created_at: datetime

    model_config = {"from_attributes": True}


class UserCreate(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    name: str = Field(..., min_length=1, max_length=255)
    role: RoleType = "mentor"
    batch_ids: list[int] = Field(default_factory=list)


class MentorReplacementInput(BaseModel):
    intern_id: int
    slot: Literal["primary", "secondary"]
    replacement_mentor_id: int


class UserUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    role: RoleType | None = None
    is_active: bool | None = None
    batch_ids: list[int] | None = None
    note: str = ""
    replacements: list[MentorReplacementInput] | None = None


class UserResponse(BaseModel):
    id: int
    email: str
    name: str
    role: str
    is_active: bool
    deactivated_at: datetime | None = None
    deactivation_note: str | None = None
    batch_ids: list[int] = Field(default_factory=list)
    batch_year: int | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class InternCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    email: str = Field(..., min_length=3, max_length=255)
    start_date: date
    end_date: date | None = None
    intern_code: str | None = Field(default=None, max_length=32)
    internship_title: str = Field(default="Data & Analytics Intern", min_length=2, max_length=255)
    status: str = "selected"
    batch_id: int | None = None
    department_allocation: AllocatedDepartmentType | None = None
    mentor_id: int | None = None
    second_mentor_id: int | None = None
    notes: str = ""
    exit_date: date | None = None
    exit_note: str = ""


class InternUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    email: str | None = Field(default=None, min_length=3, max_length=255)
    start_date: date | None = None
    end_date: date | None = None
    intern_code: str | None = Field(default=None, max_length=32)
    internship_title: str | None = Field(default=None, min_length=2, max_length=255)
    status: str | None = None
    batch_id: int | None = None
    department_allocation: AllocatedDepartmentType | None = None
    mentor_id: int | None = None
    second_mentor_id: int | None = None
    notes: str | None = None
    is_active: bool | None = None
    exit_date: date | None = None
    exit_note: str | None = None
    reason: str | None = None


class InternStatusUpdateRequest(BaseModel):
    status: str
    reason: str = ""
    end_date: date | None = None
    exit_date: date | None = None
    exit_note: str = ""


class DepartmentAllocationRequest(BaseModel):
    department_allocation: AllocatedDepartmentType | None = None


class InternResponse(BaseModel):
    id: int
    intern_code: str | None = None
    name: str
    email: str
    internship_title: str = "Data & Analytics Intern"
    status: str = "selected"
    batch_id: int | None = None
    batch_name: str | None = None
    department_allocation: str | None = None
    mentor_id: int | None = None
    mentor_name: str | None = None
    second_mentor_id: int | None = None
    second_mentor_name: str | None = None
    start_date: date
    end_date: date | None
    exit_date: date | None = None
    exit_note: str = ""
    notes: str = ""
    is_active: bool
    created_at: datetime


class ChangeMentorSlotRequest(BaseModel):
    slot: Literal["primary", "secondary"]
    mentor_id: int | None = None
    note: str = Field(default="", max_length=500)


class PersonCreateRequest(BaseModel):
    role: PersonCreateRoleType
    name: str = Field(..., min_length=1, max_length=255)
    email: str = Field(..., min_length=3, max_length=255)
    batch_id: int | None = None
    batch_ids: list[int] = Field(default_factory=list)
    start_date: date | None = None
    end_date: date | None = None
    status: str = "selected"
    internship_title: str = "Data & Analytics Intern"


class PastePeopleRowInput(BaseModel):
    name: str = ""
    email: str = ""
    role: str = ""
    batch: str = ""


class PastePeoplePreviewRequest(BaseModel):
    raw_text: str | None = None
    rows: list[PastePeopleRowInput] | None = None
    default_batch_id: int | None = None


class PastePeopleImportRequest(BaseModel):
    rows: list[PastePeopleRowInput] = Field(..., min_length=1)
    default_batch_id: int | None = None


class PaginatedInternsResponse(BaseModel):
    items: list[InternResponse]
    total: int
    page: int
    page_size: int
    pages: int


class StatusHistoryItem(BaseModel):
    id: int
    from_status: str | None
    to_status: str
    reason: str
    changed_by_name: str
    changed_at: datetime


class ActivityItem(BaseModel):
    id: int
    intern_id: int | None
    action: str
    summary: str
    actor_name: str
    created_at: datetime


class AttendanceCreateRequest(BaseModel):
    date: date
    status: Literal["present", "absent", "half_day", "leave"] = "present"
    notes: str = ""


class AttendanceRecordOut(BaseModel):
    id: int
    intern_id: int
    date: date
    status: str
    notes: str
    recorded_by_name: str
    created_at: datetime


class WfhRecordBriefOut(BaseModel):
    id: int
    intern_id: int
    date: date
    notes: str = ""


class AttendanceSummaryOut(BaseModel):
    total_working_days: int
    days_present: int
    days_absent: int
    half_days: int
    attendance_percentage: float | None
    joining_date: date | None = None
    as_of_date: date | None = None
    total_days_since_joining: int = 0
    working_days_elapsed: int = 0
    non_working_days: int = 0
    present_days_in_duration: float = 0.0
    leave_days_taken: float = 0.0
    wfh_days_taken: float = 0.0
    duration_attendance_percentage: float | None = None
    wfh_records: list[WfhRecordBriefOut] = Field(default_factory=list)
    records: list[AttendanceRecordOut]


class InternNoteCreateRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)


class InternNoteOut(BaseModel):
    id: int
    intern_id: int
    author_name: str
    content: str
    created_at: datetime


class MentorHistoryItem(BaseModel):
    batch_id: int
    cohort_batch_name: str | None
    phase: int
    mentor_id: int
    mentor_name: str
    mentor_role: str = "primary"
    source: str
    period_start: date
    period_end: date
    confirmed_by_name: str | None = None
    confirmed_at: datetime | None = None


class InternDetailResponse(BaseModel):
    intern: InternResponse
    status_history: list[StatusHistoryItem]
    mentor_history: list[MentorHistoryItem]
    activities: list[ActivityItem]
    attendance: AttendanceSummaryOut
    leave_summary: dict
    leave_records: list[dict]
    notes_list: list[InternNoteOut]
    overall_score_average: float | None
    subtopic_score_average: float | None
