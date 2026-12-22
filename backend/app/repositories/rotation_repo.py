from collections import defaultdict
from datetime import date, datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.rotation import MentorAssignment, RotationBatch


class RotationRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_batches(self, cohort_batch_id: int | None = None) -> list[RotationBatch]:
        stmt = (
            select(RotationBatch)
            .options(selectinload(RotationBatch.assignments))
            .order_by(RotationBatch.id.desc())
        )
        if cohort_batch_id is not None:
            stmt = stmt.where(RotationBatch.cohort_batch_id == cohort_batch_id)
        return list(self.db.scalars(stmt).all())

    def get_prior_mentor_map(self, exclude_phase: int | None = None) -> dict[int, set[int]]:
        """Return intern_id -> set of mentor_ids assigned in earlier phases."""
        stmt = select(MentorAssignment)
        if exclude_phase is not None:
            stmt = stmt.where(MentorAssignment.phase < exclude_phase)
        rows = self.db.scalars(stmt).all()
        mapping: dict[int, set[int]] = defaultdict(set)
        for row in rows:
            mapping[row.intern_id].add(row.mentor_id)
        return dict(mapping)

    def get_latest_assignments_map(self) -> dict[int, MentorAssignment]:
        """Return intern_id -> most recent primary MentorAssignment."""
        stmt = (
            select(MentorAssignment)
            .where(MentorAssignment.mentor_role == "primary")
            .order_by(MentorAssignment.batch_id.asc(), MentorAssignment.id.asc())
        )
        rows = self.db.scalars(stmt).all()
        latest: dict[int, MentorAssignment] = {}
        for row in rows:
            latest[row.intern_id] = row
        return latest

    def get_latest_secondary_assignments_map(self) -> dict[int, MentorAssignment]:
        """Return intern_id -> most recent secondary MentorAssignment."""
        stmt = (
            select(MentorAssignment)
            .where(MentorAssignment.mentor_role == "secondary")
            .order_by(MentorAssignment.batch_id.asc(), MentorAssignment.id.asc())
        )
        rows = self.db.scalars(stmt).all()
        latest: dict[int, MentorAssignment] = {}
        for row in rows:
            latest[row.intern_id] = row
        return latest

    def get_intern_ids_for_mentor(self, mentor_id: int) -> set[int]:
        """Return intern IDs currently assigned (primary or secondary) to the given mentor."""
        latest_primary = self.get_latest_assignments_map()
        latest_secondary = self.get_latest_secondary_assignments_map()
        ids = {
            intern_id
            for intern_id, assignment in latest_primary.items()
            if assignment.mentor_id == mentor_id
        }
        ids |= {
            intern_id
            for intern_id, assignment in latest_secondary.items()
            if assignment.mentor_id == mentor_id
        }
        return ids

    def list_history_for_intern(self, intern_id: int) -> list[tuple[MentorAssignment, RotationBatch]]:
        stmt = (
            select(MentorAssignment, RotationBatch)
            .join(RotationBatch, MentorAssignment.batch_id == RotationBatch.id)
            .where(MentorAssignment.intern_id == intern_id)
            .order_by(RotationBatch.id.desc(), MentorAssignment.id.desc())
        )
        return list(self.db.execute(stmt).all())

    def close_active_assignments_for_slot(
        self,
        *,
        intern_id: int,
        mentor_role: str,
        end_date: date,
        mentor_id: int | None = None,
    ) -> int:
        """Close active mentor assignment dates for an intern/slot when changing mentors."""
        stmt = (
            select(MentorAssignment, RotationBatch)
            .join(RotationBatch, MentorAssignment.batch_id == RotationBatch.id)
            .where(
                MentorAssignment.intern_id == intern_id,
                MentorAssignment.mentor_role == mentor_role,
            )
            .order_by(RotationBatch.id.desc(), MentorAssignment.id.desc())
        )
        if mentor_id is not None:
            stmt = stmt.where(MentorAssignment.mentor_id == mentor_id)

        rows = list(self.db.execute(stmt).all())
        updated = 0
        for assign, batch in rows:
            eff_start = assign.period_start or batch.period_start
            eff_end = assign.period_end or batch.period_end
            if assign.period_end is None or (eff_end is not None and eff_end > end_date):
                assign.period_start = eff_start
                assign.period_end = max(eff_start, end_date)
                updated += 1
        return updated

    def create_batch_with_assignments(
        self,
        *,
        phase: int,
        cohort_batch_id: int | None,
        period_start: date,
        period_end: date,
        created_by: int,
        confirmed_by: int | None,
        assignments: list[dict],
        shuffle_seed: int | None = None,
        commit: bool = True,
    ) -> RotationBatch:
        now = datetime.now(timezone.utc)
        batch = RotationBatch(
            phase=phase,
            cohort_batch_id=cohort_batch_id,
            period_start=period_start,
            period_end=period_end,
            created_by=created_by,
            confirmed_by=confirmed_by or created_by,
            confirmed_at=now,
            shuffle_seed=shuffle_seed,
        )
        self.db.add(batch)
        self.db.flush()

        for item in assignments:
            self.db.add(
                MentorAssignment(
                    batch_id=batch.id,
                    intern_id=item["intern_id"],
                    mentor_id=item["mentor_id"],
                    phase=phase,
                    mentor_role=item.get("mentor_role", "primary"),
                    source=item.get("source", "shuffled"),
                    period_start=item.get("period_start"),
                    period_end=item.get("period_end"),
                )
            )
        if commit:
            self.db.commit()
            self.db.refresh(batch)
        else:
            self.db.flush()
        return batch
