import csv
from datetime import date, datetime, timezone
from io import StringIO
import math
import re

from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import get_public_holidays, today_in_tz
from app.domain.leave import compute_intern_attendance_stats, count_working_days_elapsed
from app.domain.lifecycle import (
    EXIT_INTERN_STATUSES,
    EXITED_STATUSES,
    MANDATORY_NOTE_EXIT_STATUSES,
    MIN_EXIT_REASON_LENGTH,
    is_exited_status,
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
from app.services.exceptions import (
    AuthorizationError,
    ConflictError,
    NotFoundError,
    assert_intern_not_exited,
)
from app.services.scoring_service import get_intern_score_summary


# --- Users ---
def _attach_user_batches(db: Session, users: list[User]) -> list[User]:
    repo = InternRepository(db)
    bmap = repo.list_mentor_batches_map()
    intern_year_by_email: dict[str, int] = {}
    if any(u.role == "intern" for u in users):
        batches_year = {b.id: b.programme_year for b in repo.list_batches(include_inactive=True)}
        for intern in repo.list_interns(include_inactive=True, include_exited=True):
            if intern.batch_id and intern.batch_id in batches_year:
                intern_year_by_email[intern.email.strip().lower()] = batches_year[intern.batch_id]
    for u in users:
        setattr(u, "batch_ids", bmap.get(u.id, []))
        setattr(
            u,
            "batch_year",
            intern_year_by_email.get(u.email.strip().lower()) if u.role == "intern" else None,
        )
    return users


def list_users(db: Session, *, include_inactive: bool = True, role: str | None = None) -> list[User]:
    users = UserRepository(db).list_users(include_inactive=include_inactive, role=role)
    return _attach_user_batches(db, users)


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
    batch_ids: list[int] | None = None,
    actor: User | None = None,
) -> User:
    repo = UserRepository(db)
    intern_repo = InternRepository(db)
    norm_email = email.strip().lower()
    if repo.get_by_email(norm_email) is not None or intern_repo.get_by_email(norm_email) is not None:
        raise ConflictError(f"A person with email {norm_email} already exists.")
    user = repo.create(email=norm_email, name=name, role=role)
    if role == "mentor" and batch_ids:
        intern_repo.set_mentor_batches(user.id, batch_ids)
    if actor is not None:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="user",
            entity_id=str(user.id),
            action="created",
            details=f"Added user {user.email} with role '{user.role}'",
        )
    return _attach_user_batches(db, [user])[0]


def list_assigned_interns_for_mentor(db: Session, *, user_id: int) -> list[dict]:
    """Return active/non-exited interns occupying either slot for a mentor user."""
    interns = InternRepository(db).list_interns(include_inactive=True)
    out: list[dict] = []
    for i in interns:
        if is_exited_status(i.status):
            continue
        if i.mentor_id == user_id:
            out.append(
                {
                    "intern_id": i.id,
                    "intern_code": i.intern_code,
                    "intern_name": i.name,
                    "slot": "primary",
                    "other_mentor_id": i.second_mentor_id,
                }
            )
        elif i.second_mentor_id == user_id:
            out.append(
                {
                    "intern_id": i.id,
                    "intern_code": i.intern_code,
                    "intern_name": i.name,
                    "slot": "secondary",
                    "other_mentor_id": i.mentor_id,
                }
            )
    return out


def list_exited_interns(
    db: Session,
    *,
    requesting_user: User,
    batch_id: int | None = None,
) -> list[dict]:
    """Return exited interns (resigned/terminated) with exit date and reason (data preserved)."""
    interns = InternRepository(db).list_interns(include_inactive=True)
    permitted = get_permitted_intern_ids(db, requesting_user)
    if permitted is not None:
        interns = [i for i in interns if i.id in permitted]
    if batch_id is not None:
        interns = [i for i in interns if i.batch_id == batch_id]
    exited = [i for i in interns if i.status in EXITED_STATUSES]
    return _enrich_interns(db, exited, requesting_user=requesting_user)


def update_user(
    db: Session,
    *,
    user_id: int,
    name: str | None = None,
    role: str | None = None,
    is_active: bool | None = None,
    batch_ids: list[int] | None = None,
    note: str = "",
    replacements: list[dict] | None = None,
    actor: User | None = None,
) -> User:
    repo = UserRepository(db)
    user = repo.get_by_id(user_id)
    if user is None:
        raise NotFoundError(f"User {user_id} not found.")

    if actor is not None and user.id == actor.id:
        if is_active is False:
            raise ConflictError("You cannot deactivate your own account.")
        if role is not None and role != user.role:
            raise ConflictError("You cannot demote or change your own role.")

    is_admin_now = user.role in {"head", "manager"}
    if is_admin_now and ((is_active is False) or (role is not None and role not in {"head", "manager"})):
        active_admins = [
            u
            for u in repo.list_users(include_inactive=False)
            if u.role in {"head", "manager"} and u.id != user.id
        ]
        if not active_admins:
            raise ConflictError("Cannot deactivate or demote the last active Manager / Intern Head.")

    if user.role == "head" and ((is_active is False) or (role is not None and role != "head")):
        active_heads = [
            u for u in repo.list_users(include_inactive=False, role="head") if u.id != user.id
        ]
        if not active_heads:
            raise ConflictError("Cannot deactivate or demote the last active Intern Head.")

    if user.role == "manager" and ((is_active is False) or (role is not None and role != "manager")):
        active_managers = [
            u for u in repo.list_users(include_inactive=False, role="manager") if u.id != user.id
        ]
        other_heads = [
            u for u in repo.list_users(include_inactive=False, role="head") if u.id != user.id
        ]
        if not active_managers and not other_heads:
            raise ConflictError("Cannot deactivate or demote the last active Manager / Intern Head.")

    update_fields: dict = {}
    if name is not None:
        update_fields["name"] = name
    if role is not None:
        update_fields["role"] = role
    if is_active is not None:
        update_fields["is_active"] = is_active
        if is_active is False and user.is_active:
            cleaned_note = note.strip()
            if not cleaned_note:
                raise ValueError("A mandatory note is required when deactivating a user.")
            if user.role == "mentor":
                assigned = list_assigned_interns_for_mentor(db, user_id=user.id)
                if assigned:
                    rep_map = {
                        (r["intern_id"], r["slot"]): r["replacement_mentor_id"]
                        for r in (replacements or [])
                    }
                    missing = [
                        a["intern_name"]
                        for a in assigned
                        if (a["intern_id"], a["slot"]) not in rep_map
                    ]
                    if missing:
                        raise ConflictError(
                            f"Assign a replacement mentor before deactivating {user.name}. "
                            f"Unassigned: {', '.join(missing[:5])}"
                        )
                    from app.services.rotation_service import update_intern_mentor_slot

                    for a in assigned:
                        new_mid = rep_map[(a["intern_id"], a["slot"])]
                        if new_mid == user.id:
                            raise ValueError("Replacement mentor cannot be the mentor being deactivated.")
                        update_intern_mentor_slot(
                            db,
                            intern_id=a["intern_id"],
                            slot=a["slot"],
                            mentor_id=new_mid,
                            actor=actor,
                            note=f"Replaced deactivated mentor {user.name}",
                            record_history=True,
                            commit=False,
                        )
            update_fields["deactivated_at"] = datetime.now(timezone.utc)
            update_fields["deactivation_note"] = cleaned_note
        elif is_active is True and not user.is_active:
            update_fields["deactivated_at"] = None

    prev_role = user.role
    prev_active = user.is_active
    updated = repo.update(user, **update_fields)
    if batch_ids is not None:
        InternRepository(db).set_mentor_batches(updated.id, batch_ids)

    if actor is not None:
        if prev_active and updated.is_active is False:
            action = "deactivated"
        elif not prev_active and updated.is_active is True:
            action = "reactivated"
        elif prev_role != updated.role:
            action = "role_changed"
        else:
            action = "updated"
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="user",
            entity_id=str(user.id),
            action=action,
            details=f"User {updated.email} (role={updated.role}, active={updated.is_active})"
            + (f"; note={note.strip()}" if note.strip() else ""),
        )
    return _attach_user_batches(db, [updated])[0]


# --- Batches ---
def _attach_batch_mentors(db: Session, batches: list):
    mmap = InternRepository(db).list_batch_mentors_map()
    for b in batches:
        setattr(b, "mentor_ids", mmap.get(b.id, []))
    return batches


def list_batches(db: Session, *, include_inactive: bool = True):
    batches = InternRepository(db).list_batches(include_inactive=include_inactive)
    return _attach_batch_mentors(db, batches)


def create_batch(
    db: Session,
    *,
    name: str,
    programme_year: int,
    start_date: date,
    end_date: date | None = None,
    is_current: bool = False,
    mentor_ids: list[int] | None = None,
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
        is_current=is_current,
        mentor_ids=mentor_ids,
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
    return _attach_batch_mentors(db, [batch])[0]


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
            details=f"Updated batch {updated.name} (start={updated.start_date}, current={updated.is_current})",
        )
    return _attach_batch_mentors(db, [updated])[0]


def create_person(
    db: Session,
    *,
    role: str,
    name: str,
    email: str,
    batch_id: int | None = None,
    batch_ids: list[int] | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    status: str = "selected",
    internship_title: str = "Data & Analytics Intern",
    actor: User,
) -> dict:
    """Unified Add Person workflow across Intern, Mentor, Manager, and Intern Head roles."""
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can add people.")
    if role == "intern":
        if batch_id is None:
            current_b = next(
                (b for b in InternRepository(db).list_batches(include_inactive=False) if b.is_current),
                None,
            )
            batch_id = current_b.id if current_b else None
        if batch_id is None:
            raise ValueError("A batch is required when creating an intern.")
        batch = InternRepository(db).get_batch_by_id(batch_id)
        if batch is None:
            raise NotFoundError(f"Batch {batch_id} not found.")
        eff_start = start_date or batch.start_date
        eff_end = end_date or batch.end_date or date(eff_start.year, 8, 31)
        intern = create_intern(
            db,
            name=name,
            email=email,
            start_date=eff_start,
            end_date=eff_end,
            internship_title=internship_title,
            status=status,
            batch_id=batch.id,
            actor=actor,
        )
        return {"kind": "intern", "record": intern}

    user = create_user(
        db,
        email=email,
        name=name,
        role=role,
        batch_ids=batch_ids if role == "mentor" else None,
        actor=actor,
    )
    return {
        "kind": "user",
        "record": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "is_active": user.is_active,
            "batch_ids": getattr(user, "batch_ids", []),
        },
    }


_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _parse_paste_rows(raw_text: str | None, rows: list[dict] | None) -> list[dict]:
    if rows is not None:
        return [
            {
                "name": str(r.get("name", "")).strip(),
                "email": str(r.get("email", "")).strip(),
                "role": str(r.get("role", "")).strip(),
                "batch": str(r.get("batch", "")).strip(),
            }
            for r in rows
        ]
    parsed: list[dict] = []
    for raw_line in (raw_text or "").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        sep = "\t" if "\t" in line else ","
        parts = [p.strip() for p in line.split(sep)]
        if len(parts) >= 2 and parts[0].lower() in {"name", "full name"} and parts[1].lower() == "email":
            continue
        parsed.append(
            {
                "name": parts[0] if len(parts) > 0 else "",
                "email": parts[1] if len(parts) > 1 else "",
                "role": parts[2] if len(parts) > 2 else "intern",
                "batch": parts[3] if len(parts) > 3 else "",
            }
        )
    return parsed


def preview_paste_people(
    db: Session,
    *,
    raw_text: str | None = None,
    rows: list[dict] | None = None,
    default_batch_id: int | None = None,
) -> dict:
    raw_rows = _parse_paste_rows(raw_text, rows)
    intern_repo = InternRepository(db)
    user_repo = UserRepository(db)
    batches = intern_repo.list_batches(include_inactive=True)
    batch_by_lower = {b.name.strip().lower(): b for b in batches}
    default_batch = (
        intern_repo.get_batch_by_id(default_batch_id)
        if default_batch_id
        else next((b for b in batches if getattr(b, "is_current", False)), None)
    )

    existing_emails = {
        u.email.strip().lower() for u in user_repo.list_users(include_inactive=True)
    } | {i.email.strip().lower() for i in intern_repo.list_interns(include_inactive=True)}

    seen_in_paste: set[str] = set()
    valid_rows: list[dict] = []
    error_rows: list[dict] = []

    for idx, item in enumerate(raw_rows, start=1):
        name = item["name"].strip()
        email = item["email"].strip().lower()
        role_raw = (item["role"] or "intern").strip().lower().replace("intern head", "head")
        batch_raw = item["batch"].strip()

        err: str | None = None
        if not name:
            err = "Name is required."
        elif not email or not _EMAIL_RE.match(email):
            err = "Invalid or missing email address."
        elif email in existing_emails:
            err = f"Email '{email}' already exists."
        elif email in seen_in_paste:
            err = f"Duplicate email '{email}' in pasted rows."
        elif role_raw not in {"intern", "mentor", "manager", "head"}:
            err = f"Invalid role '{item['role']}'. Use intern, mentor, manager, or head."

        resolved_batch = default_batch
        if not err and batch_raw:
            resolved_batch = batch_by_lower.get(batch_raw.lower())
            if resolved_batch is None:
                err = f"Batch '{batch_raw}' not found."
        elif not err and role_raw in {"intern", "mentor"} and resolved_batch is None:
            err = "Batch is required for intern or mentor."

        if err:
            error_rows.append({"row_number": idx, **item, "error": err})
        else:
            seen_in_paste.add(email)
            valid_rows.append(
                {
                    "row_number": idx,
                    "name": name,
                    "email": email,
                    "role": role_raw,
                    "batch_id": resolved_batch.id if resolved_batch else None,
                    "batch_name": resolved_batch.name if resolved_batch else "",
                }
            )

    return {
        "total_rows": len(raw_rows),
        "valid_rows": valid_rows,
        "error_rows": error_rows,
    }


def import_paste_people(
    db: Session,
    *,
    rows: list[dict],
    default_batch_id: int | None = None,
    actor: User,
) -> dict:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can bulk import people.")
    preview = preview_paste_people(db, rows=rows, default_batch_id=default_batch_id)
    created_items: list[dict] = []
    for vr in preview["valid_rows"]:
        res = create_person(
            db,
            role=vr["role"],
            name=vr["name"],
            email=vr["email"],
            batch_id=vr["batch_id"],
            batch_ids=[vr["batch_id"]] if vr["role"] == "mentor" and vr["batch_id"] else [],
            status="selected",
            actor=actor,
        )
        created_items.append({"name": vr["name"], "email": vr["email"], "role": vr["role"], "kind": res["kind"]})

    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="people_import",
        entity_id="paste_excel",
        action="imported",
        details=f"Imported {len(created_items)} valid row(s); {len(preview['error_rows'])} error row(s) skipped",
    )
    return {
        "imported_count": len(created_items),
        "skipped_count": len(preview["error_rows"]),
        "created_items": created_items,
        "errors": preview["error_rows"],
    }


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
                "exit_date": getattr(i, "exit_date", None),
                "exit_note": getattr(i, "exit_note", ""),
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
    include_exited: bool = False,
) -> list[dict]:
    all_interns = InternRepository(db).list_interns(
        include_inactive=include_inactive,
        include_exited=include_exited,
    )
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
    include_exited: bool = False,
    exited_only: bool = False,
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
        include_exited=include_exited,
        exited_only=exited_only,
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
    status: str = "selected",
    batch_id: int | None = None,
    department_allocation: str | None = None,
    mentor_id: int | None = None,
    second_mentor_id: int | None = None,
    notes: str = "",
    exit_date: date | None = None,
    exit_note: str = "",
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
    norm_email = email.strip().lower()
    if repo.get_by_email(norm_email) is not None:
        raise ConflictError(f"An intern with email {norm_email} already exists.")
    existing_user = UserRepository(db).get_by_email(norm_email)
    if existing_user is not None and existing_user.is_active:
        raise ConflictError(f"Email {norm_email} already belongs to an active staff user.")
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
        is_active=cleaned_status in {"selected", "active"},
        exit_date=exit_date,
        exit_note=exit_note,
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
    status: str | None = None,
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
    exit_date: date | None = None,
    exit_note: str | None = None,
    reason: str | None = None,
    actor: User | None = None,
) -> dict:
    repo = InternRepository(db)
    intern = repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    assert_intern_not_exited(intern)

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

    prev_status = intern.status
    target_status = validate_status(status) if status is not None else intern.status
    if target_status != prev_status:
        validate_status_transition(prev_status, target_status)

    effective_exit_date = exit_date
    effective_exit_note = (exit_note if exit_note is not None else reason) or ""
    if target_status in EXIT_INTERN_STATUSES and target_status != prev_status:
        effective_exit_date = effective_exit_date or end_date
        if effective_exit_date is None:
            raise ValueError(
                "An exit date is required when changing intern status to Completed, Resigned, or Terminated."
            )
        if target_status in MANDATORY_NOTE_EXIT_STATUSES and len(effective_exit_note.strip()) < MIN_EXIT_REASON_LENGTH:
            raise ValueError(
                f"A reason of at least {MIN_EXIT_REASON_LENGTH} characters is required for Resigned or Terminated status."
            )

    effective_start = start_date if start_date is not None else intern.start_date
    effective_end = None if clear_end_date else (end_date if end_date is not None else intern.end_date)
    validate_intern_dates_and_status(
        start_date=effective_start, end_date=effective_end, status=target_status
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

    eff_active = is_active if is_active is not None else (
        target_status in {"selected", "active"} if target_status != prev_status else intern.is_active
    )
    updated = repo.update(
        intern,
        name=name,
        email=email,
        start_date=start_date,
        end_date=effective_end,
        intern_code=intern_code if intern_code else None,
        internship_title=internship_title,
        status=target_status if target_status != prev_status else None,
        exit_date=effective_exit_date if effective_exit_date is not None else intern.exit_date,
        exit_note=effective_exit_note.strip() if effective_exit_note.strip() else None,
        batch_id=eff_batch,
        department_allocation=eff_alloc,
        mentor_id=eff_mentor,
        second_mentor_id=eff_second,
        notes=notes,
        is_active=eff_active,
    )

    lc = LifecycleRepository(db)
    if target_status != prev_status:
        lc.add_status_history(
            intern_id=updated.id,
            from_status=prev_status,
            to_status=target_status,
            reason=effective_exit_note.strip(),
            changed_by=actor.id if actor else None,
        )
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
    assert_intern_not_exited(intern)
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
    exit_date: date | None = None,
    exit_note: str = "",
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

    effective_note = (exit_note or reason).strip()
    effective_exit = exit_date or end_date
    if target_status in EXIT_INTERN_STATUSES and effective_exit is None:
        raise ValueError(
            "An exit date is required when setting status to Completed, Resigned, or Terminated."
        )
    if target_status in MANDATORY_NOTE_EXIT_STATUSES and len(effective_note) < MIN_EXIT_REASON_LENGTH:
        raise ValueError(
            f"A reason of at least {MIN_EXIT_REASON_LENGTH} characters is required for Resigned or Terminated status."
        )

    effective_end = end_date if end_date is not None else intern.end_date
    if target_status == "completed" and effective_end is None:
        effective_end = effective_exit
    validate_intern_dates_and_status(
        start_date=intern.start_date, end_date=effective_end, status=target_status
    )

    prev_status = intern.status
    new_active = target_status in {"selected", "active"}
    updated = repo.update(
        intern,
        status=target_status,
        end_date=effective_end,
        exit_date=effective_exit if target_status in EXIT_INTERN_STATUSES else None,
        exit_note=effective_note if target_status in EXIT_INTERN_STATUSES else "",
        is_active=new_active,
    )

    lc = LifecycleRepository(db)
    lc.add_status_history(
        intern_id=intern.id,
        from_status=prev_status,
        to_status=target_status,
        reason=effective_note,
        changed_by=actor.id,
    )
    lc.add_activity(
        intern_id=intern.id,
        actor_id=actor.id,
        action="status_changed",
        summary=f"Changed {intern.name} status from '{prev_status}' to '{target_status}'"
        + (f" ({effective_note})" if effective_note else "."),
    )
    lc.add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="intern",
        entity_id=str(intern.id),
        action="status_changed",
        details=f"{prev_status} -> {target_status}; exit_date={effective_exit}; reason={effective_note}",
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

    today = today_in_tz(settings.app_timezone)
    cutoff_candidates = [today]
    if intern.exit_date is not None:
        cutoff_candidates.append(intern.exit_date)
    elif intern.end_date is not None:
        cutoff_candidates.append(intern.end_date)
    as_of_date = min(cutoff_candidates)
    total_days_since_joining = (
        max(0, (as_of_date - intern.start_date).days + 1)
        if intern.start_date <= as_of_date
        else 0
    )
    fixed_holidays: set[date] = set()
    if intern.start_date <= as_of_date:
        for yr in range(intern.start_date.year, as_of_date.year + 1):
            fixed_holidays.update(get_public_holidays(yr).keys())
    working_days_elapsed = count_working_days_elapsed(intern.start_date, as_of_date, fixed_holidays)
    non_working_days = max(0, total_days_since_joining - working_days_elapsed)
    leave_days_taken = round(sum(float(lr.days) for lr in leave_recs), 2)
    wfh_days_taken = round(float(len(wfh_recs)), 2)
    # WFH counts as present, so working days with WFH never count against present days.
    wfh_dates_in_duration = {
        w.date for w in wfh_recs if intern.start_date <= w.date <= as_of_date
    }
    leave_days_in_duration = round(
        sum(
            float(lr.days)
            for lr in leave_recs
            if intern.start_date <= lr.date <= as_of_date
            and lr.date not in wfh_dates_in_duration
        ),
        2,
    )
    present_days_in_duration = round(max(0.0, working_days_elapsed - leave_days_in_duration), 2)
    duration_attendance_percentage = (
        round((present_days_in_duration / working_days_elapsed) * 100.0, 1)
        if working_days_elapsed > 0
        else None
    )

    return {
        **stats,
        "joining_date": intern.start_date,
        "as_of_date": as_of_date,
        "total_days_since_joining": total_days_since_joining,
        "working_days_elapsed": working_days_elapsed,
        "non_working_days": non_working_days,
        "present_days_in_duration": present_days_in_duration,
        "leave_days_taken": leave_days_taken,
        "wfh_days_taken": wfh_days_taken,
        "duration_attendance_percentage": duration_attendance_percentage,
        "wfh_records": [
            {
                "id": w.id,
                "intern_id": w.intern_id,
                "date": w.date,
                "notes": w.notes,
            }
            for w in sorted(wfh_recs, key=lambda item: (item.date, item.id), reverse=True)
        ],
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
    assert_intern_not_exited(intern)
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
    assert_intern_not_exited(intern)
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


def change_intern_mentor(
    db: Session,
    *,
    intern_id: int,
    slot: str,
    mentor_id: int | None,
    note: str = "",
    actor: User,
) -> dict:
    """Change an intern's primary or secondary mentor slot via the shared rotation service."""
    from app.services.rotation_service import update_intern_mentor_slot

    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can change mentor assignments.")
    update_intern_mentor_slot(
        db,
        intern_id=intern_id,
        slot=slot,
        mentor_id=mentor_id,
        actor=actor,
        note=note,
        record_history=True,
        commit=True,
    )
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    return _enrich_interns(db, [intern], requesting_user=actor)[0]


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
            "period_start": assign.period_start or batch.period_start,
            "period_end": assign.period_end or batch.period_end,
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

    notes_list = [
        {
            "id": n.id,
            "intern_id": n.intern_id,
            "author_name": users.get(n.author_id, "Staff") if n.author_id else "Staff",
            "content": n.content,
            "created_at": n.created_at,
        }
        for n in repo.list_notes(intern.id)
    ]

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
    include_exited: bool = False,
) -> bytes:
    result = search_interns_for_user(
        db,
        requesting_user=requesting_user,
        batch_id=batch_id,
        status=status,
        include_inactive=True,
        include_exited=include_exited,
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
