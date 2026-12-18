from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Intern(Base):
    """Intern enrolled in the programme."""

    __tablename__ = "interns"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    intern_code: Mapped[str] = mapped_column(
        String(32), unique=True, index=True, nullable=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    internship_title: Mapped[str] = mapped_column(
        String(255), nullable=False, default="Data & Analytics Intern"
    )
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="selected", index=True
    )  # selected | active | completed | resigned | terminated
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("batches.id", ondelete="SET NULL"), nullable=True, index=True
    )
    department_allocation: Mapped[str] = mapped_column(
        String(64), nullable=True, index=True
    )  # Data Engineering | Power BI | Data Science (Head/Manager-only after 3 months)
    mentor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    second_mentor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=True)
    exit_date: Mapped[date] = mapped_column(Date, nullable=True)
    exit_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    batch = relationship("Batch", back_populates="interns")
    mentor = relationship("User", foreign_keys=[mentor_id], back_populates="mentored_interns")
    second_mentor = relationship(
        "User", foreign_keys=[second_mentor_id], back_populates="second_mentored_interns"
    )
    status_history = relationship(
        "InternshipStatusHistory", back_populates="intern", cascade="all, delete-orphan"
    )
    activities = relationship(
        "InternshipActivity", back_populates="intern", cascade="all, delete-orphan"
    )
    attendance_records = relationship(
        "AttendanceRecord", back_populates="intern", cascade="all, delete-orphan"
    )
    leave_records = relationship(
        "LeaveRecord", back_populates="intern", cascade="all, delete-orphan"
    )
    wfh_records = relationship(
        "WfhRecord", back_populates="intern", cascade="all, delete-orphan"
    )
    notes_list = relationship(
        "InternNote", back_populates="intern", cascade="all, delete-orphan"
    )
    subtopic_scores = relationship(
        "SubtopicScore", back_populates="intern", cascade="all, delete-orphan"
    )
    subject_scores = relationship(
        "SubjectScore", back_populates="intern", cascade="all, delete-orphan"
    )
    mentor_assignments = relationship(
        "MentorAssignment", back_populates="intern", cascade="all, delete-orphan"
    )
    use_case_assignments = relationship(
        "UseCaseAssignment", back_populates="intern", cascade="all, delete-orphan"
    )
