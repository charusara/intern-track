from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    """Authorized system user with role-based access control."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Supported staff login roles: head, manager, mentor
    role: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    deactivated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=True)
    deactivation_note: Mapped[str] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    batch_links = relationship("BatchMentor", back_populates="mentor", cascade="all, delete-orphan")

    mentored_interns = relationship(
        "Intern", foreign_keys="Intern.mentor_id", back_populates="mentor"
    )
    second_mentored_interns = relationship(
        "Intern", foreign_keys="Intern.second_mentor_id", back_populates="second_mentor"
    )
    notes_authored = relationship("InternNote", back_populates="author")
    notifications = relationship(
        "Notification", back_populates="user", cascade="all, delete-orphan"
    )
    assistant_logs = relationship(
        "AssistantLog", back_populates="user", cascade="all, delete-orphan"
    )
