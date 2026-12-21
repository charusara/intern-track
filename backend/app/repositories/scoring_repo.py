from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.scoring import SubjectScore, Subtopic, SubtopicScore


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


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

    def upsert_subtopic_scores(
        self, entries: list[dict], *, commit: bool = True
    ) -> tuple[list[SubtopicScore], list[tuple[int, int | None, int]]]:
        """Upsert one current score per (intern_id, subtopic_id).

        Returns (saved_rows, changes) where changes holds (subtopic_id, old_score, new_score).
        """
        saved: list[SubtopicScore] = []
        changes: list[tuple[int, int | None, int]] = []
        now = _utcnow()
        for e in entries:
            stmt = select(SubtopicScore).where(
                SubtopicScore.intern_id == e["intern_id"],
                SubtopicScore.subtopic_id == e["subtopic_id"],
            )
            existing = self.db.scalar(stmt)
            if existing is not None:
                old_score = existing.score
                existing.score = e["score"]
                existing.max_score = e.get("max_score", 5)
                existing.mentor_id = e["mentor_id"]
                existing.saved_by = e.get("saved_by", e["mentor_id"])
                existing.assessment_date = e.get("assessment_date")
                existing.comment = e.get("comment", "")
                existing.updated_at = now
                existing.scored_at = now
                saved.append(existing)
                changes.append((e["subtopic_id"], old_score, e["score"]))
            else:
                row = SubtopicScore(
                    intern_id=e["intern_id"],
                    mentor_id=e["mentor_id"],
                    saved_by=e.get("saved_by", e["mentor_id"]),
                    subtopic_id=e["subtopic_id"],
                    score=e["score"],
                    max_score=e.get("max_score", 5),
                    assessment_date=e.get("assessment_date"),
                    comment=e.get("comment", ""),
                    scored_at=now,
                    updated_at=now,
                )
                self.db.add(row)
                saved.append(row)
                changes.append((e["subtopic_id"], None, e["score"]))
        if commit:
            self.db.commit()
            for r in saved:
                self.db.refresh(r)
        else:
            self.db.flush()
        return saved, changes

    def upsert_subject_scores(
        self, entries: list[dict], *, commit: bool = True
    ) -> tuple[list[SubjectScore], list[tuple[str, int | None, int]]]:
        """Upsert one current score per (intern_id, subject).

        Returns (saved_rows, changes) where changes holds (subject, old_score, new_score).
        """
        saved: list[SubjectScore] = []
        changes: list[tuple[str, int | None, int]] = []
        now = _utcnow()
        for e in entries:
            stmt = select(SubjectScore).where(
                SubjectScore.intern_id == e["intern_id"],
                SubjectScore.subject == e["subject"],
            )
            existing = self.db.scalar(stmt)
            if existing is not None:
                old_score = existing.score
                existing.score = e["score"]
                existing.max_score = e.get("max_score", 5)
                existing.mentor_id = e["mentor_id"]
                existing.saved_by = e.get("saved_by", e["mentor_id"])
                existing.assessment_date = e.get("assessment_date")
                existing.comment = e.get("comment", "")
                existing.updated_at = now
                existing.scored_at = now
                saved.append(existing)
                changes.append((e["subject"], old_score, e["score"]))
            else:
                row = SubjectScore(
                    intern_id=e["intern_id"],
                    mentor_id=e["mentor_id"],
                    saved_by=e.get("saved_by", e["mentor_id"]),
                    subject=e["subject"],
                    score=e["score"],
                    max_score=e.get("max_score", 5),
                    assessment_date=e.get("assessment_date"),
                    comment=e.get("comment", ""),
                    scored_at=now,
                    updated_at=now,
                )
                self.db.add(row)
                saved.append(row)
                changes.append((e["subject"], None, e["score"]))
        if commit:
            self.db.commit()
            for r in saved:
                self.db.refresh(r)
        else:
            self.db.flush()
        return saved, changes

    # Aliases for backward compatibility during transition
    def add_subtopic_scores(self, entries: list[dict]) -> list[SubtopicScore]:
        rows, _ = self.upsert_subtopic_scores(entries)
        return rows

    def add_subject_scores(self, entries: list[dict]) -> list[SubjectScore]:
        rows, _ = self.upsert_subject_scores(entries)
        return rows

    def list_subtopic_scores(
        self,
        intern_id: int | None = None,
        *,
        mentor_id: int | None = None,
    ) -> list[SubtopicScore]:
        stmt = select(SubtopicScore).order_by(
            SubtopicScore.updated_at.asc(), SubtopicScore.id.asc()
        )
        if intern_id is not None:
            stmt = stmt.where(SubtopicScore.intern_id == intern_id)
        if mentor_id is not None:
            stmt = stmt.where(SubtopicScore.mentor_id == mentor_id)
        return list(self.db.scalars(stmt).all())

    def list_subject_scores(
        self,
        intern_id: int | None = None,
        *,
        mentor_id: int | None = None,
    ) -> list[SubjectScore]:
        stmt = select(SubjectScore).order_by(
            SubjectScore.updated_at.asc(), SubjectScore.id.asc()
        )
        if intern_id is not None:
            stmt = stmt.where(SubjectScore.intern_id == intern_id)
        if mentor_id is not None:
            stmt = stmt.where(SubjectScore.mentor_id == mentor_id)
        return list(self.db.scalars(stmt).all())
