from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.user import User


class UserRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get_by_id(self, user_id: int) -> User | None:
        return self.db.get(User, user_id)

    def get_by_email(self, email: str) -> User | None:
        normalized = email.strip().lower()
        stmt = select(User).where(func.lower(User.email) == normalized)
        return self.db.scalar(stmt)

    def list_users(self, include_inactive: bool = True, role: str | None = None) -> list[User]:
        stmt = select(User).order_by(User.role.asc(), User.name.asc())
        if not include_inactive:
            stmt = stmt.where(User.is_active.is_(True))
        if role is not None:
            stmt = stmt.where(User.role == role)
        return list(self.db.scalars(stmt).all())

    def list_active_mentors(self) -> list[User]:
        stmt = (
            select(User)
            .where(User.role == "mentor", User.is_active.is_(True))
            .order_by(User.name.asc())
        )
        return list(self.db.scalars(stmt).all())

    def create(
        self,
        *,
        email: str,
        name: str,
        role: str,
        is_active: bool = True,
    ) -> User:
        user = User(
            email=email.strip().lower(),
            name=name.strip(),
            role=role,
            is_active=is_active,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def update(self, user: User, **fields) -> User:
        for key, value in fields.items():
            if key == "deactivated_at":
                setattr(user, key, value)
            elif value is not None:
                if key == "email":
                    value = value.strip().lower()
                elif key == "name":
                    value = value.strip()
                setattr(user, key, value)
        self.db.commit()
        self.db.refresh(user)
        return user
