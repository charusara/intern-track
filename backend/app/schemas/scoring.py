from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

SubjectLiteral = Literal["Excel", "SQL", "Python", "Data Fundamentals"]


class SubtopicCreate(BaseModel):
    subject: SubjectLiteral
    topic: str = Field(..., min_length=1, max_length=128)
    name: str = Field(..., min_length=1, max_length=255)
    display_order: int = 0


class SubtopicUpdate(BaseModel):
    topic: str | None = Field(default=None, min_length=1, max_length=128)
    name: str | None = Field(default=None, min_length=1, max_length=255)
    display_order: int | None = None
    is_active: bool | None = None


class SubtopicResponse(BaseModel):
    id: int
    subject: str
    topic: str
    name: str
    display_order: int
    is_active: bool

    model_config = {"from_attributes": True}


class SubtopicScoreInput(BaseModel):
    subtopic_id: int
    score: int = Field(..., ge=0, le=5)
    max_score: int = Field(default=5, ge=1, le=5)
    assessment_date: date | None = None
    comment: str = Field(default="", max_length=2000)


class SubmitSubtopicScoresRequest(BaseModel):
    intern_id: int
    scores: list[SubtopicScoreInput] = Field(..., min_length=1)


class SubjectScoreInput(BaseModel):
    subject: SubjectLiteral
    score: int = Field(..., ge=0, le=5)
    max_score: int = Field(default=5, ge=1, le=5)
    assessment_date: date | None = None
    comment: str = Field(default="", max_length=2000)


class SubmitSubjectScoresRequest(BaseModel):
    intern_id: int
    scores: list[SubjectScoreInput] = Field(..., min_length=1)


class InternScoreSummaryResponse(BaseModel):
    intern_id: int
    intern_name: str
    overall_average: float | None
    subtopic_average: float | None
    rated_subjects_count: int
    scored_subtopics_count: int
    editable_subjects: list[str] = Field(default_factory=list)
    slot_owners: dict[str, str] = Field(default_factory=dict)
    subject_summaries: list[dict]
    topic_averages: list[dict]
    subtopic_scores: list[dict]


class RankingRow(BaseModel):
    rank: int | None
    intern_id: int
    intern_name: str
    overall_average: float | None
    subtopic_average: float | None
    rated_subjects_count: int
    scored_subtopics_count: int
    subject_summaries: list[dict]
