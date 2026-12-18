import csv
from datetime import date
from io import StringIO
import math

from sqlalchemy.orm import Session

from app.domain.leave import compute_intern_attendance_stats
from app.domain.lifecycle import (
    validate_department_allocation,
    validate_intern_dates_and_status,
    validate_status,
    validate_status_transition,
)
from app.models.intern import Intern
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.leave_repo import LeaveRepository, WfhRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.repositories.rotation_repo import RotationRepository
from app.repositories.user_repo import UserRepository
from app.services.access_control import (
    ensure_can_add_intern_note,
    ensure_can_view_intern,
    get_permitted_intern_ids,
    is_head_or_manager,
)
from app.services.exceptions import AuthorizationError, ConflictError, NotFoundError
from app.services.scoring_service import get_intern_score_summary


# --- Users ---
def list_users(db: Session, *, include_inactive: bool = True, role: str | None = None) -> list[User]:
    return UserRepository(db).list_users(include_inactive=include_inactive, role=role)


def list_mentors_with_interns(db: Session, *, requesting_user: User) -> list[dict]:
    """Return active mentors along with the names of interns assigned to them."""
    mentors = UserRepository(db).list_active_mentors()
    interns = InternRepository(db).list_interns(include_inactive=False)
    permitted = get_permitted_intern_ids(db, requesting_user)
    if permitted is not None:
        interns = [i for i in interns if i.id in permitted]

    by_mentor: dict[int, list[dict]] = {m.id: [] for m in mentors}
    for i in interns:
        if i.mentor_id and i.mentor_id in by_mentor:
            by_mentor[i.mentor_id].append({"id": i.id, "name": i.name, "intern_code": i.intern_code})
        if i.second_mentor_id and i.second_mentor_id in by_mentor and i.second_mentor_id != i.mentor_id:
            by_mentor[i.second_mentor_id].append({"id": i.id, "name": i.name, "intern_code": i.intern_code})

    return [
        {
            "id": m.id,
            "name": m.name,
            "email": m.email,
            "interns": by_mentor.get(m.id, []),
        }
        for m in mentors
    ]


def create_user(
    db: Session,
    *,
    email: str,
    name: str,
    role: str,
    actor: User | None = None,
) -> User:
    repo = UserRepository(db)
    if repo.get_by_email(email) is not None:
        raise ConflictError(f"A user with email {email.strip().lower()} already exists.")
    user = repo.create(email=email, name=name, role=role)
    if actor is not None:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="user",
            entity_id=str(user.id),
            action="created",
            details=f"Added user {user.email} with role '{user.role}'",
        )
    return user


def update_user(
    db: Session,
    *,
    user_id: int,
    name: str | None = None,
    role: str | None = None,
    is_active: bool | None = None,
    actor: User | None = None,
) -> User:
    repo = UserRepository(db)
    user = repo.get_by_id(user_id)
    if user is None:
        raise NotFoundError(f"User {user_id} not found.")

    if user.role == "head" and ((is_active is False) or (role is not None and role != "head")):
        active_heads = [
            u for u in repo.list_users(include_inactive=False, role="head") if u.id != user.id
        ]
        if not active_heads:
            raise ConflictError("Cannot deactivate or demote the last active Intern Head.")

    updated = repo.update(user, name=name, role=role, is_active=is_active)
    if actor is not None:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="user",
            entity_id=str(user.id),
            action="updated",
            details=f"Updated user {updated.email} (role={updated.role}, active={updated.is_active})",
        )
    return updated


# --- Batches ---
def list_batches(db: Session, *, include_inactive: bool = True):
    return InternRepository(db).list_batches(include_inactive=include_inactive)


def create_batch(
    db: Session,
    *,
    name: str,
    programme_year: int,
    start_date: date,
    end_date: date | None = None,
    actor: User | None = None,
):
    repo = InternRepository(db)
    if repo.get_batch_by_name(name) is not None:
        raise ConflictError(f"Batch '{name.strip()}' already exists.")
    if end_date is not None and end_date < start_date:
        raise ValueError("Batch end date cannot be earlier than start date.")
    batch = repo.create_batch(
        name=name,
        programme_year=programme_year,
        start_date=start_date,
        end_date=end_date,
    )
    if actor:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="batch",
            entity_id=str(batch.id),
            action="created",
            details=f"Created batch {batch.name}",
        )
    return batch


def update_batch(db: Session, *, batch_id: int, actor: User | None = None, **fields):
    repo = InternRepository(db)
    batch = repo.get_batch_by_id(batch_id)
    if batch is None:
        raise NotFoundError(f"Batch {batch_id} not found.")
    eff_start = fields.get("start_date") or batch.start_date
    eff_end = fields.get("end_date") if fields.get("end_date") is not None else batch.end_date
    if eff_end is not None and eff_end < eff_start:
        raise ValueError("Batch end date cannot be earlier than start date.")
    updated = repo.update_batch(batch, **fields)
    if actor:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="batch",
            entity_id=str(batch.id),
            action="updated",
            details=f"Updated batch {updated.name}",
        )
    return updated


def _validate_links(
    db: Session,
    *,
    batch_id: int | None = None,
    mentor_id: int | None = None,
    second_mentor_id: int | None = None,
) -> None:
    if batch_id is not None and InternRepository(db).get_batch_by_id(batch_id) is None:
        raise NotFoundError(f"Batch {batch_id} not found.")
    for mid in (mentor_id, second_mentor_id):
        if mid is not None:
            mentor = UserRepository(db).get_by_id(mid)
            if mentor is None or not mentor.is_active:
                raise NotFoundError(f"Active mentor/supervisor {mid} not found.")
    if mentor_id is not None and second_mentor_id is not None and mentor_id == second_mentor_id:
        raise ValueError("First mentor and second mentor must be different people.")


def _enrich_interns(
    db: Session, interns: list[Intern], *, requesting_user: User | None = None
) -> list[dict]:
    intern_repo = InternRepository(db)
    batches = {b.id: b.name for b in intern_repo.list_batches(include_inactive=True)}
    users = {u.id: u.name for u in UserRepository(db).list_users(include_inactive=True)}
    rot_repo = RotationRepository(db)
    latest_primary = rot_repo.get_latest_assignments_map()
    latest_secondary = rot_repo.get_latest_secondary_assignments_map()

    can_see_dept_alloc = requesting_user is None or is_head_or_manager(requesting_user)

    enriched: list[dict] = []
    for i in interns:
        effective_mentor_id = i.mentor_id
        if effective_mentor_id is None and i.id in latest_primary:
            effective_mentor_id = latest_primary[i.id].mentor_id

        effective_second_id = i.second_mentor_id
        if effective_second_id is None and i.id in latest_secondary:
            effective_second_id = latest_secondary[i.id].mentor_id

        enriched.append(
            {
                "id": i.id,
                "intern_code": i.intern_code,
                "name": i.name,
                "email": i.email,
                "internship_title": i.internship_title,
                "status": i.status,
                "batch_id": i.batch_id,
                "batch_name": batches.get(i.batch_id) if i.batch_id else None,
                "department_allocation": i.department_allocation if can_see_dept_alloc else None,
                "mentor_id": effective_mentor_id,
                "mentor_name": users.get(effective_mentor_id) if effective_mentor_id else None,
                "second_mentor_id": effective_second_id,
                "second_mentor_name": users.get(effective_second_id) if effective_second_id else None,
                "start_date": i.start_date,
                "end_date": i.end_date,
                "notes": i.notes,
                "is_active": i.is_active,
                "created_at": i.created_at,
            }
        )
    return enriched


def list_interns_for_user(
    db: Session,
    *,
    requesting_user: User,
    include_inactive: bool = True,
) -> list[dict]:
    all_interns = InternRepository(db).list_interns(include_inactive=include_inactive)
    permitted = get_permitted_intern_ids(db, requesting_user)
    if permitted is not None:
        all_interns = [i for i in all_interns if i.id in permitted]
    return _enrich_interns(db, all_interns, requesting_user=requesting_user)


def search_interns_for_user(
    db: Session,
    *,
    requesting_user: User,
    search: str = "",
    batch_id: int | None = None,
    mentor_id: int | None = None,
    status: str | None = None,
    include_inactive: bool = True,
    sort_by: str = "name",
    sort_dir: str = "asc",
    page: int = 1,
    page_size: int = 20,
) -> dict:
    permitted = get_permitted_intern_ids(db, requesting_user)

    items, total = InternRepository(db).search_interns(
        search=search,
        batch_id=batch_id,
        mentor_id=mentor_id,
        status=status,
        include_inactive=include_inactive,
        sort_by=sort_by,
        sort_dir=sort_dir,
        page=page,
        page_size=page_size,
        allowed_intern_ids=permitted,
    )
    pages = max(1, math.ceil(total / page_size)) if total else 1
    return {
        "items": _enrich_interns(db, items, requesting_user=requesting_user),
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": pages,
    }


def create_intern(
    db: Session,
    *,
    name: str,
    email: str,
    start_date: date,
    end_date: date | None = None,
    intern_code: str | None = None,
    internship_title: str = "Data & Analytics Intern",
    status: str = "active",
    batch_id: int | None = None,
    department_allocation: str | None = None,
    mentor_id: int | None = None,
    second_mentor_id: int | None = None,
    notes: str = "",
    actor: User | None = None,
) -> dict:
    cleaned_status = validate_status(status)
    validate_intern_dates_and_status(
        start_date=start_date, end_date=end_date, status=cleaned_status
    )
    cleaned_alloc = validate_department_allocation(department_allocation)
    if cleaned_alloc is not None and actor is not None and not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can set department allocation.")

    repo = InternRepository(db)
    if repo.get_by_email(email) is not None:
        raise ConflictError(f"An intern with email {email.strip().lower()} already exists.")
    if intern_code and repo.get_by_code(intern_code) is not None:
        raise ConflictError(f"Intern code '{intern_code.strip().upper()}' already exists.")

    _validate_links(
        db,
        batch_id=batch_id,
        mentor_id=mentor_id,
        second_mentor_id=second_mentor_id,
    )

    intern = repo.create(
        name=name,
        email=email,
        start_date=start_date,
        end_date=end_date,
        intern_code=intern_code,
        internship_title=internship_title,
        status=cleaned_status,
        batch_id=batch_id,
        department_allocation=cleaned_alloc,
        mentor_id=mentor_id,
        second_mentor_id=second_mentor_id,
        notes=notes,
        is_active=cleaned_status not in {"withdrawn", "terminated"},
    )

    lc = LifecycleRepository(db)
    lc.add_status_history(
        intern_id=intern.id,
        from_status=None,
        to_status=intern.status,
        reason="Initial internship record created",
        changed_by=actor.id if actor else None,
    )
    lc.add_activity(
        intern_id=intern.id,
        actor_id=actor.id if actor else None,
        action="intern_created",
        summary=f"Created intern {intern.name} ({intern.intern_code}) with status '{intern.status}'.",
    )
    if actor:
        lc.add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="intern",
            entity_id=str(intern.id),
            action="created",
            details=f"Created intern {intern.name} ({intern.intern_code})",
        )
    return _enrich_interns(db, [intern], requesting_user=actor)[0]


def update_intern(
    db: Session,
    *,
    intern_id: int,
    name: str | None = None,
    email: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    clear_end_date: bool = False,
    intern_code: str | None = None,
    internship_title: str | None = None,
    batch_id: int | None = None,
    clear_batch_id: bool = False,
    department_allocation: str | None = None,
    clear_department_allocation: bool = False,
    mentor_id: int | None = None,
    clear_mentor_id: bool = False,
    second_mentor_id: int | None = None,
    clear_second_mentor_id: bool = False,
    notes: str | None = None,
    is_active: bool | None = None,
    actor: User | None = None,
) -> dict:
    repo = InternRepository(db)
    intern = repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")

    if (department_allocation is not None or clear_department_allocation) and (
        actor is None or not is_head_or_manager(actor)
    ):
        raise AuthorizationError("Only the Intern Head or Manager can modify department allocation.")

    if email is not None:
        existing = repo.get_by_email(email)
        if existing is not None and existing.id != intern.id:
            raise ConflictError(f"An intern with email {email.strip().lower()} already exists.")

    if intern_code is not None and intern_code.strip():
        existing_code = repo.get_by_code(intern_code)
        if existing_code is not None and existing_code.id != intern.id:
            raise ConflictError(f"Intern code '{intern_code.strip().upper()}' already exists.")

    effective_start = start_date if start_date is not None else intern.start_date
    effective_end = None if clear_end_date else (end_date if end_date is not None else intern.end_date)
    validate_intern_dates_and_status(
        start_date=effective_start, end_date=effective_end, status=intern.status
    )

    eff_batch = None if clear_batch_id else (batch_id if batch_id is not None else intern.batch_id)
    eff_alloc = (
        None
        if clear_department_allocation
        else (
            validate_department_allocation(department_allocation)
            if department_allocation is not None
            else intern.department_allocation
        )
    )
    eff_mentor = None if clear_mentor_id else (mentor_id if mentor_id is not None else intern.mentor_id)
    eff_second = (
        None
        if clear_second_mentor_id
        else (second_mentor_id if second_mentor_id is not None else intern.second_mentor_id)
    )
    _validate_links(
        db,
        batch_id=eff_batch,
        mentor_id=eff_mentor,
        second_mentor_id=eff_second,
    )

    updated = repo.update(
        intern,
        name=name,
        email=email,
        start_date=start_date,
        end_date=effective_end,
        intern_code=intern_code if intern_code else None,
        internship_title=internship_title,
        batch_id=eff_batch,
        department_allocation=eff_alloc,
        mentor_id=eff_mentor,
        second_mentor_id=eff_second,
        notes=notes,
        is_active=is_active,
    )

    lc = LifecycleRepository(db)
    lc.add_activity(
        intern_id=updated.id,
        actor_id=actor.id if actor else None,
        action="intern_updated",
        summary=f"Updated profile details for {updated.name}.",
    )
    if actor:
        lc.add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="intern",
            entity_id=str(updated.id),
            action="updated",
            details=f"Updated intern {updated.name} ({updated.intern_code})",
        )
    return _enrich_interns(db, [updated], requesting_user=actor)[0]


def update_department_allocation(
    db: Session,
    *,
    intern_id: int,
    department_allocation: str | None,
    actor: User,
) -> dict:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can allocate departments.")
    repo = InternRepository(db)
    intern = repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    cleaned = validate_department_allocation(department_allocation)
    updated = repo.update(intern, department_allocation=cleaned)
    lc = LifecycleRepository(db)
    lc.add_activity(
        intern_id=intern.id,
        actor_id=actor.id,
        action="department_allocated",
        summary=f"Allocated {intern.name} to {cleaned or 'Unassigned'}.",
    )
    lc.add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="intern",
        entity_id=str(intern.id),
        action="department_allocated",
        details=f"department_allocation={cleaned or 'none'}",
    )
    return _enrich_interns(db, [updated], requesting_user=actor)[0]


def transition_intern_status(
    db: Session,
    *,
    intern_id: int,
    new_status: str,
    reason: str = "",
    end_date: date | None = None,
    actor: User,
) -> dict:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can modify intern lifecycle status.")
    repo = InternRepository(db)
    intern = repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")

    target_status = validate_status(new_status)
    validate_status_transition(intern.status, target_status)

    effective_end = end_date if end_date is not None else intern.end_date
    if target_status in {"completed", "withdrawn", "terminated"} and effective_end is None:
        effective_end = date.today()
    validate_intern_dates_and_status(
        start_date=intern.start_date, end_date=effective_end, status=target_status
    )

    prev_status = intern.status
    new_active = False if target_status in {"withdrawn", "terminated"} else True
    updated = repo.update(
        intern,
        status=target_status,
        end_date=effective_end,
        is_active=new_active,
    )

    lc = LifecycleRepository(db)
    lc.add_status_history(
        intern_id=intern.id,
        from_status=prev_status,
        to_status=target_status,
        reason=reason,
        changed_by=actor.id,
    )
    lc.add_activity(
        intern_id=intern.id,
        actor_id=actor.id,
        action="status_changed",
        summary=f"Changed {intern.name} status from '{prev_status}' to '{target_status}'"
        + (f" ({reason})" if reason else "."),
    )
    lc.add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="intern",
        entity_id=str(intern.id),
        action="status_changed",
        details=f"{prev_status} -> {target_status}; reason={reason}",
    )
    return _enrich_interns(db, [updated], requesting_user=actor)[0]


# --- Attendance ---
def get_intern_attendance_summary(
    db: Session, *, requesting_user: User, intern_id: int
) -> dict:
    repo = InternRepository(db)
    intern = repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    ensure_can_view_intern(db, requesting_user, intern)

    users = {u.id: u.name for u in UserRepository(db).list_users(include_inactive=True)}
    recs = repo.list_attendance(intern_id=intern.id)
    leave_recs = LeaveRepository(db).list_records(intern_id=intern.id)
    wfh_recs = WfhRepository(db).list_records(intern_id=intern.id)
    stats = compute_intern_attendance_stats(recs, leave_recs, wfh_recs)
    return {
        **stats,
        "records": [
            {
                "id": r.id,
                "intern_id": r.intern_id,
                "date": r.date,
                "status": r.status,
                "notes": r.notes,
                "recorded_by_name": users.get(r.recorded_by, "System") if r.recorded_by else "System",
                "created_at": r.created_at,
            }
            for r in recs
        ],
    }


def record_intern_attendance(
    db: Session,
    *,
    intern_id: int,
    attendance_date: date,
    status: str,
    notes: str,
    actor: User,
) -> dict:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can record or modify attendance.")
    repo = InternRepository(db)
    intern = repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    rec = repo.upsert_attendance(
        intern_id=intern.id,
        attendance_date=attendance_date,
        status=status,
        notes=notes,
        recorded_by=actor.id,
    )
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="attendance",
        entity_id=str(rec.id),
        action="recorded",
        details=f"Intern {intern.name} ({attendance_date}): {status}",
    )
    return get_intern_attendance_summary(db, requesting_user=actor, intern_id=intern.id)


# --- Notes ---
def add_intern_note(
    db: Session,
    *,
    intern_id: int,
    content: str,
    actor: User,
) -> dict:
    repo = InternRepository(db)
    intern = repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    ensure_can_add_intern_note(db, actor, intern)
    note = repo.add_note(intern_id=intern.id, author_id=actor.id, content=content)
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="intern_note",
        entity_id=str(note.id),
        action="created",
        details=f"Added note on {intern.name}",
    )
    return {
        "id": note.id,
        "intern_id": note.intern_id,
        "author_name": actor.name,
        "content": note.content,
        "created_at": note.created_at,
    }


def get_intern_detail(db: Session, *, requesting_user: User, intern_id: int) -> dict:
    repo = InternRepository(db)
    intern = repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    ensure_can_view_intern(db, requesting_user, intern)

    enriched = _enrich_interns(db, [intern], requesting_user=requesting_user)[0]
    users = {u.id: u.name for u in UserRepository(db).list_users(include_inactive=True)}
    batches = {b.id: b.name for b in repo.list_batches(include_inactive=True)}
    lc = LifecycleRepository(db)
    history = [
        {
            "id": h.id,
            "from_status": h.from_status,
            "to_status": h.to_status,
            "reason": h.reason,
            "changed_by_name": users.get(h.changed_by, "System") if h.changed_by else "System",
            "changed_at": h.changed_at,
        }
        for h in lc.list_status_history(intern.id)
    ]
    mentor_hist_rows = RotationRepository(db).list_history_for_intern(intern.id)
    mentor_history = [
        {
            "batch_id": batch.id,
            "cohort_batch_name": batches.get(batch.cohort_batch_id) if batch.cohort_batch_id else None,
            "phase": assign.phase,
            "mentor_id": assign.mentor_id,
            "mentor_name": users.get(assign.mentor_id, f"Mentor #{assign.mentor_id}"),
            "mentor_role": assign.mentor_role,
            "source": assign.source,
            "period_start": batch.period_start,
            "period_end": batch.period_end,
            "confirmed_by_name": users.get(batch.confirmed_by) if batch.confirmed_by else None,
            "confirmed_at": batch.confirmed_at,
        }
        for assign, batch in mentor_hist_rows
    ]
    activities = [
        {
            "id": a.id,
            "intern_id": a.intern_id,
            "action": a.action,
            "summary": a.summary,
            "actor_name": users.get(a.actor_id, "System") if a.actor_id else "System",
            "created_at": a.created_at,
        }
        for a in lc.list_activities(intern_id=intern.id, limit=30)
    ]

    attendance = get_intern_attendance_summary(
        db, requesting_user=requesting_user, intern_id=intern.id
    )

    leave_rows = LeaveRepository(db).list_records(intern_id=intern.id)
    by_category: dict[str, float] = {}
    total_leave = 0.0
    leave_records_out = []
    for lr in leave_rows:
        days = float(lr.days)
        total_leave = round(total_leave + days, 2)
        by_category[lr.category] = round(by_category.get(lr.category, 0.0) + days, 2)
        leave_records_out.append(
            {
                "id": lr.id,
                "date": lr.date.isoformat(),
                "requested_date": lr.requested_date.isoformat() if lr.requested_date else None,
                "day_type": lr.day_type,
                "category": lr.category,
                "days": days,
                "approver": lr.approver,
                "reason": lr.reason,
                "comments": lr.comments,
            }
        )

    notes_list = (
        []
        if requesting_user.role == "intern"
        else [
            {
                "id": n.id,
                "intern_id": n.intern_id,
                "author_name": users.get(n.author_id, "Staff") if n.author_id else "Staff",
                "content": n.content,
                "created_at": n.created_at,
            }
            for n in repo.list_notes(intern.id)
        ]
    )

    overall_avg = None
    subtopic_avg = None
    try:
        score_sum = get_intern_score_summary(
            db, requesting_user=requesting_user, intern_id=intern.id
        )
        overall_avg = score_sum["overall_average"]
        subtopic_avg = score_sum["subtopic_average"]
    except Exception:
        pass

    return {
        "intern": enriched,
        "status_history": history,
        "mentor_history": mentor_history,
        "activities": activities,
        "attendance": attendance,
        "leave_summary": {
            "total_days": total_leave,
            "record_count": len(leave_records_out),
            "by_category": by_category,
        },
        "leave_records": leave_records_out,
        "notes_list": notes_list,
        "overall_score_average": overall_avg,
        "subtopic_score_average": subtopic_avg,
    }


def export_interns_csv(
    db: Session,
    *,
    requesting_user: User,
    batch_id: int | None = None,
    status: str | None = None,
) -> bytes:
    result = search_interns_for_user(
        db,
        requesting_user=requesting_user,
        batch_id=batch_id,
        status=status,
        include_inactive=True,
        page=1,
        page_size=1000,
    )
    is_head = is_head_or_manager(requesting_user)
    buf = StringIO()
    writer = csv.writer(buf)
    headers = [
        "Intern ID",
        "Name",
        "Email",
        "Batch",
        "Status",
        "First Mentor",
        "Second Mentor",
    ]
    if is_head:
        headers.append("Department Allocation")
    headers.extend(["Start Date", "End Date"])
    writer.writerow(headers)

    for row in result["items"]:
        line = [
            row["intern_code"] or "",
            row["name"],
            row["email"],
            row["batch_name"] or "",
            row["status"],
            row["mentor_name"] or "",
            row["second_mentor_name"] or "",
        ]
        if is_head:
            line.append(row["department_allocation"] or "")
        line.extend(
            [
                row["start_date"].isoformat(),
                row["end_date"].isoformat() if row["end_date"] else "",
            ]
        )
        writer.writerow(line)
    return buf.getvalue().encode("utf-8")
