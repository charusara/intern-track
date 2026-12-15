from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class LearningWeek(Base):
    """Curriculum learning week extracted from Training Material(1).xlsx or configured by Head."""

    __tablename__ = "learning_weeks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    week_number: Mapped[int] = mapped_column(Integer, unique=True, nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    programme_year: Mapped[int] = mapped_column(Integer, nullable=False, default=2027)
    week_start_date: Mapped[date] = mapped_column(Date, nullable=True)
    technologies: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    learning_objectives: Mapped[str] = mapped_column(Text, nullable=False, default="")
    study_instructions: Mapped[str] = mapped_column(Text, nullable=False, default="")
    material_markdown: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    topics: Mapped[list["LearningTopic"]] = relationship(
        back_populates="week", cascade="all, delete-orphan"
    )
    email_schedules = relationship("EmailSchedule", back_populates="week")


class LearningTopic(Base):
    """Exact topic row extracted from Training Material(1).xlsx worksheets."""

    __tablename__ = "learning_topics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    week_id: Mapped[int] = mapped_column(
        ForeignKey("learning_weeks.id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_sheet: Mapped[str] = mapped_column(
        String(64), nullable=False, default="SQL & Python", index=True
    )
    technology: Mapped[str] = mapped_column(String(128), nullable=False)
    topic_name: Mapped[str] = mapped_column(String(255), nullable=False)
    subtopics_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    comments: Mapped[str] = mapped_column(Text, nullable=False, default="")
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    week: Mapped[LearningWeek] = relationship(back_populates="topics")
    resources: Mapped[list["LearningResource"]] = relationship(
        back_populates="topic", cascade="all, delete-orphan"
    )


class LearningResource(Base):
    """Reference link mapped from Online Resource / Pre-Induction sheets."""

    __tablename__ = "learning_resources"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    topic_id: Mapped[int] = mapped_column(
        ForeignKey("learning_topics.id", ondelete="CASCADE"), nullable=True, index=True
    )
    source_sheet: Mapped[str] = mapped_column(
        String(64), nullable=False, default="Online Resource", index=True
    )
    technology: Mapped[str] = mapped_column(String(128), nullable=False)
    topic_name: Mapped[str] = mapped_column(String(255), nullable=False)
    subtopics_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    title: Mapped[str] = mapped_column(String(255), nullable=False, default="Reference Link")
    url: Mapped[str] = mapped_column(Text, nullable=False, default="")
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    topic: Mapped[LearningTopic] = relationship(back_populates="resources")


class LearningWorkbook(Base):
    """Training Material (.xlsx) binary stored in PostgreSQL so Week 1 attachments survive redeploys."""

    __tablename__ = "learning_workbooks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False, default="Training Material.xlsx")
    content_type: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
        default="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    file_bytes: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    uploaded_by: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
