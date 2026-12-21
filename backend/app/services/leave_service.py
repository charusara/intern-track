from sqlalchemy.orm import Session

from app.adapters.sheets import SheetsAdapter
from app.domain.leave import (
    normalize_category,
    normalize_day_type,
    normalize_leave_type,
    summarize_leave_records,
)
from app.domain.lifecycle import is_exited_status
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.leave_repo import LeaveRepository
from app.services.access_control import get_permitted_intern_ids
from app.services.exceptions import AuthorizationError, NotFoundError


def sync_leave_from_sheet(db: Session, *, sheets_adapter: SheetsAdapter) -> dict:
    rows = sheets_adapter.fetch_leave_rows()
    intern_repo = InternRepository(db)
    leave_repo = LeaveRepository(db)

    processed = 0
    created = 0
    updated = 0
    skipped_unknown: list[str] = []
    errors: list[str] = []

    for idx, row in enumerate(rows, start=2):
        processed += 1
        intern = intern_repo.get_by_name_ci(row.intern_name)
        if intern is None:
            if row.intern_name not in skipped_unknown:
                skipped_unknown.append(row.intern_name)
            continue
        if is_exited_status(intern.status) and intern.exit_date and row.leave_date > intern.exit_date:
            continue

        try:
            day_type, days = normalize_day_type(row.leave_type)
            category = normalize_category(row.leave_category)
            leave_type = normalize_leave_type(row.leave_category)
        except ValueError as exc:
            errors.append(f"Row {idx} ({row.intern_name}): {exc}")
            continue

        _, was_created = leave_repo.upsert(
            intern_id=intern.id,
            leave_date=row.leave_date,
            requested_date=row.requested_date,
            day_type=day_type,
            category=category,
            leave_type=leave_type,
            half_day=day_type == "half",
            days=days,
            approver=row.approver_name,
            reason=row.reason,
            comments=row.comments,
        )
        if was_created:
            created += 1
        else:
            updated += 1

    return {
        "processed": processed,
        "created": created,
        "updated": updated,
        "skipped_unknown_interns": skipped_unknown,
        "errors": errors,
    }


def list_leave_records(
    db: Session, *, intern_id: int | None = None, requesting_user: User | None = None
) -> list[dict]:
    intern_repo = InternRepository(db)
    permitted: set[int] | None = None
    if requesting_user is not None:
        permitted = get_permitted_intern_ids(db, requesting_user)
        if intern_id is not None:
            intern = intern_repo.get_by_id(intern_id)
            if intern is None:
                raise NotFoundError(f"Intern {intern_id} not found.")
            if permitted is not None and intern_id not in permitted:
                raise AuthorizationError("You may not view leave records for this intern.")

    interns = {i.id: i.name for i in intern_repo.list_interns(include_inactive=True)}
    records = LeaveRepository(db).list_records(intern_id=intern_id)
    if permitted is not None:
        records = [r for r in records if r.intern_id in permitted]

    return [
        {
            "id": r.id,
            "intern_id": r.intern_id,
            "intern_name": interns.get(r.intern_id, f"Intern #{r.intern_id}"),
            "date": r.date,
            "requested_date": r.requested_date,
            "day_type": r.day_type,
            "category": r.category,
            "leave_type": r.leave_type,
            "half_day": r.half_day,
            "days": float(r.days),
            "approver": r.approver,
            "reason": r.reason,
            "comments": r.comments,
            "synced_at": r.synced_at,
        }
        for r in records
    ]


def get_leave_summary(db: Session, *, requesting_user: User | None = None) -> dict:
    records = list_leave_records(db, requesting_user=requesting_user)
    return summarize_leave_records(records)
