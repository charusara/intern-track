from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UseCase(Base):
    """Practical use-case assignment option (X + 2 per technology)."""

    __tablename__ = "use_cases"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("batches.id", ondelete="SET NULL"), nullable=True, index=True
    )
    technology: Mapped[str] = mapped_column(
        String(32), nullable=False, index=True
    )  # Excel | SQL | Python
    code: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    problem_statement: Mapped[str] = mapped_column(Text, nullable=False, default="")
    requirements: Mapped[str] = mapped_column(Text, nullable=False, default="")
    template_markdown: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    batch = relationship("Batch", back_populates="use_cases")
    assignments = relationship(
        "UseCaseAssignment", back_populates="use_case", cascade="all, delete-orphan"
    )


class UseCaseAssignment(Base):
    """Confirmed assignment of one practical use case to an intern."""

    __tablename__ = "use_case_assignments"
    __table_args__ = (
        UniqueConstraint("batch_id", "technology", "intern_id", name="uq_uc_batch_tech_intern"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("batches.id", ondelete="SET NULL"), nullable=True, index=True
    )
    technology: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    intern_id: Mapped[int] = mapped_column(
        ForeignKey("interns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    use_case_id: Mapped[int] = mapped_column(
        ForeignKey("use_cases.id", ondelete="CASCADE"), nullable=False, index=True
    )
    assignment_date: Mapped[date] = mapped_column(Date, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="shuffled")
    confirmed_by: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    batch = relationship("Batch", back_populates="use_case_assignments")
    intern = relationship("Intern", back_populates="use_case_assignments")
    use_case = relationship("UseCase", back_populates="assignments")
    confirmer = relationship("User", foreign_keys=[confirmed_by])
