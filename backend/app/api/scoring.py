from datetime import date

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_head
from app.database import get_db
from app.models.user import User
from app.schemas.scoring import (
    InternScoreSummaryResponse,
    RankingRow,
    SubmitSubjectScoresRequest,
    SubmitSubtopicScoresRequest,
    SubtopicCreate,
    SubtopicResponse,
    SubtopicUpdate,
)
from app.services import scoring_service

router = APIRouter(prefix="/scoring", tags=["scoring"])


@router.get("/subtopics", response_model=list[SubtopicResponse])
def list_subtopics(
    include_inactive: bool = Query(default=False),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return scoring_service.list_subtopics(db, include_inactive=include_inactive)


@router.post("/subtopics", response_model=SubtopicResponse, status_code=status.HTTP_201_CREATED)
def create_subtopic(
    body: SubtopicCreate,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return scoring_service.create_subtopic(
        db,
        subject=body.subject,
        topic=body.topic,
        name=body.name,
        display_order=body.display_order,
    )


@router.patch("/subtopics/{subtopic_id}", response_model=SubtopicResponse)
def update_subtopic(
    subtopic_id: int,
    body: SubtopicUpdate,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return scoring_service.update_subtopic(
        db,
        subtopic_id=subtopic_id,
        **body.model_dump(exclude_unset=True),
    )


@router.post("/subtopic-scores", status_code=status.HTTP_201_CREATED)
def submit_subtopic_scores(
    body: SubmitSubtopicScoresRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    count = scoring_service.submit_subtopic_scores(
        db,
        mentor_user=current_user,
        intern_id=body.intern_id,
        scores=[s.model_dump() for s in body.scores],
        phase=body.phase,
    )
    return {"saved": count}


@router.post("/subject-scores", status_code=status.HTTP_201_CREATED)
def submit_subject_scores(
    body: SubmitSubjectScoresRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    count = scoring_service.submit_subject_scores(
        db,
        mentor_user=current_user,
        intern_id=body.intern_id,
        scores=[s.model_dump() for s in body.scores],
        phase=body.phase,
    )
    return {"saved": count}


@router.get("/interns/{intern_id}", response_model=InternScoreSummaryResponse)
def get_intern_scores(
    intern_id: int,
    phase: int | None = Query(default=None, ge=1, le=2),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return scoring_service.get_intern_score_summary(
        db, requesting_user=current_user, intern_id=intern_id, phase=phase
    )


@router.get("/interns")
def list_scoring_interns(
    batch_id: int | None = Query(default=None),
    pending_only: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return scoring_service.get_batch_scoring_interns(
        db,
        requesting_user=current_user,
        batch_id=batch_id,
        pending_only=pending_only,
    )


@router.get("/scorecard")
def get_scorecard(
    batch_id: int | None = Query(default=None),
    phase: int | None = Query(default=None, ge=1, le=2),
    current_user: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return scoring_service.get_scorecard(
        db,
        requesting_user=current_user,
        batch_id=batch_id,
        phase=phase,
    )


@router.put("/weights")
def update_score_weights(
    weights: dict[str, float],
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return scoring_service.update_score_weights(db, actor=actor, weights=weights)


@router.get("/role-fit-weights")
def get_role_fit_weights(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return scoring_service.get_role_fit_weights(db)


@router.put("/role-fit-weights")
def update_role_fit_weights(
    role_weights: dict[str, dict[str, float]],
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return scoring_service.update_role_fit_weights(db, actor=actor, role_weights=role_weights)


@router.get("/interns/{intern_id}/suitability")
def get_intern_suitability(
    intern_id: int,
    current_user: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return scoring_service.get_intern_suitability(
        db, requesting_user=current_user, intern_id=intern_id
    )


@router.get("/ranking", response_model=list[RankingRow])
def get_ranking(
    on_date: date | None = Query(default=None),
    phase: int | None = Query(default=None, ge=1, le=2),
    current_user: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return scoring_service.get_ranking(
        db, requesting_user=current_user, on_date=on_date, phase=phase
    )
