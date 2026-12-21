from datetime import date
import json
from statistics import mean

from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import today_in_tz
from app.domain.scoring import (
    DEFAULT_ROLE_FIT_WEIGHTS,
    SUBJECTS,
    compute_intern_score_summary,
    compute_weighted_total,
    rank_interns,
    recommend_role_suitability,
    validate_score_value,
)
from app.models.lifecycle import AppSetting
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
    is_head_or_manager,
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
    auto_date = today_in_tz(settings.app_timezone)
    entries = []
    for item in scores:
        subtopic_id = item["subtopic_id"]
        if subtopic_id not in valid_subtopics:
            raise NotFoundError(f"Active subtopic {subtopic_id} not found.")
        max_score = 5
        validate_score_value(item["score"], max_score=max_score)
        entries.append(
            {
                "intern_id": intern_id,
                "mentor_id": mentor_user.id,
                "subtopic_id": subtopic_id,
                "score": item["score"],
                "max_score": max_score,
                "phase": resolved_phase,
                "assessment_date": auto_date,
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

    auto_date = today_in_tz(settings.app_timezone)
    entries = []
    for item in scores:
        max_score = 5
        validate_score_value(item["score"], max_score=max_score)
        entries.append(
            {
                "intern_id": intern_id,
                "mentor_id": mentor_user.id,
                "subject": item["subject"],
                "score": item["score"],
                "max_score": max_score,
                "phase": resolved_phase,
                "assessment_date": auto_date,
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
    if requesting_user is not None and not is_head_or_manager(requesting_user):
        raise AuthorizationError("Rankings are visible only to the Manager and Intern Head.")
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


def get_score_weights(db: Session) -> dict[str, float]:
    defaults = {
        "Excel": settings.score_weight_excel,
        "SQL": settings.score_weight_sql,
        "Python": settings.score_weight_python,
    }
    row = db.get(AppSetting, "score_weights")
    if row is None:
        return defaults
    try:
        parsed = json.loads(row.value_json)
        return {
            subj: float(parsed.get(subj, defaults[subj]))
            for subj in SUBJECTS
        }
    except Exception:
        return defaults


def update_score_weights(
    db: Session,
    *,
    actor: User,
    weights: dict[str, float],
) -> dict[str, float]:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Manager or Intern Head can update scoring weights.")
    cleaned = {}
    for subj in SUBJECTS:
        val = float(weights.get(subj, 0.0))
        if val <= 0:
            raise ValueError(f"Weight for {subj} must be greater than 0.")
        cleaned[subj] = round(val, 4)
    row = db.get(AppSetting, "score_weights")
    payload_str = json.dumps(cleaned)
    if row is None:
        db.add(AppSetting(key="score_weights", value_json=payload_str))
    else:
        row.value_json = payload_str
    db.commit()
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="app_settings",
        entity_id="score_weights",
        action="updated",
        details=f"Updated scoring weights: {payload_str}",
    )
    return cleaned


def get_role_fit_weights(db: Session) -> dict[str, dict[str, float]]:
    row = db.get(AppSetting, "role_fit_weights")
    if row is None:
        return {k: dict(v) for k, v in DEFAULT_ROLE_FIT_WEIGHTS.items()}
    try:
        parsed = json.loads(row.value_json)
        if not isinstance(parsed, dict) or not parsed:
            return {k: dict(v) for k, v in DEFAULT_ROLE_FIT_WEIGHTS.items()}
        out: dict[str, dict[str, float]] = {}
        for role_name, rw in parsed.items():
            if isinstance(rw, dict):
                out[str(role_name)] = {subj: float(rw.get(subj, 0.0)) for subj in SUBJECTS}
        return out or {k: dict(v) for k, v in DEFAULT_ROLE_FIT_WEIGHTS.items()}
    except Exception:
        return {k: dict(v) for k, v in DEFAULT_ROLE_FIT_WEIGHTS.items()}


def update_role_fit_weights(
    db: Session,
    *,
    actor: User,
    role_weights: dict[str, dict[str, float]],
) -> dict[str, dict[str, float]]:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Manager or Intern Head can update role-fit weights.")
    if not role_weights:
        raise ValueError("At least one target role mapping is required.")
    cleaned: dict[str, dict[str, float]] = {}
    for role_name, subj_weights in role_weights.items():
        name_clean = str(role_name).strip()
        if not name_clean:
            continue
        row_w = {subj: round(max(0.0, float(subj_weights.get(subj, 0.0))), 4) for subj in SUBJECTS}
        if sum(row_w.values()) <= 0:
            raise ValueError(f"Role '{name_clean}' must have positive weights.")
        cleaned[name_clean] = row_w
    if not cleaned:
        raise ValueError("At least one valid target role weight mapping is required.")
    row = db.get(AppSetting, "role_fit_weights")
    payload_str = json.dumps(cleaned)
    if row is None:
        db.add(AppSetting(key="role_fit_weights", value_json=payload_str))
    else:
        row.value_json = payload_str
    db.commit()
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="app_settings",
        entity_id="role_fit_weights",
        action="updated",
        details=f"Updated role-fit weights: {payload_str}",
    )
    return cleaned


def get_intern_suitability(
    db: Session,
    *,
    requesting_user: User,
    intern_id: int,
) -> dict:
    if not is_head_or_manager(requesting_user):
        raise AuthorizationError("Role suitability recommendations are restricted to Manager and Intern Head.")
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    summary = build_intern_score_summary(
        db,
        intern.id,
        intern.name,
        include_history=True,
        mentor_id_filter=None,
    )
    role_weights = get_role_fit_weights(db)
    return recommend_role_suitability(
        summary, history_entries=summary.get("history"), role_weights=role_weights
    )


def get_batch_scoring_interns(
    db: Session,
    *,
    requesting_user: User,
    batch_id: int | None = None,
    pending_only: bool = False,
) -> dict:
    """List interns for the Scoring page left pane with Scored/Pending indicator."""
    if not is_head_or_manager(requesting_user) and requesting_user.role != "mentor":
        raise AuthorizationError("Scoring workspace is available to Mentors, Managers, and Intern Heads.")
    intern_repo = InternRepository(db)
    batches = intern_repo.list_batches(include_inactive=True)
    selected_batch = None
    if batch_id is not None and batch_id > 0:
        selected_batch = intern_repo.get_batch_by_id(batch_id)
    elif batch_id is None and batches:
        selected_batch = next((b for b in batches if getattr(b, "is_current", False)), None)

    interns = intern_repo.list_interns(include_inactive=True)
    permitted = get_permitted_intern_ids(db, requesting_user)
    if permitted is not None:
        interns = [i for i in interns if i.id in permitted]
    if selected_batch is not None:
        interns = [i for i in interns if i.batch_id == selected_batch.id]
    # Mentors score their current active/selected interns
    if requesting_user.role == "mentor":
        interns = [i for i in interns if i.status in {"selected", "active"}]

    batch_names = {b.id: b.name for b in batches}
    mentor_filter = get_visible_score_mentor_id(requesting_user)
    repo = ScoringRepository(db)
    subj_scores = repo.list_subject_scores(mentor_id=mentor_filter)
    subtopic_scores = repo.list_subtopic_scores(mentor_id=mentor_filter)

    latest_ts_by_intern: dict[int, object] = {}
    for row in [*subj_scores, *subtopic_scores]:
        prev = latest_ts_by_intern.get(row.intern_id)
        if prev is None or row.scored_at > prev:
            latest_ts_by_intern[row.intern_id] = row.scored_at

    items: list[dict] = []
    for i in interns:
        last_ts = latest_ts_by_intern.get(i.id)
        is_scored = last_ts is not None
        if pending_only and is_scored:
            continue
        items.append(
            {
                "intern_id": i.id,
                "intern_code": i.intern_code,
                "intern_name": i.name,
                "batch_id": i.batch_id,
                "batch_name": batch_names.get(i.batch_id) if i.batch_id else None,
                "status": i.status,
                "is_scored": is_scored,
                "last_scored_at": last_ts.isoformat() if last_ts else None,
            }
        )
    return {
        "batch_id": selected_batch.id if selected_batch else None,
        "batch_name": selected_batch.name if selected_batch else "All Batches",
        "items": items,
    }


def get_scorecard(
    db: Session,
    *,
    requesting_user: User,
    batch_id: int | None = None,
    phase: int | None = None,
) -> dict:
    """Manager/Intern Head-only Scorecard with weighted totals, ranking, subject averages, and advisory Role fit."""
    if not is_head_or_manager(requesting_user):
        raise AuthorizationError("Scorecard, weighted totals, and ranking are restricted to Manager and Intern Head.")
    intern_repo = InternRepository(db)
    batches = intern_repo.list_batches(include_inactive=True)
    selected_batch = None
    if batch_id is not None and batch_id > 0:
        selected_batch = intern_repo.get_batch_by_id(batch_id)
    elif batch_id is None and batches:
        selected_batch = next((b for b in batches if getattr(b, "is_current", False)), None)

    interns = intern_repo.list_interns(include_inactive=True)
    if selected_batch is not None:
        interns = [i for i in interns if i.batch_id == selected_batch.id]

    batch_names = {b.id: b.name for b in batches}
    weights = get_score_weights(db)
    role_weights = get_role_fit_weights(db)
    agg = compute_cohort_score_aggregates(
        db,
        interns=interns,
        requesting_user=requesting_user,
        phase=phase,
    )

    repo = ScoringRepository(db)
    rows: list[dict] = []
    intern_map = {i.id: i for i in interns}
    weighted_vals: list[float] = []

    for r in agg["ranked"]:
        iid = r["intern_id"]
        intern_obj = intern_map.get(iid)
        subj_map = {s["subject"]: s["effective_score"] for s in r["subject_summaries"]}
        w_total = compute_weighted_total(r["subject_summaries"], weights)
        if w_total is not None:
            weighted_vals.append(w_total)
        hist = [
            {
                "score": row.score,
                "scored_at": row.scored_at,
            }
            for row in sorted(
                repo.list_subject_scores(intern_id=iid, phase=phase),
                key=lambda x: x.scored_at,
                reverse=True,
            )
        ]
        suitability = recommend_role_suitability(
            r, history_entries=hist, role_weights=role_weights
        )
        rows.append(
            {
                "rank": r["rank"],
                "intern_id": iid,
                "intern_code": intern_obj.intern_code if intern_obj else None,
                "intern_name": r["intern_name"],
                "batch_name": batch_names.get(intern_obj.batch_id) if intern_obj and intern_obj.batch_id else None,
                "status": intern_obj.status if intern_obj else "active",
                "excel": subj_map.get("Excel"),
                "sql": subj_map.get("SQL"),
                "python": subj_map.get("Python"),
                "overall_average": r["overall_average"],
                "weighted_total": w_total,
                "role_fit": suitability,
            }
        )

    rows.sort(
        key=lambda x: (
            x["weighted_total"] is not None,
            x["weighted_total"] if x["weighted_total"] is not None else -1.0,
            x["overall_average"] if x["overall_average"] is not None else -1.0,
            x["intern_name"].lower(),
        ),
        reverse=True,
    )
    # Re-assign ranks based on weighted_total (or overall_average)
    cur_rank = 0
    prev_val: float | None = None
    for idx, row in enumerate(rows, start=1):
        val = row["weighted_total"] if row["weighted_total"] is not None else row["overall_average"]
        if val is None:
            row["rank"] = None
            continue
        if val != prev_val:
            cur_rank = idx
            prev_val = val
        row["rank"] = cur_rank

    return {
        "batch_id": selected_batch.id if selected_batch else None,
        "batch_name": selected_batch.name if selected_batch else "All Batches",
        "weights": weights,
        "subject_averages": agg["subject_highlights"],
        "cohort_weighted_average": round(mean(weighted_vals), 2) if weighted_vals else None,
        "rows": rows,
    }
