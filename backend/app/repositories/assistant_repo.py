import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.assistant import AssistantLog


class AssistantRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def create_log(
        self,
        *,
        user_id: int,
        mode: str,
        question: str,
        answer: str,
        tools_used: list[str],
    ) -> AssistantLog:
        log = AssistantLog(
            user_id=user_id,
            mode=mode,
            question=question,
            answer=answer,
            tools_used=json.dumps(tools_used),
        )
        self.db.add(log)
        self.db.commit()
        self.db.refresh(log)
        return log

    def list_logs(self, limit: int = 30) -> list[AssistantLog]:
        stmt = select(AssistantLog).order_by(AssistantLog.created_at.desc()).limit(limit)
        return list(self.db.scalars(stmt).all())
