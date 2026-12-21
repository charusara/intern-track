from datetime import date
import json
from statistics import mean

from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import today_in_tz
from app.domain.lifecycle import is_exited_status
from app.domain.scoring import (
    DEFAULT_ROLE_FIT_WEIGHTS,
    DEFAULT_SCORE_WEIGHTS,
    MENTOR_SLOT_SUBJECTS,
    SUBJECTS,
    compute_intern_score_summary,
    compute_weighted_total,
    get_editable_subjects_for_user,
    get_subject_slot,
    rank_interns,
    recommend_role_suitability,
    validate_score_value,
)
from app.models.lifecycle import AppSetting
from app.models.scoring import Subtopic
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.repositories.scoring_repo import ScoringRepository
from app.repositories.user_repo import UserRepository
from app.services.access_control import (
    ensure_can_edit_intern_scores,
    ensure_can_view_intern_scores,
    get_permitted_intern_ids,
    is_head_or_manager,
)
from app.services.exceptions import AuthorizationError, NotFoundError, assert_intern_not_exited


def _slot_owner_labels() -> dict[str, str]:
    """Human-readable label identifying which mentor slot owns each subject."""
    labels: dict[str, str] = {}
    for subj in MENTOR_SLOT_SUBJECTS["primary"]:
        labels[subj] = "Scored by first mentor"
    for subj in MENTOR_SLOT_SUBJECTS["secondary"]:
        labels[subj] = "Scored by second mentor"
    return labels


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


def _assert_mentor_owns_subject(
    *, user: User, intern, subject: str
) -> None:
    editable = get_editable_subjects_for_user(
        user.role, user.id, intern.mentor_id, intern.second_mentor_id
    )
    if subject not in editable:
        slot = get_subject_slot(subject)
        owner = "first mentor" if slot == "primary" else "second mentor"
        raise AuthorizationError(
            f"You do not have permission to score {subject} for this intern ({owner} slot)."
        )


def submit_subtopic_scores(
    db: Session,
    *,
    mentor_user: User,
    intern_id: int,
    scores: list[dict],
) -> int:
    """Upsert current subtopic scores (0-5) enforcing mentor slot ownership and audit logging."""
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    assert_intern_not_exited(intern)
    ensure_can_edit_intern_scores(db, mentor_user, intern)

    repo = ScoringRepository(db)
    subtopics_by_id = {s.id: s for s in repo.list_subtopics(include_inactive=False)}
    auto_date = today_in_tz(settings.app_timezone)
    entries = []
    for item in scores:
        subtopic_id = item["subtopic_id"]
        subtopic = subtopics_by_id.get(subtopic_id)
        if subtopic is None:
            raise NotFoundError(f"Active subtopic {subtopic_id} not found.")
        _assert_mentor_owns_subject(user=mentor_user, intern=intern, subject=subtopic.subject)
        validate_score_value(item["score"], max_score=5)
        entries.append(
            {
                "intern_id": intern_id,
                "mentor_id": mentor_user.id,
                "saved_by": mentor_user.id,
                "subtopic_id": subtopic_id,
                "score": item["score"],
                "max_score": 5,
                "assessment_date": auto_date,
                "comment": item.get("comment", ""),
            }
        )
    saved, changes = repo.upsert_subtopic_scores(entries)
    change_desc = ", ".join(
        f"subtopic#{sid}:{old}->{new}" for sid, old, new in changes[:10]
    )
    LifecycleRepository(db).add_audit_log(
        actor_id=mentor_user.id,
        actor_email=mentor_user.email,
        entity_type="subtopic_score",
        entity_id=str(intern_id),
        action="scored",
        details=f"Saved {len(saved)} subtopic score(s) for {intern.name} ({change_desc})",
    )
    return len(saved)


def submit_subject_scores(
    db: Session,
    *,
    mentor_user: User,
    intern_id: int,
    scores: list[dict],
) -> int:
    """Upsert current subject scores (0-5) enforcing mentor slot ownership and audit logging."""
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    assert_intern_not_exited(intern)
    ensure_can_edit_intern_scores(db, mentor_user, intern)

    auto_date = today_in_tz(settings.app_timezone)
    entries = []
    for item in scores:
        subject = item["subject"]
        if subject not in SUBJECTS:
            raise ValueError(f"Unknown subject '{subject}'.")
        _assert_mentor_owns_subject(user=mentor_user, intern=intern, subject=subject)
        validate_score_value(item["score"], max_score=5)
        entries.append(
            {
                "intern_id": intern_id,
                "mentor_id": mentor_user.id,
                "saved_by": mentor_user.id,
                "subject": subject,
                "score": item["score"],
                "max_score": 5,
                "assessment_date": auto_date,
                "comment": item.get("comment", ""),
            }
        )
    saved, changes = ScoringRepository(db).upsert_subject_scores(entries)
    change_desc = ", ".join(f"{subj}:{old}->{new}" for subj, old, new in changes)
    LifecycleRepository(db).add_audit_log(
        actor_id=mentor_user.id,
        actor_email=mentor_user.email,
        entity_type="subject_score",
        entity_id=str(intern_id),
        action="scored",
        details=f"Saved {len(saved)} subject score(s) for {intern.name} ({change_desc})",
    )
    return len(saved)


def build_intern_score_summary(
    db: Session,
    intern_id: int,
    intern_name: str,
    include_history: bool = False,
    *,
    mentor_id_filter: int | None = None,
) -> dict:
    """Build the single current score summary for an intern across all 4 subjects."""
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
    users = {u.id: u.name for u in UserRepository(db).list_users(include_inactive=True)}

    subtopic_rows = repo.list_subtopic_scores(intern_id=intern_id, mentor_id=mentor_id_filter)
    latest_subtopic: dict[int, dict] = {}
    for row in subtopic_rows:
        saver_id = row.saved_by or row.mentor_id
        latest_subtopic[row.subtopic_id] = {
            "score": row.score,
            "max_score": row.max_score,
            "assessment_date": row.assessment_date,
            "comment": row.comment,
            "mentor_id": row.mentor_id,
            "saved_by": saver_id,
            "saved_by_name": users.get(saver_id, f"User #{saver_id}") if saver_id else None,
            "scored_at": row.scored_at,
            "updated_at": row.updated_at,
        }

    subject_rows = repo.list_subject_scores(intern_id=intern_id, mentor_id=mentor_id_filter)
    latest_subject: dict[str, dict] = {}
    for row in subject_rows:
        max_s = row.max_score or 5
        norm_5 = round((row.score / max_s) * 5.0, 2) if max_s > 0 else row.score
        saver_id = row.saved_by or row.mentor_id
        latest_subject[row.subject] = {
            "score": norm_5 if max_s != 5 else row.score,
            "raw_score": row.score,
            "max_score": max_s,
            "assessment_date": row.assessment_date,
            "comment": row.comment,
            "mentor_id": row.mentor_id,
            "saved_by": saver_id,
            "saved_by_name": users.get(saver_id, f"User #{saver_id}") if saver_id else None,
            "scored_at": row.scored_at,
            "updated_at": row.updated_at,
        }

    return compute_intern_score_summary(
        intern_id=intern_id,
        intern_name=intern_name,
        subtopics=subtopic_dicts,
        latest_subtopic_scores=latest_subtopic,
        latest_subject_scores=latest_subject,
    )


def get_intern_score_summary(
    db: Session,
    *,
    requesting_user: User,
    intern_id: int,
) -> dict:
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    ensure_can_view_intern_scores(db, requesting_user, intern)
    summary = build_intern_score_summary(db, intern.id, intern.name, include_history=False)
    editable = list(
        get_editable_subjects_for_user(
            requesting_user.role,
            requesting_user.id,
            intern.mentor_id,
            intern.second_mentor_id,
        )
    )
    summary["editable_subjects"] = editable
    summary["slot_owners"] = _slot_owner_labels()
    return summary


def compute_cohort_score_aggregates(
    db: Session,
    *,
    interns: list,
    requesting_user: User | None = None,
) -> dict:
    """Single shared score aggregation pipeline feeding dashboard, ranking, intern detail, and scorecard."""
    summaries_by_intern: dict[int, dict] = {}
    for intern in interns:
        summaries_by_intern[intern.id] = build_intern_score_summary(
            db, intern.id, intern.name, include_history=False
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
    }


def get_ranking(
    db: Session,
    *,
    requesting_user: User | None = None,
    on_date: date | None = None,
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
        db, interns=active_interns, requesting_user=requesting_user
    )
    return agg["ranked"]


def get_score_weights(db: Session) -> dict[str, float]:
    defaults = dict(DEFAULT_SCORE_WEIGHTS)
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
    defaults = get_score_weights(db)
    cleaned: dict[str, float] = {}
    for subj in SUBJECTS:
        val = float(weights.get(subj, defaults.get(subj, 0.25)))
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
            raise ValueError("Role name cannot be empty.")
        entry = {subj: round(float(subj_weights.get(subj, 0.0)), 4) for subj in SUBJECTS}
        if any(v < 0 for v in entry.values()):
            raise ValueError(f"Weights for '{name_clean}' cannot be negative.")
        if sum(entry.values()) <= 0:
            raise ValueError(f"Weights for '{name_clean}' must sum to more than 0.")
        cleaned[name_clean] = entry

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
    summary = build_intern_score_summary(db, intern.id, intern.name, include_history=False)
    role_weights = get_role_fit_weights(db)
    return recommend_role_suitability(summary, role_weights=role_weights)


def get_batch_scoring_interns(
    db: Session,
    *,
    requesting_user: User,
    batch_id: int | None = None,
    pending_only: bool = False,
    exited_only: bool = False,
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

    all_i = intern_repo.list_interns(include_inactive=True)
    interns = (
        [i for i in all_i if is_exited_status(i.status)]
        if exited_only
        else [i for i in all_i if not is_exited_status(i.status)]
    )
    permitted = get_permitted_intern_ids(db, requesting_user)
    if permitted is not None:
        interns = [i for i in interns if i.id in permitted]
    if selected_batch is not None:
        interns = [i for i in interns if i.batch_id == selected_batch.id]
    if requesting_user.role == "mentor":
        interns = [i for i in interns if i.status in {"selected", "active"}]

    batch_names = {b.id: b.name for b in batches}
    repo = ScoringRepository(db)
    subj_scores = repo.list_subject_scores()
    subtopic_scores = repo.list_subtopic_scores()

    latest_ts_by_intern: dict[int, object] = {}
    for row in [*subj_scores, *subtopic_scores]:
        prev = latest_ts_by_intern.get(row.intern_id)
        if prev is None or row.updated_at > prev:
            latest_ts_by_intern[row.intern_id] = row.updated_at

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

    interns = [i for i in intern_repo.list_interns(include_inactive=True) if not is_exited_status(i.status)]
    if selected_batch is not None:
        interns = [i for i in interns if i.batch_id == selected_batch.id]

    batch_names = {b.id: b.name for b in batches}
    weights = get_score_weights(db)
    role_weights = get_role_fit_weights(db)
    agg = compute_cohort_score_aggregates(db, interns=interns, requesting_user=requesting_user)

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
        suitability = recommend_role_suitability(r, role_weights=role_weights)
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
                "data_fundamentals": subj_map.get("Data Fundamentals"),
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
