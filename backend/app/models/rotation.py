from datetime import date, datetime, timezone

from sqlalchemy import BigInteger, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class RotationBatch(Base):
    """One approved mentor allocation/rotation batch covering a phase."""

    __tablename__ = "rotation_batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    phase: Mapped[int] = mapped_column(Integer, nullable=False)  # 1 or 2
    cohort_batch_id: Mapped[int] = mapped_column(
        ForeignKey("batches.id", ondelete="SET NULL"), nullable=True, index=True
    )
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    created_by: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_by: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    shuffle_seed: Mapped[int] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    cohort_batch = relationship("Batch", back_populates="rotation_batches")
    creator = relationship("User", foreign_keys=[created_by])
    confirmer = relationship("User", foreign_keys=[confirmed_by])
    assignments: Mapped[list["MentorAssignment"]] = relationship(
        back_populates="batch", cascade="all, delete-orphan"
    )


class MentorAssignment(Base):
    """Assignment of one intern to one mentor (primary or secondary) within a rotation batch."""

    __tablename__ = "mentor_assignments"
    __table_args__ = (
        UniqueConstraint("batch_id", "intern_id", "mentor_role", name="uq_batch_intern_role"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("rotation_batches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    intern_id: Mapped[int] = mapped_column(
        ForeignKey("interns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    mentor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    phase: Mapped[int] = mapped_column(Integer, nullable=False)
    mentor_role: Mapped[str] = mapped_column(String(16), nullable=False, default="primary")
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="shuffled")
    period_start: Mapped[date] = mapped_column(Date, nullable=True)
    period_end: Mapped[date] = mapped_column(Date, nullable=True)

    batch: Mapped[RotationBatch] = relationship(back_populates="assignments")
    intern = relationship("Intern", back_populates="mentor_assignments")
    mentor = relationship("User", foreign_keys=[mentor_id])
