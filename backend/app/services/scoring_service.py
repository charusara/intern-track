from datetime import date

from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import today_in_tz
from app.domain.scoring import compute_intern_score_summary, rank_interns, validate_score_value
from app.models.scoring import Subtopic
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.repositories.rotation_repo import RotationRepository
from app.repositories.scoring_repo import ScoringRepository
from app.repositories.user_repo import UserRepository
from app.services.access_control import (
    ensure_can_edit_intern_scores,
    ensure_can_view_intern_scores,
    get_permitted_intern_ids,
    get_visible_score_mentor_id,
)
from app.services.exceptions import AuthorizationError, NotFoundError


def list_subtopics(db: Session, *, include_inactive: bool = False) -> list[Subtopic]:
    return ScoringRepository(db).list_subtopics(include_inactive=include_inactive)


def create_subtopic(
    db: Session, *, subject: str, topic: str, name: str, display_order: int = 0
) -> Subtopic:
    return ScoringRepository(db).create_subtopic(
        subject=subject, topic=topic, name=name, display_order=display_order
    )


def update_subtopic(db: Session, *, subtopic_id: int, **fields) -> Subtopic:
    repo = ScoringRepository(db)
    subtopic = repo.get_subtopic_by_id(subtopic_id)
    if subtopic is None:
        raise NotFoundError(f"Subtopic {subtopic_id} not found.")
    return repo.update_subtopic(subtopic, **fields)


def _infer_phase_for_submission(
    db: Session, *, mentor_user: User, intern_id: int, explicit_phase: int | None
) -> int:
    if explicit_phase in (1, 2):
        return explicit_phase
    # If mentor is assigned in rotation history, use the phase of their latest assignment
    if mentor_user.role == "mentor":
        history = RotationRepository(db).list_history_for_intern(intern_id)
        for assign, _batch in history:
            if assign.mentor_id == mentor_user.id and assign.phase in (1, 2):
                return assign.phase
    return 1


def submit_subtopic_scores(
    db: Session,
    *,
    mentor_user: User,
    intern_id: int,
    scores: list[dict],
    phase: int | None = None,
) -> int:
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    ensure_can_edit_intern_scores(db, mentor_user, intern)

    resolved_phase = _infer_phase_for_submission(
        db, mentor_user=mentor_user, intern_id=intern_id, explicit_phase=phase
    )

    repo = ScoringRepository(db)
    valid_subtopics = {s.id for s in repo.list_subtopics(include_inactive=False)}
    entries = []
    for item in scores:
        subtopic_id = item["subtopic_id"]
        if subtopic_id not in valid_subtopics:
            raise NotFoundError(f"Active subtopic {subtopic_id} not found.")
        max_score = int(item.get("max_score", 5) or 5)
        validate_score_value(item["score"], max_score=max_score)
        entries.append(
            {
                "intern_id": intern_id,
                "mentor_id": mentor_user.id,
                "subtopic_id": subtopic_id,
                "score": item["score"],
                "max_score": max_score,
                "phase": resolved_phase,
                "assessment_date": item.get("assessment_date"),
                "comment": item.get("comment", ""),
            }
        )
    created = repo.add_subtopic_scores(entries)
    LifecycleRepository(db).add_audit_log(
        actor_id=mentor_user.id,
        actor_email=mentor_user.email,
        entity_type="subtopic_score",
        entity_id=str(intern_id),
        action="scored",
        details=f"Saved {len(created)} subtopic score(s) (phase {resolved_phase}) for {intern.name}",
    )
    return len(created)


def submit_subject_scores(
    db: Session,
    *,
    mentor_user: User,
    intern_id: int,
    scores: list[dict],
    phase: int | None = None,
) -> int:
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    ensure_can_edit_intern_scores(db, mentor_user, intern)

    resolved_phase = _infer_phase_for_submission(
        db, mentor_user=mentor_user, intern_id=intern_id, explicit_phase=phase
    )

    entries = []
    for item in scores:
        max_score = int(item.get("max_score", 5) or 5)
        validate_score_value(item["score"], max_score=max_score)
        entries.append(
            {
                "intern_id": intern_id,
                "mentor_id": mentor_user.id,
                "subject": item["subject"],
                "score": item["score"],
                "max_score": max_score,
                "phase": resolved_phase,
                "assessment_date": item.get("assessment_date"),
                "comment": item.get("comment", ""),
            }
        )
    created = ScoringRepository(db).add_subject_scores(entries)
    LifecycleRepository(db).add_audit_log(
        actor_id=mentor_user.id,
        actor_email=mentor_user.email,
        entity_type="subject_score",
        entity_id=str(intern_id),
        action="scored",
        details=f"Saved {len(created)} overall subject score(s) (phase {resolved_phase}) for {intern.name}",
    )
    return len(created)


def build_intern_score_summary(
    db: Session,
    intern_id: int,
    intern_name: str,
    include_history: bool,
    *,
    mentor_id_filter: int | None = None,
    phase_filter: int | None = None,
) -> dict:
    repo = ScoringRepository(db)
    subtopics = repo.list_subtopics(include_inactive=False)
    subtopic_dicts = [
        {
            "id": s.id,
            "subject": s.subject,
            "topic": s.topic,
            "name": s.name,
            "is_active": s.is_active,
        }
        for s in subtopics
    ]
    subtopic_by_id = {s.id: s for s in subtopics}

    subtopic_rows = repo.list_subtopic_scores(
        intern_id=intern_id,
        mentor_id=mentor_id_filter,
        phase=phase_filter,
    )
    subtopic_rows.sort(
        key=lambda r: (r.assessment_date or r.scored_at.date(), r.scored_at, r.id)
    )
    latest_subtopic: dict[int, dict] = {}
    for row in subtopic_rows:
        latest_subtopic[row.subtopic_id] = {
            "score": row.score,
            "max_score": row.max_score,
            "phase": row.phase,
            "assessment_date": row.assessment_date,
            "comment": row.comment,
            "mentor_id": row.mentor_id,
            "scored_at": row.scored_at,
        }

    subject_rows = repo.list_subject_scores(
        intern_id=intern_id,
        mentor_id=mentor_id_filter,
        phase=phase_filter,
    )
    subject_rows.sort(
        key=lambda r: (r.assessment_date or r.scored_at.date(), r.scored_at, r.id)
    )
    latest_subject: dict[str, dict] = {}
    for row in subject_rows:
        max_s = row.max_score or 5
        norm_5 = round((row.score / max_s) * 5.0, 2) if max_s > 0 else row.score
        latest_subject[row.subject] = {
            "score": norm_5 if max_s != 5 else row.score,
            "raw_score": row.score,
            "max_score": max_s,
            "phase": row.phase,
            "assessment_date": row.assessment_date,
            "comment": row.comment,
            "mentor_id": row.mentor_id,
            "scored_at": row.scored_at,
        }

    summary = compute_intern_score_summary(
        intern_id=intern_id,
        intern_name=intern_name,
        subtopics=subtopic_dicts,
        latest_subtopic_scores=latest_subtopic,
        latest_subject_scores=latest_subject,
    )

    if include_history:
        users = {u.id: u.name for u in UserRepository(db).list_users(include_inactive=True)}
        history = []
        for row in subject_rows:
            history.append(
                {
                    "id": row.id,
                    "label": f"{row.subject} (Overall)",
                    "subject": row.subject,
                    "score": row.score,
                    "max_score": row.max_score or 5,
                    "phase": row.phase,
                    "assessment_date": row.assessment_date,
                    "comment": row.comment,
                    "mentor_id": row.mentor_id,
                    "mentor_name": users.get(row.mentor_id, f"Mentor #{row.mentor_id}"),
                    "scored_at": row.scored_at,
                }
            )
        for row in subtopic_rows:
            st = subtopic_by_id.get(row.subtopic_id)
            if st is None:
                continue
            history.append(
                {
                    "id": row.id,
                    "label": f"{st.topic}: {st.name}",
                    "subject": st.subject,
                    "score": row.score,
                    "max_score": row.max_score or 5,
                    "phase": row.phase,
                    "assessment_date": row.assessment_date,
                    "comment": row.comment,
                    "mentor_id": row.mentor_id,
                    "mentor_name": users.get(row.mentor_id, f"Mentor #{row.mentor_id}"),
                    "scored_at": row.scored_at,
                }
            )
        history.sort(key=lambda h: h["scored_at"], reverse=True)
        summary["history"] = history

    return summary


def get_intern_score_summary(
    db: Session,
    *,
    requesting_user: User,
    intern_id: int,
    phase: int | None = None,
) -> dict:
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    ensure_can_view_intern_scores(db, requesting_user, intern)
    mentor_filter = get_visible_score_mentor_id(requesting_user)
    effective_phase = phase if requesting_user.role in {"head", "manager"} else None
    return build_intern_score_summary(
        db,
        intern.id,
        intern.name,
        include_history=True,
        mentor_id_filter=mentor_filter,
        phase_filter=effective_phase,
    )


def compute_cohort_score_aggregates(
    db: Session,
    *,
    interns: list,
    requesting_user: User | None = None,
    phase: int | None = None,
) -> dict:
    """Single shared score aggregation pipeline feeding dashboard, ranking, intern detail, and mentor insights."""
    from statistics import mean

    from app.domain.scoring import SUBJECTS

    mentor_filter = get_visible_score_mentor_id(requesting_user)
    effective_phase = (
        phase if (requesting_user is None or requesting_user.role in {"head", "manager"}) else None
    )

    summaries_by_intern: dict[int, dict] = {}
    for intern in interns:
        summaries_by_intern[intern.id] = build_intern_score_summary(
            db,
            intern.id,
            intern.name,
            include_history=False,
            mentor_id_filter=mentor_filter,
            phase_filter=effective_phase,
        )

    overall_scores = [
        s["overall_average"]
        for s in summaries_by_intern.values()
        if s["overall_average"] is not None
    ]
    overall_performance_score = (
        round(mean(overall_scores), 2) if overall_scores else None
    )

    subject_highlights: list[dict] = []
    for subj in SUBJECTS:
        vals: list[float] = []
        for s in summaries_by_intern.values():
            found = next(
                (item for item in s["subject_summaries"] if item["subject"] == subj), None
            )
            if found and found.get("effective_score") is not None:
                vals.append(float(found["effective_score"]))
        subject_highlights.append(
            {
                "subject": subj,
                "average_score": round(mean(vals), 2) if vals else None,
                "assessed_count": len(vals),
            }
        )

    ranked = rank_interns(list(summaries_by_intern.values()))
    return {
        "summaries_by_intern": summaries_by_intern,
        "overall_performance_score": overall_performance_score,
        "subject_highlights": subject_highlights,
        "ranked": ranked,
        "mentor_filter": mentor_filter,
    }


def get_ranking(
    db: Session,
    *,
    requesting_user: User | None = None,
    on_date: date | None = None,
    phase: int | None = None,
) -> list[dict]:
    if requesting_user is not None:
        if requesting_user.role == "intern":
            raise AuthorizationError("Rankings are not available for your role.")
    effective_date = on_date or today_in_tz(settings.app_timezone)
    active_interns = InternRepository(db).list_active_on(effective_date)
    if requesting_user is not None:
        permitted = get_permitted_intern_ids(db, requesting_user)
        if permitted is not None:
            active_interns = [i for i in active_interns if i.id in permitted]

    agg = compute_cohort_score_aggregates(
        db,
        interns=active_interns,
        requesting_user=requesting_user,
        phase=phase,
    )
    return agg["ranked"]
