from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class LeaveRecord(Base):
    """Leave record (synced from Google Sheet or entered by Head/Manager)."""

    __tablename__ = "leave_records"
    __table_args__ = (UniqueConstraint("intern_id", "date", name="uq_leave_intern_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    intern_id: Mapped[int] = mapped_column(
        ForeignKey("interns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    requested_date: Mapped[date] = mapped_column(Date, nullable=True)
    day_type: Mapped[str] = mapped_column(String(16), nullable=False)  # full | half
    category: Mapped[str] = mapped_column(
        String(32), nullable=False
    )  # sick | casual | planned | college | other (plus legacy aliases)
    leave_type: Mapped[str] = mapped_column(
        String(24), nullable=False, default="casual"
    )  # sick | casual | planned | college | other
    half_day: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    days: Mapped[float] = mapped_column(Float, nullable=False)  # 1.0 or 0.5
    approver: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    comments: Mapped[str] = mapped_column(Text, nullable=False, default="")
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    intern = relationship("Intern", back_populates="leave_records")


class WfhRecord(Base):
    """Work-From-Home record (counts as PRESENT, never as absence)."""

    __tablename__ = "wfh_records"
    __table_args__ = (UniqueConstraint("intern_id", "date", name="uq_wfh_intern_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    intern_id: Mapped[int] = mapped_column(
        ForeignKey("interns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    recorded_by: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    intern = relationship("Intern", back_populates="wfh_records")
    recorder = relationship("User", foreign_keys=[recorded_by])
