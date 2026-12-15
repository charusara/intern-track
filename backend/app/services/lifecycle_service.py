from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import today_in_tz
from app.domain.lifecycle import detect_data_quality_issues
from app.models.lifecycle import AuditLog, Notification
from app.repositories.intern_repo import InternRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.services.exceptions import AuthorizationError, NotFoundError


def list_notifications(
    db: Session, *, user_id: int, unread_only: bool = False
) -> list[Notification]:
    return LifecycleRepository(db).list_notifications(
        user_id=user_id, unread_only=unread_only
    )


def mark_notification_read(
    db: Session, *, notification_id: int, user_id: int | None = None
) -> Notification:
    repo = LifecycleRepository(db)
    notif = repo.get_notification(notification_id)
    if notif is None:
        raise NotFoundError(f"Notification {notification_id} not found.")
    if user_id is not None and notif.user_id is not None and notif.user_id != user_id:
        raise AuthorizationError("Cannot mark another user's notification as read.")
    return repo.mark_notification_read(notif)


def mark_all_notifications_read(db: Session, *, user_id: int) -> int:
    return LifecycleRepository(db).mark_all_read(user_id=user_id)


def list_audit_logs(db: Session, *, limit: int = 100) -> list[AuditLog]:
    return LifecycleRepository(db).list_audit_logs(limit=limit)


def get_data_quality_report(db: Session) -> list[dict]:
    today = today_in_tz(settings.app_timezone)
    interns = InternRepository(db).list_interns(include_inactive=True)
    return detect_data_quality_issues(
        interns=[
            {
                "id": i.id,
                "intern_code": i.intern_code,
                "name": i.name,
                "status": i.status,
                "mentor_id": i.mentor_id,
                "start_date": i.start_date,
                "end_date": i.end_date,
            }
            for i in interns
        ],
        today=today,
    )
