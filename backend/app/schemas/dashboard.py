from datetime import datetime

from pydantic import BaseModel, Field


class TopPerformerOut(BaseModel):
    rank: int | None
    intern_id: int
    intern_code: str | None
    intern_name: str
    overall_average: float | None
    subtopic_average: float | None


class SubjectHighlightOut(BaseModel):
    subject: str
    average_score: float | None
    assessed_count: int


class MentorInsightOut(BaseModel):
    mentor_id: int
    mentor_name: str
    assigned_interns_count: int
    assessed_interns_count: int
    average_intern_score: float | None


class PerformanceTrendPoint(BaseModel):
    label: str
    average_score: float
    entries_count: int


class DashboardSummaryResponse(BaseModel):
    total_interns: int
    active_interns: int
    upcoming_interns: int
    completed_interns: int
    on_hold_interns: int
    withdrawn_interns: int
    terminated_interns: int
    assigned_mentors: int
    total_mentors: int
    overall_performance_score: float | None
    score_change_vs_last_month: float | None = None
    attendance_rate: float | None = None
    at_risk_count: int = 0
    top_performers: list[TopPerformerOut]
    subject_highlights: list[SubjectHighlightOut]
    performance_trends: list[PerformanceTrendPoint]
    mentor_insights: list[MentorInsightOut]
    score_distribution: list[dict] = Field(default_factory=list)
    lowest_attendance: list[dict] = Field(default_factory=list)
    leave_by_type: list[dict] = Field(default_factory=list)
    department_split: list[dict] = Field(default_factory=list)
    upcoming_completions: list[dict] = Field(default_factory=list)
    unread_notifications_count: int
    generated_at: datetime
