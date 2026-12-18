from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.scoring import SubjectScore, Subtopic, SubtopicScore


class ScoringRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_subtopics(self, include_inactive: bool = False) -> list[Subtopic]:
        stmt = select(Subtopic).order_by(
            Subtopic.subject.asc(), Subtopic.display_order.asc(), Subtopic.id.asc()
        )
        if not include_inactive:
            stmt = stmt.where(Subtopic.is_active.is_(True))
        return list(self.db.scalars(stmt).all())

    def get_subtopic_by_id(self, subtopic_id: int) -> Subtopic | None:
        return self.db.get(Subtopic, subtopic_id)

    def create_subtopic(
        self, *, subject: str, topic: str, name: str, display_order: int = 0
    ) -> Subtopic:
        subtopic = Subtopic(
            subject=subject.strip(),
            topic=topic.strip(),
            name=name.strip(),
            display_order=display_order,
            is_active=True,
        )
        self.db.add(subtopic)
        self.db.commit()
        self.db.refresh(subtopic)
        return subtopic

    def update_subtopic(self, subtopic: Subtopic, **fields) -> Subtopic:
        for key, value in fields.items():
            if value is not None:
                setattr(subtopic, key, value.strip() if isinstance(value, str) else value)
        self.db.commit()
        self.db.refresh(subtopic)
        return subtopic

    def add_subtopic_scores(self, entries: list[dict]) -> list[SubtopicScore]:
        rows = [
            SubtopicScore(
                intern_id=e["intern_id"],
                mentor_id=e["mentor_id"],
                subtopic_id=e["subtopic_id"],
                score=e["score"],
                max_score=e.get("max_score", 5),
                phase=e.get("phase", 1),
                assessment_date=e.get("assessment_date"),
                comment=e.get("comment", ""),
            )
            for e in entries
        ]
        self.db.add_all(rows)
        self.db.commit()
        for r in rows:
            self.db.refresh(r)
        return rows

    def add_subject_scores(self, entries: list[dict]) -> list[SubjectScore]:
        rows = [
            SubjectScore(
                intern_id=e["intern_id"],
                mentor_id=e["mentor_id"],
                subject=e["subject"],
                score=e["score"],
                max_score=e.get("max_score", 5),
                phase=e.get("phase", 1),
                assessment_date=e.get("assessment_date"),
                comment=e.get("comment", ""),
            )
            for e in entries
        ]
        self.db.add_all(rows)
        self.db.commit()
        for r in rows:
            self.db.refresh(r)
        return rows

    def list_subtopic_scores(
        self,
        intern_id: int | None = None,
        *,
        mentor_id: int | None = None,
        phase: int | None = None,
    ) -> list[SubtopicScore]:
        stmt = select(SubtopicScore).order_by(
            SubtopicScore.scored_at.asc(), SubtopicScore.id.asc()
        )
        if intern_id is not None:
            stmt = stmt.where(SubtopicScore.intern_id == intern_id)
        if mentor_id is not None:
            stmt = stmt.where(SubtopicScore.mentor_id == mentor_id)
        if phase is not None:
            stmt = stmt.where(SubtopicScore.phase == phase)
        return list(self.db.scalars(stmt).all())

    def list_subject_scores(
        self,
        intern_id: int | None = None,
        *,
        mentor_id: int | None = None,
        phase: int | None = None,
    ) -> list[SubjectScore]:
        stmt = select(SubjectScore).order_by(
            SubjectScore.scored_at.asc(), SubjectScore.id.asc()
        )
        if intern_id is not None:
            stmt = stmt.where(SubjectScore.intern_id == intern_id)
        if mentor_id is not None:
            stmt = stmt.where(SubjectScore.mentor_id == mentor_id)
        if phase is not None:
            stmt = stmt.where(SubjectScore.phase == phase)
        return list(self.db.scalars(stmt).all())
