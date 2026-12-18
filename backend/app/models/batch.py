from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Batch(Base):
    """Cohort batch (e.g. 2026 Batch)."""

    __tablename__ = "batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    programme_year: Mapped[int] = mapped_column(Integer, nullable=False, default=2026)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=True)
    is_current: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    interns = relationship("Intern", back_populates="batch")
    mentor_links = relationship("BatchMentor", back_populates="batch", cascade="all, delete-orphan")
    rotation_batches = relationship("RotationBatch", back_populates="cohort_batch")
    use_cases = relationship("UseCase", back_populates="batch")
    use_case_assignments = relationship("UseCaseAssignment", back_populates="batch")
    email_schedules = relationship("EmailSchedule", back_populates="batch")


class BatchMentor(Base):
    """Many-to-many link associating mentors with one or more cohort batches."""

    __tablename__ = "batch_mentors"

    batch_id: Mapped[int] = mapped_column(
        ForeignKey("batches.id", ondelete="CASCADE"), primary_key=True
    )
    mentor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    batch = relationship("Batch", back_populates="mentor_links")
    mentor = relationship("User", back_populates="batch_links")


class AttendanceRecord(Base):
    """Daily attendance entry for an individual intern."""

    __tablename__ = "attendance_records"
    __table_args__ = (UniqueConstraint("intern_id", "date", name="uq_attendance_intern_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    intern_id: Mapped[int] = mapped_column(
        ForeignKey("interns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="present"
    )  # present | absent | half_day | leave
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    recorded_by: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    intern = relationship("Intern", back_populates="attendance_records")
    recorder = relationship("User", foreign_keys=[recorded_by])


class InternNote(Base):
    """Authored note/comment on an intern profile."""

    __tablename__ = "intern_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    intern_id: Mapped[int] = mapped_column(
        ForeignKey("interns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    author_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )

    intern = relationship("Intern", back_populates="notes_list")
    author = relationship("User", back_populates="notes_authored")
