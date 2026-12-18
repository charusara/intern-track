from datetime import date, datetime, timezone

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Subtopic(Base):
    """Curriculum subtopic under Excel, SQL, or Python."""

    __tablename__ = "subtopics"
    __table_args__ = (
        UniqueConstraint("subject", "topic", "name", name="uq_subtopic_subject_topic_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    subject: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    topic: Mapped[str] = mapped_column(String(128), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    scores = relationship(
        "SubtopicScore", back_populates="subtopic", cascade="all, delete-orphan"
    )


class SubtopicScore(Base):
    """Historical subtopic assessment score entered by a mentor or Intern Head."""

    __tablename__ = "subtopic_scores"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    intern_id: Mapped[int] = mapped_column(
        ForeignKey("interns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    mentor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    subtopic_id: Mapped[int] = mapped_column(
        ForeignKey("subtopics.id", ondelete="CASCADE"), nullable=False, index=True
    )
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    max_score: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    phase: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    assessment_date: Mapped[date] = mapped_column(Date, nullable=True)
    comment: Mapped[str] = mapped_column(Text, nullable=False, default="")
    scored_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )

    intern = relationship("Intern", back_populates="subtopic_scores")
    mentor = relationship("User", foreign_keys=[mentor_id])
    subtopic = relationship("Subtopic", back_populates="scores")


class SubjectScore(Base):
    """Historical overall subject rating (Excel, SQL, Python) entered by mentor or Head."""

    __tablename__ = "subject_scores"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    intern_id: Mapped[int] = mapped_column(
        ForeignKey("interns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    mentor_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    subject: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    max_score: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    phase: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    assessment_date: Mapped[date] = mapped_column(Date, nullable=True)
    comment: Mapped[str] = mapped_column(Text, nullable=False, default="")
    scored_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )

    intern = relationship("Intern", back_populates="subject_scores")
    mentor = relationship("User", foreign_keys=[mentor_id])
