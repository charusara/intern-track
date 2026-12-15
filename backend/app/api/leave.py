from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.adapters.sheets import SheetsAdapter
from app.api.deps import get_current_user, get_sheets_adapter, require_head
from app.database import get_db
from app.models.user import User
from app.schemas.leave import LeaveRecordResponse, LeaveSummaryResponse, LeaveSyncResult
from app.services import leave_service

router = APIRouter(prefix="/leave", tags=["leave"])


@router.get("", response_model=list[LeaveRecordResponse])
def list_leave_records(
    intern_id: int | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return leave_service.list_leave_records(
        db, intern_id=intern_id, requesting_user=current_user
    )


@router.get("/summary", response_model=LeaveSummaryResponse)
def get_leave_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return leave_service.get_leave_summary(db, requesting_user=current_user)


@router.post("/sync", response_model=LeaveSyncResult)
def sync_leave(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
    sheets_adapter: SheetsAdapter = Depends(get_sheets_adapter),
):
    return leave_service.sync_leave_from_sheet(db, sheets_adapter=sheets_adapter)
