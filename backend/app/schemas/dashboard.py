from datetime import datetime

from pydantic import BaseModel, Field


class TopPerformerOut(BaseModel):
    rank: int | None
    intern_id: int
    intern_code: str | None = None
    intern_name: str
    overall_average: float | None = None
    subtopic_average: float | None = None


class MentorSummaryOut(BaseModel):
    mentor_id: int
    mentor_name: str
    current_interns_count: int
    scores_pending: int


class AttendanceLeaderOut(BaseModel):
    intern_id: int
    intern_code: str | None = None
    intern_name: str
    days: float
    attendance_pct: float | None = None


class WeekScheduleItemOut(BaseModel):
    week_number: int
    title: str
    date_range: str
    start_date: str | None = None
    end_date: str | None = None
    status: str  # Completed | This week | Upcoming | No content
    has_content: bool = True
    topics_count: int = 0


class ProgramProgressOut(BaseModel):
    current_week_number: int | None = None
    total_weeks: int = 26
    this_week_range: str = ""
    this_week_topics: list[str] = Field(default_factory=list)
    completed_weeks: list[WeekScheduleItemOut] = Field(default_factory=list)
    next_email_date: str | None = None
    today_on_leave: int = 0
    today_wfh: int = 0
    weeks_schedule: list[WeekScheduleItemOut] = Field(default_factory=list)


class DashboardSummaryResponse(BaseModel):
    batch_id: int | None = None
    batch_name: str | None = None
    total_interns: int
    total_mentors: int
    selected_interns: int = 0
    active_interns: int = 0
    completed_interns: int = 0
    resigned_interns: int = 0
    terminated_interns: int = 0
    program_progress: ProgramProgressOut = Field(default_factory=ProgramProgressOut)
    top_performers: list[TopPerformerOut] = Field(default_factory=list)
    mentors_summary: list[MentorSummaryOut] = Field(default_factory=list)
    top_leave_takers: list[AttendanceLeaderOut] = Field(default_factory=list)
    top_wfh_takers: list[AttendanceLeaderOut] = Field(default_factory=list)
    unread_notifications_count: int = 0
    generated_at: datetime
