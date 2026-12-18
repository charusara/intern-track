from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_head
from app.database import get_db
from app.models.user import User
from app.schemas.rotation import (
    BatchHierarchyResponse,
    RotationApproveRequest,
    RotationBatchResponse,
    RotationPreviewRequest,
    RotationPreviewResponse,
)
from app.services import rotation_service

router = APIRouter(prefix="/rotation", tags=["rotation"])


class DirectMentorAssignPayload(BaseModel):
    intern_id: int
    mentor_id: int | None = None
    second_mentor_id: int | None = None
    phase: int = 1


@router.get("/hierarchy", response_model=list[BatchHierarchyResponse])
def get_hierarchy(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role not in {"head", "manager", "mentor"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Mentor, Manager, or Head permission required to view mentor-intern hierarchy.",
        )
    return rotation_service.get_batch_hierarchy(db)


@router.get("/unassigned-status")
def get_unassigned_status(
    batch_id: int | None = Query(default=None),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return rotation_service.get_unassigned_status(db, batch_id=batch_id)


@router.get("/batches", response_model=list[RotationBatchResponse])
def list_rotation_batches(
    cohort_batch_id: int | None = Query(default=None),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return rotation_service.list_batches(db, cohort_batch_id=cohort_batch_id)


@router.post("/preview", response_model=RotationPreviewResponse)
def preview_rotation(
    body: RotationPreviewRequest,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return rotation_service.preview_rotation(
        db,
        phase=body.phase,
        cohort_batch_id=body.cohort_batch_id,
        period_start=body.period_start,
        period_end=body.period_end,
        eligible_mentor_ids=body.eligible_mentor_ids,
        shuffle_seed=body.shuffle_seed,
    )


@router.post("/approve", response_model=RotationBatchResponse, status_code=status.HTTP_201_CREATED)
def approve_rotation(
    body: RotationApproveRequest,
    head_user: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return rotation_service.approve_rotation(
        db,
        created_by=head_user.id,
        phase=body.phase,
        cohort_batch_id=body.cohort_batch_id,
        period_start=body.period_start,
        period_end=body.period_end,
        assignments=[a.model_dump() for a in body.assignments],
        shuffle_seed=body.shuffle_seed,
    )


@router.post("/assign")
def assign_intern_mentors(
    body: DirectMentorAssignPayload,
    head_user: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return rotation_service.assign_intern_mentors(
        db,
        intern_id=body.intern_id,
        mentor_id=body.mentor_id,
        second_mentor_id=body.second_mentor_id,
        phase=body.phase,
        actor=head_user,
    )
