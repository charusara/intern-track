from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class RotationPreviewRequest(BaseModel):
    phase: Literal[1, 2] = 1
    cohort_batch_id: int | None = None
    period_start: date | None = None
    period_end: date | None = None
    eligible_mentor_ids: list[int] | None = None
    shuffle_seed: int | None = None


class PreviewAssignmentItem(BaseModel):
    intern_id: int
    intern_name: str
    intern_code: str | None = None
    mentor_id: int
    mentor_name: str
    previous_mentor_id: int | None = None
    previous_mentor_name: str | None = None
    no_repeated_mentor: bool = True
    source: Literal["shuffled", "edited"] = "shuffled"
    prior_mentor_ids: list[int] = Field(default_factory=list)


class MentorLoadSummary(BaseModel):
    mentor_id: int
    mentor_name: str
    intern_count: int


class RotationPreviewResponse(BaseModel):
    phase: int
    cohort_batch_id: int | None = None
    period_start: date
    period_end: date
    shuffle_seed: int | None = None
    assignments: list[PreviewAssignmentItem]
    mentor_loads: list[MentorLoadSummary]
    warnings: list[str] = Field(default_factory=list)


class ApproveAssignmentItem(BaseModel):
    intern_id: int
    mentor_id: int
    source: Literal["shuffled", "edited"] = "shuffled"


class RotationApproveRequest(BaseModel):
    phase: Literal[1, 2] = 1
    cohort_batch_id: int | None = None
    period_start: date | None = None
    period_end: date | None = None
    shuffle_seed: int | None = None
    assignments: list[ApproveAssignmentItem]


class DirectMentorAssignRequest(BaseModel):
    intern_id: int
    mentor_id: int
    phase: Literal[1, 2] = 1


class MentorAssignmentOut(BaseModel):
    id: int
    intern_id: int
    intern_name: str
    intern_code: str | None = None
    mentor_id: int
    mentor_name: str
    phase: int
    source: str


class RotationBatchResponse(BaseModel):
    id: int
    phase: int
    cohort_batch_id: int | None = None
    cohort_batch_name: str | None = None
    period_start: date
    period_end: date
    created_by: int
    confirmed_by_name: str | None = None
    confirmed_at: datetime | None = None
    shuffle_seed: int | None = None
    created_at: datetime
    assignments: list[MentorAssignmentOut]
    warnings: list[str] = Field(default_factory=list)


class HierarchyInternNode(BaseModel):
    intern_id: int
    intern_code: str | None
    intern_name: str
    status: str
    phase: int | None = None
    source: str | None = None


class HierarchyMentorNode(BaseModel):
    mentor_id: int
    mentor_name: str
    mentor_email: str
    interns: list[HierarchyInternNode]


class BatchHierarchyResponse(BaseModel):
    batch_id: int | None
    batch_name: str
    confirmed_at: datetime | None = None
    confirmed_by_name: str | None = None
    mentors: list[HierarchyMentorNode]
    unassigned_interns: list[HierarchyInternNode]
