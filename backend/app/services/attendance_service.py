from calendar import monthrange
from collections import defaultdict
from datetime import date, timedelta
from typing import Literal

from sqlalchemy.orm import Session

from app.adapters.sheets import SheetsAdapter
from app.config import settings
from app.domain.dates import get_public_holidays, today_in_tz
from app.domain.leave import (
    LEAVE_TYPE_CODES,
    VALID_LEAVE_TYPES,
    compute_intern_attendance_stats,
    normalize_leave_type,
)
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.leave_repo import LeaveRepository, WfhRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.services.access_control import (
    ensure_can_view_intern,
    get_permitted_intern_ids,
    is_head_or_manager,
)
from app.services.exceptions import AuthorizationError, NotFoundError

SheetKind = Literal["leave", "wfh"]
PeriodKind = Literal["this_month", "last_month", "programme_to_date", "custom"]


def _resolve_period_dates(
    period: PeriodKind,
    *,
    start_date: date | None,
    end_date: date | None,
    interns: list,
) -> tuple[date, date]:
    today = today_in_tz(settings.app_timezone)
    if period == "this_month":
        first = today.replace(day=1)
        last_day = monthrange(today.year, today.month)[1]
        return first, today.replace(day=last_day)
    if period == "last_month":
        first_this = today.replace(day=1)
        last_prev = first_this - timedelta(days=1)
        first_prev = last_prev.replace(day=1)
        return first_prev, last_prev
    if period == "custom" and start_date and end_date:
        return min(start_date, end_date), max(start_date, end_date)
    # programme_to_date
    starts = [i.start_date for i in interns if i.start_date]
    p_start = min(starts) if starts else today.replace(day=1)
    return p_start, today


def _scoped_interns(
    db: Session,
    *,
    requesting_user: User,
    batch_id: int | None = None,
    search: str = "",
) -> list:
    intern_repo = InternRepository(db)
    interns = intern_repo.list_interns(include_inactive=False)
    permitted = get_permitted_intern_ids(db, requesting_user)
    if permitted is not None:
        interns = [i for i in interns if i.id in permitted]
    if batch_id is not None:
        interns = [i for i in interns if i.batch_id == batch_id]
    q = search.strip().lower()
    if q:
        interns = [
            i
            for i in interns
            if q in i.name.lower() or q in (i.intern_code or "").lower() or q in i.email.lower()
        ]
    return interns


def get_attendance_leaderboard(
    db: Session,
    *,
    requesting_user: User,
    sheet: SheetKind = "leave",
    period: PeriodKind = "this_month",
    start_date: date | None = None,
    end_date: date | None = None,
    batch_id: int | None = None,
    search: str = "",
) -> dict:
    interns = _scoped_interns(db, requesting_user=requesting_user, batch_id=batch_id, search=search)
    p_start, p_end = _resolve_period_dates(
        period, start_date=start_date, end_date=end_date, interns=interns
    )
    batches = {b.id: b.name for b in InternRepository(db).list_batches(include_inactive=True)}

    intern_repo = InternRepository(db)
    leave_repo = LeaveRepository(db)
    wfh_repo = WfhRepository(db)

    all_att = intern_repo.list_attendance()
    all_leave = leave_repo.list_records()
    all_wfh = wfh_repo.list_records()

    att_by_intern = defaultdict(list)
    for r in all_att:
        att_by_intern[r.intern_id].append(r)

    leave_by_intern = defaultdict(list)
    for r in all_leave:
        if p_start <= r.date <= p_end:
            leave_by_intern[r.intern_id].append(r)

    wfh_by_intern = defaultdict(list)
    for r in all_wfh:
        if p_start <= r.date <= p_end:
            wfh_by_intern[r.intern_id].append(r)

    # Full leave/wfh lists for attendance % single source of truth
    all_leave_by_intern = defaultdict(list)
    for r in all_leave:
        all_leave_by_intern[r.intern_id].append(r)
    all_wfh_by_intern = defaultdict(list)
    for r in all_wfh:
        all_wfh_by_intern[r.intern_id].append(r)

    entries: list[dict] = []
    for intern in interns:
        att_stats = compute_intern_attendance_stats(
            att_by_intern[intern.id],
            all_leave_by_intern[intern.id],
            all_wfh_by_intern[intern.id],
        )
        if sheet == "leave":
            by_type: dict[str, float] = {lt: 0.0 for lt in ("sick", "casual", "planned", "college", "other")}
            total_days = 0.0
            for lr in leave_by_intern[intern.id]:
                lt = lr.leave_type if lr.leave_type in VALID_LEAVE_TYPES else normalize_leave_type(lr.category)
                d = float(lr.days)
                by_type[lt] = round(by_type[lt] + d, 2)
                total_days = round(total_days + d, 2)
        else:
            wfh_days = float(len(wfh_by_intern[intern.id]))
            by_type = {"wfh": wfh_days}
            total_days = wfh_days

        entries.append(
            {
                "intern_id": intern.id,
                "intern_code": intern.intern_code,
                "intern_name": intern.name,
                "batch_name": batches.get(intern.batch_id) if intern.batch_id else None,
                "total_days": total_days,
                "by_type": by_type,
                "attendance_percentage": att_stats["attendance_percentage"],
            }
        )

    entries.sort(key=lambda e: (-e["total_days"], e["intern_name"].lower()))
    ranked = []
    for idx, item in enumerate(entries, start=1):
        ranked.append({"rank": idx, **item})

    return {
        "sheet": sheet,
        "period_start": p_start,
        "period_end": p_end,
        "items": ranked,
    }


def get_attendance_sheet(
    db: Session,
    *,
    requesting_user: User,
    sheet: SheetKind = "leave",
    month: str | None = None,
    batch_id: int | None = None,
    search: str = "",
) -> dict:
    today = today_in_tz(settings.app_timezone)
    if month:
        try:
            year_s, mon_s = month.split("-")
            year, mon = int(year_s), int(mon_s)
        except Exception as exc:
            raise ValueError("month must be in YYYY-MM format") from exc
    else:
        year, mon = today.year, today.month

    num_days = monthrange(year, mon)[1]
    m_start = date(year, mon, 1)
    m_end = date(year, mon, num_days)
    holidays = get_public_holidays(year)

    days_meta = []
    for d_num in range(1, num_days + 1):
        dt = date(year, mon, d_num)
        days_meta.append(
            {
                "date": dt.isoformat(),
                "day": d_num,
                "weekday": dt.strftime("%a"),
                "is_weekend": dt.weekday() >= 5,
                "is_holiday": dt in holidays,
                "holiday_name": holidays.get(dt),
            }
        )

    interns = _scoped_interns(db, requesting_user=requesting_user, batch_id=batch_id, search=search)
    batches = {b.id: b.name for b in InternRepository(db).list_batches(include_inactive=True)}
    intern_ids = {i.id for i in interns}

    leave_cells: dict[int, dict[str, dict]] = defaultdict(dict)
    wfh_cells: dict[int, dict[str, dict]] = defaultdict(dict)
    leave_totals: dict[int, float] = defaultdict(float)
    wfh_totals: dict[int, float] = defaultdict(float)

    if sheet == "leave":
        for lr in LeaveRepository(db).list_records():
            if lr.intern_id not in intern_ids or not (m_start <= lr.date <= m_end):
                continue
            lt = lr.leave_type if lr.leave_type in VALID_LEAVE_TYPES else normalize_leave_type(lr.category)
            code = LEAVE_TYPE_CODES.get(lt, "O")
            if lr.half_day or float(lr.days) == 0.5:
                code = f"{code}½"
            leave_cells[lr.intern_id][lr.date.isoformat()] = {
                "id": lr.id,
                "code": code,
                "type": lt,
                "half_day": bool(lr.half_day or float(lr.days) == 0.5),
                "days": float(lr.days),
                "reason": lr.reason,
            }
            leave_totals[lr.intern_id] = round(leave_totals[lr.intern_id] + float(lr.days), 2)
    else:
        for wr in WfhRepository(db).list_records():
            if wr.intern_id not in intern_ids or not (m_start <= wr.date <= m_end):
                continue
            wfh_cells[wr.intern_id][wr.date.isoformat()] = {
                "id": wr.id,
                "code": "WFH",
                "type": "wfh",
                "half_day": False,
                "days": 1.0,
                "reason": wr.notes,
            }
            wfh_totals[wr.intern_id] = round(wfh_totals[wr.intern_id] + 1.0, 2)

    rows = []
    for intern in interns:
        cells = leave_cells[intern.id] if sheet == "leave" else wfh_cells[intern.id]
        total_days = leave_totals[intern.id] if sheet == "leave" else wfh_totals[intern.id]
        rows.append(
            {
                "intern_id": intern.id,
                "intern_code": intern.intern_code,
                "intern_name": intern.name,
                "batch_name": batches.get(intern.batch_id) if intern.batch_id else None,
                "total_days": total_days,
                "cells": cells,
            }
        )

    return {
        "sheet": sheet,
        "month": f"{year:04d}-{mon:02d}",
        "days": days_meta,
        "rows": rows,
    }


def get_intern_attendance_detail(
    db: Session,
    *,
    requesting_user: User,
    intern_id: int,
    sheet: SheetKind = "leave",
    month: str | None = None,
    period: PeriodKind = "this_month",
    start_date: date | None = None,
    end_date: date | None = None,
    leave_type: str | None = None,
) -> dict:
    intern_repo = InternRepository(db)
    intern = intern_repo.get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    ensure_can_view_intern(db, requesting_user, intern)

    att_recs = intern_repo.list_attendance(intern_id=intern.id)
    all_leaves = LeaveRepository(db).list_records(intern_id=intern.id)
    all_wfh = WfhRepository(db).list_records(intern_id=intern.id)
    stats = compute_intern_attendance_stats(att_recs, all_leaves, all_wfh)

    if month:
        y_s, m_s = month.split("-")
        y, m = int(y_s), int(m_s)
        p_start = date(y, m, 1)
        p_end = date(y, m, monthrange(y, m)[1])
    else:
        p_start, p_end = _resolve_period_dates(
            period, start_date=start_date, end_date=end_date, interns=[intern]
        )

    if sheet == "leave":
        totals_by_type = {lt: 0.0 for lt in ("sick", "casual", "planned", "college", "other")}
        entries = []
        for lr in all_leaves:
            if not (p_start <= lr.date <= p_end):
                continue
            lt = lr.leave_type if lr.leave_type in VALID_LEAVE_TYPES else normalize_leave_type(lr.category)
            totals_by_type[lt] = round(totals_by_type[lt] + float(lr.days), 2)
            if leave_type and lt != leave_type:
                continue
            entries.append(
                {
                    "id": lr.id,
                    "date": lr.date.isoformat(),
                    "type": lt,
                    "code": LEAVE_TYPE_CODES.get(lt, "O"),
                    "half_day": bool(lr.half_day or float(lr.days) == 0.5),
                    "days": float(lr.days),
                    "reason": lr.reason or lr.comments,
                    "approver": lr.approver,
                }
            )
    else:
        filtered_wfh = [wr for wr in all_wfh if p_start <= wr.date <= p_end]
        totals_by_type = {"wfh": float(len(filtered_wfh))}
        entries = [
            {
                "id": wr.id,
                "date": wr.date.isoformat(),
                "type": "wfh",
                "code": "WFH",
                "half_day": False,
                "days": 1.0,
                "reason": wr.notes,
                "approver": "",
            }
            for wr in filtered_wfh
        ]

    return {
        "intern": {
            "id": intern.id,
            "intern_code": intern.intern_code,
            "name": intern.name,
            "email": intern.email,
        },
        "sheet": sheet,
        "period_start": p_start,
        "period_end": p_end,
        "attendance": stats,
        "totals_by_type": totals_by_type,
        "entries": entries,
    }


def upsert_leave_entry(
    db: Session,
    *,
    actor: User,
    intern_id: int,
    leave_date: date,
    leave_type: str,
    half_day: bool = False,
    reason: str = "",
) -> dict:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can add or edit leave entries.")
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    norm_type = normalize_leave_type(leave_type)
    day_type = "half" if half_day else "full"
    days = 0.5 if half_day else 1.0

    rec, created = LeaveRepository(db).upsert(
        intern_id=intern.id,
        leave_date=leave_date,
        requested_date=leave_date,
        day_type=day_type,
        category=norm_type,
        leave_type=norm_type,
        half_day=half_day,
        days=days,
        approver=actor.name,
        reason=reason,
        comments="",
    )
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="leave",
        entity_id=str(rec.id),
        action="created" if created else "updated",
        details=f"{intern.name} leave on {leave_date}: {norm_type} ({day_type})",
    )
    return {
        "id": rec.id,
        "intern_id": rec.intern_id,
        "date": rec.date.isoformat(),
        "leave_type": rec.leave_type,
        "half_day": rec.half_day,
        "days": float(rec.days),
        "reason": rec.reason,
    }


def delete_leave_entry(db: Session, *, actor: User, record_id: int) -> None:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can delete leave entries.")
    repo = LeaveRepository(db)
    rec = repo.get_by_id(record_id)
    if rec is None:
        raise NotFoundError(f"Leave record {record_id} not found.")
    repo.delete(rec)


def upsert_wfh_entry(
    db: Session,
    *,
    actor: User,
    intern_id: int,
    wfh_date: date,
    notes: str = "",
) -> dict:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can add or edit WFH entries.")
    intern = InternRepository(db).get_by_id(intern_id)
    if intern is None:
        raise NotFoundError(f"Intern {intern_id} not found.")
    rec, created = WfhRepository(db).upsert(
        intern_id=intern.id,
        wfh_date=wfh_date,
        notes=notes,
        recorded_by=actor.id,
    )
    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="wfh",
        entity_id=str(rec.id),
        action="created" if created else "updated",
        details=f"{intern.name} WFH on {wfh_date}",
    )
    return {
        "id": rec.id,
        "intern_id": rec.intern_id,
        "date": rec.date.isoformat(),
        "notes": rec.notes,
    }


def delete_wfh_entry(db: Session, *, actor: User, record_id: int) -> None:
    if not is_head_or_manager(actor):
        raise AuthorizationError("Only the Intern Head or Manager can delete WFH entries.")
    repo = WfhRepository(db)
    rec = repo.get_by_id(record_id)
    if rec is None:
        raise NotFoundError(f"WFH record {record_id} not found.")
    repo.delete(rec)


def sync_wfh_from_sheet(db: Session, *, sheets_adapter: SheetsAdapter, actor: User | None = None) -> dict:
    rows = sheets_adapter.fetch_wfh_rows()
    intern_repo = InternRepository(db)
    wfh_repo = WfhRepository(db)

    processed = 0
    created = 0
    updated = 0
    skipped_unknown: list[str] = []

    for row in rows:
        processed += 1
        intern = intern_repo.get_by_name_ci(row.intern_name)
        if intern is None:
            if row.intern_name not in skipped_unknown:
                skipped_unknown.append(row.intern_name)
            continue
        _, was_created = wfh_repo.upsert(
            intern_id=intern.id,
            wfh_date=row.wfh_date,
            notes=row.notes,
            recorded_by=actor.id if actor else None,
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
        "errors": [],
    }
