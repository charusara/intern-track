from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_head
from app.database import get_db
from app.models.user import User
from app.schemas.dashboard import DashboardSummaryResponse
from app.schemas.lifecycle import (
    AuditLogResponse,
    DataQualityIssueResponse,
    NotificationResponse,
)
from app.services import dashboard_service, lifecycle_service

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("/summary", response_model=DashboardSummaryResponse)
def get_summary(
    batch_id: int | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return dashboard_service.get_dashboard_summary(db, user=current_user, batch_id=batch_id)


@router.get("/org-chart")
def get_org_chart(
    phase: int = Query(default=1, ge=1, le=2),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return dashboard_service.get_programme_structure(db, user=current_user, phase=phase)


@router.get("/notifications", response_model=list[NotificationResponse])
def list_notifications(
    unread_only: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return lifecycle_service.list_notifications(
        db, user_id=current_user.id, unread_only=unread_only
    )


@router.post("/notifications/{notification_id}/read", response_model=NotificationResponse)
def mark_notification_read(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return lifecycle_service.mark_notification_read(
        db, notification_id=notification_id, user_id=current_user.id
    )


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    count = lifecycle_service.mark_all_notifications_read(db, user_id=current_user.id)
    return {"marked_read": count}


@router.get("/audit-logs", response_model=list[AuditLogResponse])
def list_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return lifecycle_service.list_audit_logs(db, limit=limit)


@router.get("/data-quality", response_model=list[DataQualityIssueResponse])
def get_data_quality(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return lifecycle_service.get_data_quality_report(db)
