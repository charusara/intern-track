from collections import defaultdict
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain.leave import normalize_leave_type
from app.models.leave import LeaveRecord, WfhRecord


class LeaveRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_records(self, intern_id: int | None = None) -> list[LeaveRecord]:
        stmt = select(LeaveRecord).order_by(LeaveRecord.date.desc(), LeaveRecord.id.desc())
        if intern_id is not None:
            stmt = stmt.where(LeaveRecord.intern_id == intern_id)
        return list(self.db.scalars(stmt).all())

    def get_by_id(self, record_id: int) -> LeaveRecord | None:
        return self.db.get(LeaveRecord, record_id)

    def get_by_intern_and_date(self, intern_id: int, leave_date: date) -> LeaveRecord | None:
        stmt = select(LeaveRecord).where(
            LeaveRecord.intern_id == intern_id, LeaveRecord.date == leave_date
        )
        return self.db.scalar(stmt)

    def upsert(
        self,
        *,
        intern_id: int,
        leave_date: date,
        requested_date: date | None,
        day_type: str,
        category: str,
        days: float,
        approver: str,
        reason: str,
        comments: str,
        leave_type: str | None = None,
        half_day: bool | None = None,
    ) -> tuple[LeaveRecord, bool]:
        """Insert or update a leave record keyed by (intern_id, date). Returns (record, created)."""
        resolved_type = leave_type or normalize_leave_type(category)
        resolved_half = half_day if half_day is not None else (day_type == "half" or days == 0.5)
        existing = self.get_by_intern_and_date(intern_id, leave_date)
        if existing is None:
            record = LeaveRecord(
                intern_id=intern_id,
                date=leave_date,
                requested_date=requested_date,
                day_type=day_type,
                category=category,
                leave_type=resolved_type,
                half_day=resolved_half,
                days=days,
                approver=approver,
                reason=reason,
                comments=comments,
            )
            self.db.add(record)
            self.db.commit()
            self.db.refresh(record)
            return record, True

        existing.requested_date = requested_date
        existing.day_type = day_type
        existing.category = category
        existing.leave_type = resolved_type
        existing.half_day = resolved_half
        existing.days = days
        existing.approver = approver
        existing.reason = reason
        existing.comments = comments
        self.db.commit()
        self.db.refresh(existing)
        return existing, False

    def delete(self, record: LeaveRecord) -> None:
        self.db.delete(record)
        self.db.commit()

    def get_leave_days_by_intern(self) -> dict[int, float]:
        rows = self.list_records()
        totals: dict[int, float] = defaultdict(float)
        for row in rows:
            totals[row.intern_id] = round(totals[row.intern_id] + float(row.days), 2)
        return dict(totals)


class WfhRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_records(self, intern_id: int | None = None) -> list[WfhRecord]:
        stmt = select(WfhRecord).order_by(WfhRecord.date.desc(), WfhRecord.id.desc())
        if intern_id is not None:
            stmt = stmt.where(WfhRecord.intern_id == intern_id)
        return list(self.db.scalars(stmt).all())

    def get_by_id(self, record_id: int) -> WfhRecord | None:
        return self.db.get(WfhRecord, record_id)

    def get_by_intern_and_date(self, intern_id: int, wfh_date: date) -> WfhRecord | None:
        stmt = select(WfhRecord).where(
            WfhRecord.intern_id == intern_id, WfhRecord.date == wfh_date
        )
        return self.db.scalar(stmt)

    def upsert(
        self,
        *,
        intern_id: int,
        wfh_date: date,
        notes: str = "",
        recorded_by: int | None = None,
    ) -> tuple[WfhRecord, bool]:
        existing = self.get_by_intern_and_date(intern_id, wfh_date)
        if existing is None:
            rec = WfhRecord(
                intern_id=intern_id,
                date=wfh_date,
                notes=notes.strip(),
                recorded_by=recorded_by,
            )
            self.db.add(rec)
            self.db.commit()
            self.db.refresh(rec)
            return rec, True

        existing.notes = notes.strip()
        if recorded_by is not None:
            existing.recorded_by = recorded_by
        self.db.commit()
        self.db.refresh(existing)
        return existing, False

    def delete(self, record: WfhRecord) -> None:
        self.db.delete(record)
        self.db.commit()
