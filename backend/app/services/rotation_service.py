from collections import Counter
from datetime import date, timedelta
import random

from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import today_in_tz
from app.domain.rotation import (
    RotationInfeasibleError,
    compute_balanced_rotation,
    validate_and_warn_assignments,
)
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.repositories.rotation_repo import RotationRepository
from app.repositories.user_repo import UserRepository
from app.services.access_control import is_head_or_manager
from app.services.exceptions import AuthorizationError, NotFoundError, assert_intern_not_exited


def _resolve_period(
    db: Session,
    *,
    cohort_batch_id: int | None,
    period_start: date | None,
    period_end: date | None,
) -> tuple[date, date]:
    if period_start is not None and period_end is not None:
        if period_end < period_start:
            raise ValueError("period_end must be on or after period_start.")
        return period_start, period_end

    if cohort_batch_id is not None:
        batch = InternRepository(db).get_batch_by_id(cohort_batch_id)
        if batch is None:
            raise NotFoundError(f"Batch {cohort_batch_id} not found.")
        start = period_start or batch.start_date
        end = period_end or batch.end_date or (start + timedelta(days=90))
        return start, end

    start = period_start or today_in_tz(settings.app_timezone)
    end = period_end or (start + timedelta(days=90))
    return start, end


def _mentors_for_rotation(
    db: Session,
    *,
    cohort_batch_id: int | None,
    eligible_mentor_ids: list[int] | None,
) -> list:
    mentors = UserRepository(db).list_active_mentors()
    if eligible_mentor_ids is not None:
        allowed_set = set(eligible_mentor_ids)
        return [m for m in mentors if m.id in allowed_set]
    if cohort_batch_id is not None:
        linked_ids = set(InternRepository(db).get_batch_mentor_ids(cohort_batch_id))
        if linked_ids:
            return [m for m in mentors if m.id in linked_ids]
    return mentors


def preview_rotation(
    db: Session,
    *,
    phase: int,
    cohort_batch_id: int | None = None,
    period_start: date | None = None,
    period_end: date | None = None,
    eligible_mentor_ids: list[int] | None = None,
    shuffle_seed: int | None = None,
) -> dict:
    p_start, p_end = _resolve_period(
        db,
        cohort_batch_id=cohort_batch_id,
        period_start=period_start,
        period_end=period_end,
    )

    interns = InternRepository(db).list_active_in_period(
        p_start, p_end, batch_id=cohort_batch_id
    )
    mentors = _mentors_for_rotation(
        db, cohort_batch_id=cohort_batch_id, eligible_mentor_ids=eligible_mentor_ids
    )
    prior_map = RotationRepository(db).get_prior_mentor_map(exclude_phase=phase)
    all_users = {u.id: u.name for u in UserRepository(db).list_users(include_inactive=True)}

    intern_by_id = {i.id: i for i in interns}
    mentor_by_id = {m.id: m for m in mentors}

    # Phase 1 hides previous-mentor constraints; Phase 2+ strictly forbids repeating
    # any mentor the intern has previously had (from history or current primary/secondary).
    if phase > 1:
        prior_map = RotationRepository(db).get_prior_mentor_map(exclude_phase=None)
        effective_exclusions: dict[int, set[int]] = {}
        for i in interns:
            excl = set(prior_map.get(i.id, set()))
            if i.mentor_id is not None:
                excl.add(i.mentor_id)
            if i.second_mentor_id is not None:
                excl.add(i.second_mentor_id)
            effective_exclusions[i.id] = excl
    else:
        prior_map = {}
        effective_exclusions = {}

    mentor_id_set = {m.id for m in mentors}
    if phase > 1:
        for i in interns:
            if mentor_id_set and not (mentor_id_set - effective_exclusions.get(i.id, set())):
                raise RotationInfeasibleError(
                    f"No eligible mentor left for {i.name}: every active mentor in this batch has already mentored them."
                )

    seed = shuffle_seed if shuffle_seed is not None else random.SystemRandom().randint(1, 2_147_483_647)
    try:
        pairs = compute_balanced_rotation(
            intern_ids=[i.id for i in interns],
            mentor_ids=[m.id for m in mentors],
            excluded_mentor_by_intern=effective_exclusions,
            rng=random.Random(seed),
        )
    except RotationInfeasibleError as exc:
        if phase > 1:
            raise RotationInfeasibleError(
                f"Cannot generate Phase {phase} shuffle without repeating a mentor an intern has had before. Add or assign another active mentor to this batch."
            ) from exc
        raise

    loads = Counter(mid for _, mid in pairs)
    preview_items = []
    for iid, mid in pairs:
        if phase == 1:
            prior_ids = []
            prev_mid = None
            prev_name = None
            no_repeat = True
        else:
            prior_ids = sorted(effective_exclusions.get(iid, set()))
            prev_mid = intern_by_id[iid].mentor_id or (prior_ids[-1] if prior_ids else None)
            prev_name = all_users.get(prev_mid) if prev_mid else None
            no_repeat = mid not in effective_exclusions.get(iid, set())
        preview_items.append(
            {
                "intern_id": iid,
                "intern_name": intern_by_id[iid].name,
                "intern_code": intern_by_id[iid].intern_code,
                "mentor_id": mid,
                "mentor_name": mentor_by_id[mid].name,
                "previous_mentor_id": prev_mid,
                "previous_mentor_name": prev_name,
                "no_repeated_mentor": no_repeat,
                "source": "shuffled",
                "prior_mentor_ids": prior_ids,
            }
        )
    mentor_loads = [
        {
            "mentor_id": m.id,
            "mentor_name": m.name,
            "intern_count": loads.get(m.id, 0),
        }
        for m in mentors
    ]

    return {
        "phase": phase,
        "cohort_batch_id": cohort_batch_id,
        "period_start": p_start,
        "period_end": p_end,
        "shuffle_seed": seed,
        "assignments": preview_items,
        "mentor_loads": mentor_loads,
        "warnings": [],
    }


def approve_rotation(
    db: Session,
    *,
    created_by: int,
    phase: int,
    cohort_batch_id: int | None = None,
    period_start: date | None = None,
    period_end: date | None = None,
    assignments: list[dict],
    shuffle_seed: int | None = None,
) -> dict:
    p_start, p_end = _resolve_period(
        db,
        cohort_batch_id=cohort_batch_id,
        period_start=period_start,
        period_end=period_end,
    )

    intern_repo = InternRepository(db)
    interns = intern_repo.list_active_in_period(p_start, p_end, batch_id=cohort_batch_id)
    mentors = UserRepository(db).list_active_mentors()
    prior_map = (
        RotationRepository(db).get_prior_mentor_map(exclude_phase=None) if phase > 1 else {}
    )
    intern_by_id = {i.id: i for i in interns}
    pairs = [(a["intern_id"], a["mentor_id"]) for a in assignments]
    if phase > 1:
        for iid, mid in pairs:
            intern_obj = intern_by_id.get(iid)
            excluded = set(prior_map.get(iid, set()))
            if intern_obj is not None:
                if intern_obj.mentor_id is not None:
                    excluded.add(intern_obj.mentor_id)
                if intern_obj.second_mentor_id is not None:
                    excluded.add(intern_obj.second_mentor_id)
            if mid in excluded:
                raise RotationInfeasibleError(
                    f"Cannot assign Mentor #{mid} to {intern_obj.name if intern_obj else f'Intern #{iid}'} in Phase {phase}: they have already had this mentor before."
                )

    active_intern_ids = {i.id for i in interns}
    active_mentor_ids = {m.id for m in mentors}

    warnings = validate_and_warn_assignments(
        pairs,
        active_intern_ids=active_intern_ids,
        active_mentor_ids=active_mentor_ids,
        excluded_mentor_by_intern=prior_map,
    )

    # Use confirmation date as the effective allocation date when no explicit start was given
    rot_repo = RotationRepository(db)
    batch = rot_repo.create_batch_with_assignments(
        phase=phase,
        cohort_batch_id=cohort_batch_id,
        period_start=p_start,
        period_end=p_end,
        created_by=created_by,
        confirmed_by=created_by,
        assignments=assignments,
        shuffle_seed=shuffle_seed,
        commit=False,
    )
    head_user = UserRepository(db).get_by_id(created_by)
    target_slot = "primary" if phase == 1 else "secondary"
    for item in assignments:
        intern = intern_repo.get_by_id(item["intern_id"])
        if intern is not None:
            update_intern_mentor_slot(
                db,
                intern_id=intern.id,
                slot=target_slot,
                mentor_id=item["mentor_id"],
                actor=head_user,
                record_history=False,
                commit=False,
            )

    db.commit()
    db.refresh(batch)

    lc = LifecycleRepository(db)
    lc.add_activity(
        actor_id=created_by,
        action="rotation_approved",
        summary=f"Confirmed Mentor Allocation Batch #{batch.id} (Phase {phase}, {len(assignments)} interns).",
    )
    lc.add_audit_log(
        actor_id=created_by,
        actor_email=head_user.email if head_user else "",
        entity_type="rotation_batch",
        entity_id=str(batch.id),
        action="confirmed",
        details=f"Phase {phase}, cohort_batch_id={cohort_batch_id}, count={len(assignments)}, seed={shuffle_seed}",
    )
    return _format_batch(db, batch, warnings=warnings)


def update_intern_mentor_slot(
    db: Session,
    *,
    intern_id: int,
    slot: str,
    mentor_id: int | None,
    actor: User | None,
    note: str = "",
    record_history: bool = True,
    commit: bool = True,
) -> dict:
    """Shared transactional service updating an intern's primary or secondary mentor slot.

    Validates mentor is active with role='mentor', forbids the same user in both slots,
    preserves all existing scores, appends mentor allocation history when requested,
    and writes an audit log entry capturing old -> new mentor.
    """
    if slot not in {"primary", "secondary"}:
        raise ValueError("Mentor slot must be 'primary' or 'secondary'.")

    intern_repo = InternRepository(db)
    intern = intern_repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    assert_intern_not_exited(intern)

    user_repo = UserRepository(db)
    new_mentor_user: User | None = None
    if mentor_id is not None:
        new_mentor_user = user_repo.get_by_id(mentor_id)
        if new_mentor_user is None or not new_mentor_user.is_active:
            raise NotFoundError(f"Active mentor {mentor_id} not found.")
        if new_mentor_user.role != "mentor":
            raise ValueError("Selected user must have the mentor role.")

    other_mentor_id = intern.second_mentor_id if slot == "primary" else intern.mentor_id
    if mentor_id is not None and other_mentor_id is not None and mentor_id == other_mentor_id:
        raise ValueError("First mentor and second mentor must be different.")

    old_mentor_id = intern.mentor_id if slot == "primary" else intern.second_mentor_id
    old_mentor = user_repo.get_by_id(old_mentor_id) if old_mentor_id else None

    if slot == "primary":
        intern.mentor_id = mentor_id
    else:
        intern.second_mentor_id = mentor_id

    if record_history and old_mentor_id != mentor_id:
        change_date = today_in_tz(settings.app_timezone)
        cb = intern_repo.get_batch_by_id(intern.batch_id) if intern.batch_id else None
        initial_start = cb.start_date if cb else intern.start_date
        default_end = intern.end_date or (
            cb.end_date if cb and cb.end_date else change_date + timedelta(days=90)
        )
        rot_repo = RotationRepository(db)

        if old_mentor_id is not None:
            closed = rot_repo.close_active_assignments_for_slot(
                intern_id=intern.id,
                mentor_role=slot,
                mentor_id=old_mentor_id,
                end_date=change_date,
            )
            if closed == 0:
                hist_start = min(initial_start, change_date)
                rot_repo.create_batch_with_assignments(
                    phase=1 if slot == "primary" else 2,
                    cohort_batch_id=intern.batch_id,
                    period_start=hist_start,
                    period_end=max(hist_start, change_date),
                    created_by=actor.id if actor else old_mentor_id,
                    confirmed_by=actor.id if actor else old_mentor_id,
                    assignments=[
                        {
                            "intern_id": intern.id,
                            "mentor_id": old_mentor_id,
                            "mentor_role": slot,
                            "source": "assigned",
                            "period_start": hist_start,
                            "period_end": max(hist_start, change_date),
                        }
                    ],
                    commit=False,
                )

        if mentor_id is not None:
            new_end = max(change_date, default_end)
            rot_repo.create_batch_with_assignments(
                phase=1 if slot == "primary" else 2,
                cohort_batch_id=intern.batch_id,
                period_start=change_date,
                period_end=new_end,
                created_by=actor.id if actor else mentor_id,
                confirmed_by=actor.id if actor else mentor_id,
                assignments=[
                    {
                        "intern_id": intern.id,
                        "mentor_id": mentor_id,
                        "mentor_role": slot,
                        "source": "edited",
                        "period_start": change_date,
                        "period_end": new_end,
                    }
                ],
                commit=False,
            )

    old_label = f"{old_mentor.name} (#{old_mentor.id})" if old_mentor else "Unassigned"
    new_label = f"{new_mentor_user.name} (#{new_mentor_user.id})" if new_mentor_user else "Unassigned"
    note_suffix = f" · Note: {note.strip()}" if note.strip() else ""
    lc = LifecycleRepository(db)
    if old_mentor_id != mentor_id:
        lc.add_activity(
            intern_id=intern.id,
            actor_id=actor.id if actor else None,
            action="mentor_changed",
            summary=f"Changed {slot} mentor from {old_label} to {new_label}.{note_suffix}",
        )
        if actor:
            lc.add_audit_log(
                actor_id=actor.id,
                actor_email=actor.email,
                entity_type="intern",
                entity_id=str(intern.id),
                action="mentor_changed",
                details=f"slot={slot}, old={old_label}, new={new_label}{note_suffix}",
            )

    if commit:
        db.commit()
        db.refresh(intern)

    return {
        "intern_id": intern.id,
        "slot": slot,
        "old_mentor_id": old_mentor_id,
        "mentor_id": intern.mentor_id,
        "second_mentor_id": intern.second_mentor_id,
    }


def assign_intern_mentors(
    db: Session,
    *,
    intern_id: int,
    mentor_id: int | None,
    second_mentor_id: int | None = None,
    phase: int = 1,
    actor: User,
) -> dict:
    """Directly allocate or update primary and optional second mentor for a single intern."""
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can allocate mentors.")
    intern_repo = InternRepository(db)
    intern = intern_repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")

    user_repo = UserRepository(db)
    for mid in (mentor_id, second_mentor_id):
        if mid is not None:
            m = user_repo.get_by_id(mid)
            if m is None or not m.is_active:
                raise NotFoundError(f"Active mentor {mid} not found.")
    if mentor_id is not None and second_mentor_id is not None and mentor_id == second_mentor_id:
        raise ValueError("First mentor and second mentor must be different.")

    intern_repo.update(intern, mentor_id=mentor_id, second_mentor_id=second_mentor_id)

    # Record confirmation in rotation history if at least primary mentor is assigned
    if mentor_id is not None:
        batch_start = today_in_tz(settings.app_timezone)
        if intern.batch_id:
            cb = intern_repo.get_batch_by_id(intern.batch_id)
            if cb:
                batch_start = cb.start_date
        entries = [
            {
                "intern_id": intern.id,
                "mentor_id": mentor_id,
                "mentor_role": "primary",
                "source": "edited",
            }
        ]
        if second_mentor_id is not None:
            entries.append(
                {
                    "intern_id": intern.id,
                    "mentor_id": second_mentor_id,
                    "mentor_role": "secondary",
                    "source": "edited",
                }
            )
        RotationRepository(db).create_batch_with_assignments(
            phase=phase,
            cohort_batch_id=intern.batch_id,
            period_start=batch_start,
            period_end=intern.end_date or (batch_start + timedelta(days=90)),
            created_by=actor.id,
            confirmed_by=actor.id,
            assignments=entries,
        )

    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="intern",
        entity_id=str(intern.id),
        action="mentor_assigned",
        details=f"mentor_id={mentor_id}, second_mentor_id={second_mentor_id}",
    )
    return {
        "intern_id": intern.id,
        "mentor_id": intern.mentor_id,
        "second_mentor_id": intern.second_mentor_id,
    }


def list_batches(db: Session, *, cohort_batch_id: int | None = None) -> list[dict]:
    batches = RotationRepository(db).list_batches(cohort_batch_id=cohort_batch_id)
    return [_format_batch(db, b, warnings=[]) for b in batches]


def get_batch_hierarchy(db: Session) -> list[dict]:
    """Return batch-wise Mentor -> Interns tree hierarchy (accessible to Head and Mentors)."""
    intern_repo = InternRepository(db)
    cohort_batches = intern_repo.list_batches(include_inactive=True)
    all_interns = intern_repo.list_interns(include_inactive=False)
    mentors = UserRepository(db).list_active_mentors()
    users = {u.id: u.name for u in UserRepository(db).list_users(include_inactive=True)}
    rot_batches = RotationRepository(db).list_batches()
    latest_primary = RotationRepository(db).get_latest_assignments_map()

    def build_for_group(batch_id: int | None, batch_name: str, group_interns: list) -> dict:
        matching_rot = next((rb for rb in rot_batches if rb.cohort_batch_id == batch_id), None)
        if matching_rot is None and batch_id is None and rot_batches:
            matching_rot = rot_batches[0]

        mentor_buckets: dict[int, list[dict]] = {m.id: [] for m in mentors}
        unassigned: list[dict] = []

        for intern in group_interns:
            assign = latest_primary.get(intern.id)
            eff_mentor_id = intern.mentor_id
            node = {
                "intern_id": intern.id,
                "intern_code": intern.intern_code,
                "intern_name": intern.name,
                "status": intern.status,
                "phase": assign.phase if assign else None,
                "source": assign.source if assign else None,
            }
            if eff_mentor_id and eff_mentor_id in mentor_buckets:
                mentor_buckets[eff_mentor_id].append(node)
            else:
                unassigned.append(node)
            if (
                intern.second_mentor_id
                and intern.second_mentor_id in mentor_buckets
                and intern.second_mentor_id != eff_mentor_id
            ):
                mentor_buckets[intern.second_mentor_id].append(
                    {**node, "source": "second_mentor"}
                )

        return {
            "batch_id": batch_id,
            "batch_name": batch_name,
            "confirmed_at": matching_rot.confirmed_at if matching_rot else None,
            "confirmed_by_name": (
                users.get(matching_rot.confirmed_by)
                if matching_rot and matching_rot.confirmed_by
                else None
            ),
            "mentors": [
                {
                    "mentor_id": m.id,
                    "mentor_name": m.name,
                    "mentor_email": m.email,
                    "interns": mentor_buckets[m.id],
                }
                for m in mentors
            ],
            "unassigned_interns": unassigned,
        }

    trees: list[dict] = []
    for cb in cohort_batches:
        group = [i for i in all_interns if i.batch_id == cb.id]
        trees.append(build_for_group(cb.id, cb.name, group))

    unbatched = [i for i in all_interns if i.batch_id is None]
    if unbatched or not trees:
        trees.append(
            build_for_group(
                None,
                "2026 Batch" if not trees else "Unassigned Batch",
                unbatched,
            )
        )
    return trees


def get_unassigned_status(db: Session, *, batch_id: int | None = None) -> dict:
    intern_repo = InternRepository(db)
    rot_repo = RotationRepository(db)
    rot_batches = rot_repo.list_batches(cohort_batch_id=batch_id)
    interns = [
        i
        for i in intern_repo.list_interns(include_inactive=False)
        if i.status in {"selected", "active"} and (batch_id is None or i.batch_id == batch_id)
    ]
    unassigned = [
        {"id": i.id, "intern_code": i.intern_code, "name": i.name}
        for i in interns
        if i.mentor_id is None
    ]
    return {
        "batch_id": batch_id,
        "has_existing_shuffle": len(rot_batches) > 0,
        "unassigned_count": len(unassigned),
        "unassigned_interns": unassigned,
    }


def _format_batch(db: Session, batch, *, warnings: list[str]) -> dict:
    intern_repo = InternRepository(db)
    interns = {i.id: i for i in intern_repo.list_interns(include_inactive=True)}
    batches = {b.id: b.name for b in intern_repo.list_batches(include_inactive=True)}
    users = {u.id: u.name for u in UserRepository(db).list_users(include_inactive=True)}
    return {
        "id": batch.id,
        "phase": batch.phase,
        "cohort_batch_id": batch.cohort_batch_id,
        "cohort_batch_name": batches.get(batch.cohort_batch_id) if batch.cohort_batch_id else None,
        "period_start": batch.period_start,
        "period_end": batch.period_end,
        "created_by": batch.created_by,
        "confirmed_by_name": users.get(batch.confirmed_by) if batch.confirmed_by else None,
        "confirmed_at": batch.confirmed_at,
        "shuffle_seed": getattr(batch, "shuffle_seed", None),
        "created_at": batch.created_at,
        "assignments": [
            {
                "id": a.id,
                "intern_id": a.intern_id,
                "intern_name": interns[a.intern_id].name if a.intern_id in interns else f"Intern #{a.intern_id}",
                "intern_code": interns[a.intern_id].intern_code if a.intern_id in interns else None,
                "mentor_id": a.mentor_id,
                "mentor_name": users.get(a.mentor_id, f"Mentor #{a.mentor_id}"),
                "phase": a.phase,
                "source": a.source,
            }
            for a in batch.assignments
        ],
        "warnings": warnings,
    }


__all__ = [
    "RotationInfeasibleError",
    "approve_rotation",
    "assign_intern_mentors",
    "get_batch_hierarchy",
    "get_unassigned_status",
    "list_batches",
    "preview_rotation",
]
