from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.adapters.sheets import SheetsAdapter
from app.api.deps import get_current_user, get_sheets_adapter, require_head
from app.database import get_db
from app.models.user import User
from app.services import attendance_service, leave_service

router = APIRouter(prefix="/attendance", tags=["attendance"])


class LeaveEntryPayload(BaseModel):
    intern_id: int
    date: date
    leave_type: Literal["sick", "casual", "optional", "planned", "college", "other"] = "casual"
    half_day: bool = False
    reason: str = ""


class WfhEntryPayload(BaseModel):
    intern_id: int
    date: date
    notes: str = ""


@router.get("/summary")
def get_summary(
    batch_id: int | None = Query(default=None),
    search: str = Query(default=""),
    status_filter: str | None = Query(default=None, alias="status"),
    exited_only: bool = Query(default=False),
    include_exited: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return attendance_service.get_attendance_summary(
        db,
        requesting_user=current_user,
        batch_id=batch_id,
        search=search,
        status=status_filter,
        exited_only=exited_only,
        include_exited=include_exited,
    )


@router.get("/leaderboard")
def get_leaderboard(
    sheet: Literal["leave", "wfh"] = Query(default="leave"),
    period: Literal["this_month", "last_month", "programme_to_date", "custom"] = Query(
        default="this_month"
    ),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    batch_id: int | None = Query(default=None),
    search: str = Query(default=""),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return attendance_service.get_attendance_leaderboard(
        db,
        requesting_user=current_user,
        sheet=sheet,
        period=period,
        start_date=start_date,
        end_date=end_date,
        batch_id=batch_id,
        search=search,
    )


@router.get("/sheet")
def get_sheet(
    sheet: Literal["leave", "wfh"] = Query(default="leave"),
    month: str | None = Query(default=None),
    batch_id: int | None = Query(default=None),
    search: str = Query(default=""),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return attendance_service.get_attendance_sheet(
        db,
        requesting_user=current_user,
        sheet=sheet,
        month=month,
        batch_id=batch_id,
        search=search,
    )


@router.get("/interns/{intern_id}")
def get_intern_detail(
    intern_id: int,
    sheet: Literal["all", "leave", "wfh"] = Query(default="leave"),
    month: str | None = Query(default=None),
    period: Literal["this_month", "last_month", "programme_to_date", "custom"] = Query(
        default="this_month"
    ),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    leave_type: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return attendance_service.get_intern_attendance_detail(
        db,
        requesting_user=current_user,
        intern_id=intern_id,
        sheet=sheet,
        month=month,
        period=period,
        start_date=start_date,
        end_date=end_date,
        leave_type=leave_type,
    )


@router.post("/leave", status_code=status.HTTP_201_CREATED)
def upsert_leave(
    body: LeaveEntryPayload,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return attendance_service.upsert_leave_entry(
        db,
        actor=actor,
        intern_id=body.intern_id,
        leave_date=body.date,
        leave_type=body.leave_type,
        half_day=body.half_day,
        reason=body.reason,
    )


@router.delete("/leave/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_leave(
    record_id: int,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    attendance_service.delete_leave_entry(db, actor=actor, record_id=record_id)


@router.post("/wfh", status_code=status.HTTP_201_CREATED)
def upsert_wfh(
    body: WfhEntryPayload,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return attendance_service.upsert_wfh_entry(
        db,
        actor=actor,
        intern_id=body.intern_id,
        wfh_date=body.date,
        notes=body.notes,
    )


@router.delete("/wfh/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_wfh(
    record_id: int,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    attendance_service.delete_wfh_entry(db, actor=actor, record_id=record_id)


@router.post("/sync-leave")
def sync_leave(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
    sheets_adapter: SheetsAdapter = Depends(get_sheets_adapter),
):
    return leave_service.sync_leave_from_sheet(db, sheets_adapter=sheets_adapter)


@router.post("/sync-wfh")
def sync_wfh(
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
    sheets_adapter: SheetsAdapter = Depends(get_sheets_adapter),
):
    return attendance_service.sync_wfh_from_sheet(
        db, sheets_adapter=sheets_adapter, actor=actor
    )
