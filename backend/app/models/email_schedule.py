from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class EmailRecipient(Base):
    """Saved editable email recipient entry (Head, sample/custom recipients)."""

    __tablename__ = "email_recipients"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    recipient_type: Mapped[str] = mapped_column(
        String(24), nullable=False, default="custom"
    )  # head | intern | custom
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class EmailSchedule(Base):
    """Scheduled weekly or use-case email job with preview, attachments, and delivery status."""

    __tablename__ = "email_schedules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    schedule_type: Mapped[str] = mapped_column(
        String(32), nullable=False, default="weekly"
    )  # weekly | use_case
    week_id: Mapped[int] = mapped_column(
        ForeignKey("learning_weeks.id", ondelete="SET NULL"), nullable=True, index=True
    )
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("batches.id", ondelete="SET NULL"), nullable=True, index=True
    )
    technology: Mapped[str] = mapped_column(String(32), nullable=True)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    attachments_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    attachment_filename: Mapped[str] = mapped_column(String(255), nullable=True)
    attachment_size: Mapped[int] = mapped_column(Integer, nullable=True)
    attachment_bytes: Mapped[bytes] = mapped_column(LargeBinary, nullable=True)
    merge_context_json: Mapped[str] = mapped_column(Text, nullable=True)
    recipient_emails_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    scheduled_for: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="scheduled", index=True
    )  # scheduled | processing | sent | failed | cancelled
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_error: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    week = relationship("LearningWeek", back_populates="email_schedules")
    batch = relationship("Batch", back_populates="email_schedules")
    creator = relationship("User", foreign_keys=[created_by])
    delivery_logs: Mapped[list["EmailDeliveryLog"]] = relationship(
        back_populates="schedule", cascade="all, delete-orphan"
    )


class EmailDeliveryLog(Base):
    """Per-recipient delivery audit record for scheduled emails."""

    __tablename__ = "email_delivery_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    schedule_id: Mapped[int] = mapped_column(
        ForeignKey("email_schedules.id", ondelete="CASCADE"), nullable=False, index=True
    )
    recipient_email: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)  # sent | failed
    provider_message_id: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    error_detail: Mapped[str] = mapped_column(Text, nullable=False, default="")
    attempted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    schedule: Mapped[EmailSchedule] = relationship(back_populates="delivery_logs")
