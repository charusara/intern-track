from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.lifecycle import (
    AuditLog,
    InternshipActivity,
    InternshipStatusHistory,
    Notification,
)


class LifecycleRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def add_status_history(
        self,
        *,
        intern_id: int,
        from_status: str | None,
        to_status: str,
        reason: str = "",
        changed_by: int | None = None,
    ) -> InternshipStatusHistory:
        row = InternshipStatusHistory(
            intern_id=intern_id,
            from_status=from_status,
            to_status=to_status,
            reason=reason.strip(),
            changed_by=changed_by,
        )
        self.db.add(row)
        self.db.commit()
        self.db.refresh(row)
        return row

    def list_status_history(self, intern_id: int) -> list[InternshipStatusHistory]:
        stmt = (
            select(InternshipStatusHistory)
            .where(InternshipStatusHistory.intern_id == intern_id)
            .order_by(
                InternshipStatusHistory.changed_at.desc(),
                InternshipStatusHistory.id.desc(),
            )
        )
        return list(self.db.scalars(stmt).all())

    def add_activity(
        self,
        *,
        action: str,
        summary: str,
        intern_id: int | None = None,
        actor_id: int | None = None,
    ) -> InternshipActivity:
        row = InternshipActivity(
            intern_id=intern_id,
            actor_id=actor_id,
            action=action,
            summary=summary,
        )
        self.db.add(row)
        self.db.commit()
        self.db.refresh(row)
        return row

    def list_activities(
        self, *, intern_id: int | None = None, limit: int = 25
    ) -> list[InternshipActivity]:
        stmt = select(InternshipActivity).order_by(
            InternshipActivity.created_at.desc(), InternshipActivity.id.desc()
        )
        if intern_id is not None:
            stmt = stmt.where(InternshipActivity.intern_id == intern_id)
        stmt = stmt.limit(limit)
        return list(self.db.scalars(stmt).all())

    def add_audit_log(
        self,
        *,
        actor_id: int | None,
        actor_email: str,
        entity_type: str,
        entity_id: str,
        action: str,
        details: str = "",
    ) -> AuditLog:
        row = AuditLog(
            actor_id=actor_id,
            actor_email=actor_email,
            entity_type=entity_type,
            entity_id=str(entity_id),
            action=action,
            details=details,
        )
        self.db.add(row)
        self.db.commit()
        self.db.refresh(row)
        return row

    def list_audit_logs(self, limit: int = 100) -> list[AuditLog]:
        stmt = (
            select(AuditLog)
            .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
            .limit(limit)
        )
        return list(self.db.scalars(stmt).all())

    def create_notification(
        self,
        *,
        title: str,
        message: str,
        category: str = "system",
        user_id: int | None = None,
    ) -> Notification:
        row = Notification(
            user_id=user_id,
            category=category,
            title=title,
            message=message,
            is_read=False,
        )
        self.db.add(row)
        self.db.commit()
        self.db.refresh(row)
        return row

    def list_notifications(
        self, *, user_id: int | None = None, unread_only: bool = False, limit: int = 40
    ) -> list[Notification]:
        stmt = select(Notification).order_by(
            Notification.is_read.asc(), Notification.created_at.desc()
        )
        if user_id is not None:
            stmt = stmt.where((Notification.user_id == user_id) | (Notification.user_id.is_(None)))
        if unread_only:
            stmt = stmt.where(Notification.is_read.is_(False))
        stmt = stmt.limit(limit)
        return list(self.db.scalars(stmt).all())

    def get_notification(self, notification_id: int) -> Notification | None:
        return self.db.get(Notification, notification_id)

    def mark_notification_read(self, notification: Notification) -> Notification:
        notification.is_read = True
        self.db.commit()
        self.db.refresh(notification)
        return notification

    def mark_all_read(self, user_id: int | None = None) -> int:
        items = self.list_notifications(user_id=user_id, unread_only=True, limit=200)
        for item in items:
            item.is_read = True
        if items:
            self.db.commit()
        return len(items)
