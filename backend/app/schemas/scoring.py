from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class SubtopicCreate(BaseModel):
    subject: Literal["Excel", "SQL", "Python"]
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
    score: int = Field(..., ge=0, le=100)
    max_score: int = Field(default=5, ge=1, le=100)
    assessment_date: date | None = None
    comment: str = ""


class SubmitSubtopicScoresRequest(BaseModel):
    intern_id: int
    phase: int | None = Field(default=None, ge=1, le=2)
    scores: list[SubtopicScoreInput] = Field(..., min_length=1)


class SubjectScoreInput(BaseModel):
    subject: Literal["Excel", "SQL", "Python"]
    score: int = Field(..., ge=0, le=100)
    max_score: int = Field(default=5, ge=1, le=100)
    assessment_date: date | None = None
    comment: str = ""


class SubmitSubjectScoresRequest(BaseModel):
    intern_id: int
    phase: int | None = Field(default=None, ge=1, le=2)
    scores: list[SubjectScoreInput] = Field(..., min_length=1)


class ScoreHistoryItem(BaseModel):
    id: int
    label: str
    subject: str
    score: int
    max_score: int = 5
    phase: int = 1
    assessment_date: date | None = None
    comment: str
    mentor_id: int
    mentor_name: str
    scored_at: datetime


class InternScoreSummaryResponse(BaseModel):
    intern_id: int
    intern_name: str
    overall_average: float | None
    subtopic_average: float | None
    rated_subjects_count: int
    scored_subtopics_count: int
    subject_summaries: list[dict]
    topic_averages: list[dict]
    subtopic_scores: list[dict]
    history: list[ScoreHistoryItem] = Field(default_factory=list)


class RankingRow(BaseModel):
    rank: int | None
    intern_id: int
    intern_name: str
    overall_average: float | None
    subtopic_average: float | None
    rated_subjects_count: int
    scored_subtopics_count: int
    subject_summaries: list[dict]
