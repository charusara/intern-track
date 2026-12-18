from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.adapters.gmail import GmailAdapter
from app.adapters.sheets import SheetsAdapter
from app.api.deps import get_gmail_adapter, get_sheets_adapter, require_job_token
from app.database import get_db
from app.schemas.leave import LeaveSyncResult
from app.services import learning_plan_service, leave_service

router = APIRouter(
    prefix="/jobs",
    tags=["jobs"],
    dependencies=[Depends(require_job_token)],
)


@router.post("/leave-sync", response_model=LeaveSyncResult)
def run_leave_sync_job(
    db: Session = Depends(get_db),
    sheets_adapter: SheetsAdapter = Depends(get_sheets_adapter),
):
    return leave_service.sync_leave_from_sheet(db, sheets_adapter=sheets_adapter)


@router.post("/dispatch-emails")
def run_scheduled_email_dispatch(
    db: Session = Depends(get_db),
    gmail_adapter: GmailAdapter = Depends(get_gmail_adapter),
):
    return learning_plan_service.dispatch_due_email_schedules(
        db, gmail_adapter=gmail_adapter
    )
