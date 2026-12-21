from datetime import date

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.domain.dates import is_intern_active_in_period, is_intern_active_on
from app.domain.lifecycle import EXITED_STATUSES, is_exited_status
from app.models.batch import AttendanceRecord, Batch, BatchMentor, InternNote
from app.models.intern import Intern
from app.models.user import User


class InternRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    # --- Batches ---
    def list_batches(self, include_inactive: bool = True) -> list[Batch]:
        stmt = select(Batch).order_by(Batch.start_date.asc(), Batch.id.asc())
        if not include_inactive:
            stmt = stmt.where(Batch.is_active.is_(True))
        return list(self.db.scalars(stmt).all())

    def get_batch_by_id(self, batch_id: int) -> Batch | None:
        return self.db.get(Batch, batch_id)

    def get_batch_by_name(self, name: str) -> Batch | None:
        stmt = select(Batch).where(func.lower(Batch.name) == name.strip().lower())
        return self.db.scalar(stmt)

    def create_batch(
        self,
        *,
        name: str,
        programme_year: int,
        start_date: date,
        end_date: date | None = None,
        is_current: bool = False,
        mentor_ids: list[int] | None = None,
    ) -> Batch:
        if is_current:
            for existing in self.db.scalars(select(Batch).where(Batch.is_current.is_(True))).all():
                existing.is_current = False
        batch = Batch(
            name=name.strip(),
            programme_year=programme_year,
            start_date=start_date,
            end_date=end_date,
            is_active=True,
            is_current=is_current,
        )
        self.db.add(batch)
        self.db.commit()
        self.db.refresh(batch)
        if mentor_ids:
            self.set_batch_mentors(batch.id, mentor_ids)
        return batch

    def update_batch(self, batch: Batch, **fields) -> Batch:
        mentor_ids = fields.pop("mentor_ids", None)
        if fields.get("is_current") is True:
            for existing in self.db.scalars(
                select(Batch).where(Batch.is_current.is_(True), Batch.id != batch.id)
            ).all():
                existing.is_current = False
        for key, value in fields.items():
            if value is not None:
                setattr(batch, key, value.strip() if isinstance(value, str) else value)
        self.db.commit()
        self.db.refresh(batch)
        if mentor_ids is not None:
            self.set_batch_mentors(batch.id, mentor_ids)
        return batch

    def get_batch_mentor_ids(self, batch_id: int) -> list[int]:
        rows = list(
            self.db.scalars(
                select(BatchMentor.mentor_id).where(BatchMentor.batch_id == batch_id)
            ).all()
        )
        return rows

    def list_batch_mentors_map(self) -> dict[int, list[int]]:
        out: dict[int, list[int]] = {}
        for link in self.db.scalars(select(BatchMentor)).all():
            out.setdefault(link.batch_id, []).append(link.mentor_id)
        return out

    def list_mentor_batches_map(self) -> dict[int, list[int]]:
        out: dict[int, list[int]] = {}
        for link in self.db.scalars(select(BatchMentor)).all():
            out.setdefault(link.mentor_id, []).append(link.batch_id)
        return out

    def set_batch_mentors(self, batch_id: int, mentor_ids: list[int]) -> list[int]:
        self.db.execute(delete(BatchMentor).where(BatchMentor.batch_id == batch_id))
        unique_ids = list(dict.fromkeys(mentor_ids))
        for mid in unique_ids:
            self.db.add(BatchMentor(batch_id=batch_id, mentor_id=mid))
        self.db.commit()
        return unique_ids

    def set_mentor_batches(self, mentor_id: int, batch_ids: list[int]) -> list[int]:
        self.db.execute(delete(BatchMentor).where(BatchMentor.mentor_id == mentor_id))
        unique_ids = list(dict.fromkeys(batch_ids))
        for bid in unique_ids:
            self.db.add(BatchMentor(batch_id=bid, mentor_id=mentor_id))
        self.db.commit()
        return unique_ids

    # --- Interns ---
    def get_by_id(self, intern_id: int) -> Intern | None:
        return self.db.get(Intern, intern_id)

    def get_by_email(self, email: str) -> Intern | None:
        normalized = email.strip().lower()
        stmt = select(Intern).where(func.lower(Intern.email) == normalized)
        return self.db.scalar(stmt)

    def get_by_code(self, code: str) -> Intern | None:
        normalized = code.strip().upper()
        stmt = select(Intern).where(func.upper(Intern.intern_code) == normalized)
        return self.db.scalar(stmt)

    def get_by_name_ci(self, name: str) -> Intern | None:
        normalized = name.strip().lower()
        stmt = select(Intern).where(func.lower(Intern.name) == normalized)
        return self.db.scalar(stmt)

    def generate_next_code(self, year: int = 2027) -> str:
        prefix = f"INT-{year}-"
        stmt = select(Intern.intern_code).where(Intern.intern_code.like(f"{prefix}%"))
        codes = list(self.db.scalars(stmt).all())
        max_num = 0
        for c in codes:
            if not c:
                continue
            try:
                num = int(c.rsplit("-", 1)[-1])
                if num > max_num:
                    max_num = num
            except ValueError:
                continue
        return f"{prefix}{max_num + 1:03d}"

    def list_interns(self, include_inactive: bool = True, include_exited: bool = True) -> list[Intern]:
        stmt = select(Intern).order_by(Intern.name.asc())
        if not include_inactive:
            stmt = stmt.where(Intern.is_active.is_(True))
        if not include_exited:
            stmt = stmt.where(~Intern.status.in_(tuple(EXITED_STATUSES)))
        return list(self.db.scalars(stmt).all())

    def search_interns(
        self,
        *,
        search: str = "",
        batch_id: int | None = None,
        mentor_id: int | None = None,
        status: str | None = None,
        include_inactive: bool = True,
        include_exited: bool = False,
        exited_only: bool = False,
        sort_by: str = "name",
        sort_dir: str = "asc",
        page: int = 1,
        page_size: int = 20,
        allowed_intern_ids: set[int] | None = None,
    ) -> tuple[list[Intern], int]:
        stmt = select(Intern)

        if not include_inactive:
            stmt = stmt.where(Intern.is_active.is_(True))
        if exited_only:
            stmt = stmt.where(Intern.status.in_(tuple(EXITED_STATUSES)))
        elif not include_exited and not is_exited_status(status):
            stmt = stmt.where(~Intern.status.in_(tuple(EXITED_STATUSES)))
        if allowed_intern_ids is not None:
            if not allowed_intern_ids:
                return [], 0
            stmt = stmt.where(Intern.id.in_(allowed_intern_ids))
        if batch_id is not None:
            stmt = stmt.where(Intern.batch_id == batch_id)
        if mentor_id is not None:
            stmt = stmt.where(
                or_(Intern.mentor_id == mentor_id, Intern.second_mentor_id == mentor_id)
            )
        if status:
            stmt = stmt.where(Intern.status == status.strip().lower())
        if search.strip():
            term = f"%{search.strip().lower()}%"
            matching_mentor_ids = list(
                self.db.scalars(
                    select(User.id).where(func.lower(User.name).like(term))
                ).all()
            )
            conds = [
                func.lower(Intern.name).like(term),
                func.lower(Intern.email).like(term),
                func.lower(func.coalesce(Intern.intern_code, "")).like(term),
                func.lower(Intern.internship_title).like(term),
            ]
            if matching_mentor_ids:
                conds.append(Intern.mentor_id.in_(matching_mentor_ids))
                conds.append(Intern.second_mentor_id.in_(matching_mentor_ids))
            stmt = stmt.where(or_(*conds))

        count_stmt = select(func.count()).select_from(stmt.subquery())
        total = int(self.db.scalar(count_stmt) or 0)

        sort_map = {
            "name": Intern.name,
            "start_date": Intern.start_date,
            "end_date": Intern.end_date,
            "status": Intern.status,
            "intern_code": Intern.intern_code,
            "created_at": Intern.created_at,
        }
        col = sort_map.get(sort_by, Intern.name)
        stmt = stmt.order_by(col.desc() if sort_dir == "desc" else col.asc(), Intern.id.asc())

        offset = (max(1, page) - 1) * page_size
        stmt = stmt.offset(offset).limit(page_size)
        items = list(self.db.scalars(stmt).all())
        return items, total

    def list_active_on(self, on_date: date) -> list[Intern]:
        interns = self.list_interns(include_inactive=False)
        return [
            i
            for i in interns
            if i.status in {"active", "selected"}
            and is_intern_active_on(i.start_date, i.end_date, i.is_active, on_date)
        ]

    def list_active_in_period(
        self, period_start: date, period_end: date, *, batch_id: int | None = None
    ) -> list[Intern]:
        interns = self.list_interns(include_inactive=False)
        return [
            i
            for i in interns
            if i.status in {"active", "selected"}
            and (batch_id is None or i.batch_id == batch_id)
            and is_intern_active_in_period(
                i.start_date, i.end_date, i.is_active, period_start, period_end
            )
        ]

    def create(
        self,
        *,
        name: str,
        email: str,
        start_date: date,
        end_date: date | None = None,
        intern_code: str | None = None,
        internship_title: str = "Data & Analytics Intern",
        status: str = "selected",
        batch_id: int | None = None,
        department_allocation: str | None = None,
        mentor_id: int | None = None,
        second_mentor_id: int | None = None,
        notes: str = "",
        is_active: bool = True,
        exit_date: date | None = None,
        exit_note: str = "",
    ) -> Intern:
        code = intern_code.strip().upper() if intern_code else self.generate_next_code(start_date.year)
        intern = Intern(
            intern_code=code,
            name=name.strip(),
            email=email.strip().lower(),
            internship_title=internship_title.strip(),
            status=status,
            batch_id=batch_id,
            department_allocation=department_allocation,
            mentor_id=mentor_id,
            second_mentor_id=second_mentor_id,
            start_date=start_date,
            end_date=end_date,
            notes=notes.strip(),
            is_active=is_active,
            exit_date=exit_date,
            exit_note=exit_note.strip(),
        )
        self.db.add(intern)
        self.db.commit()
        self.db.refresh(intern)
        return intern

    def update(self, intern: Intern, **fields) -> Intern:
        nullable_keys = {
            "end_date",
            "exit_date",
            "batch_id",
            "department_allocation",
            "mentor_id",
            "second_mentor_id",
        }
        for key, value in fields.items():
            if key in nullable_keys:
                setattr(intern, key, value)
            elif value is not None:
                if key == "email":
                    value = value.strip().lower()
                elif key == "intern_code":
                    value = value.strip().upper()
                elif isinstance(value, str):
                    value = value.strip()
                setattr(intern, key, value)
        self.db.commit()
        self.db.refresh(intern)
        return intern

    # --- Attendance ---
    def list_attendance(self, intern_id: int | None = None) -> list[AttendanceRecord]:
        stmt = select(AttendanceRecord).order_by(
            AttendanceRecord.date.desc(), AttendanceRecord.id.desc()
        )
        if intern_id is not None:
            stmt = stmt.where(AttendanceRecord.intern_id == intern_id)
        return list(self.db.scalars(stmt).all())

    def upsert_attendance(
        self,
        *,
        intern_id: int,
        attendance_date: date,
        status: str,
        notes: str,
        recorded_by: int | None,
    ) -> AttendanceRecord:
        stmt = select(AttendanceRecord).where(
            AttendanceRecord.intern_id == intern_id,
            AttendanceRecord.date == attendance_date,
        )
        existing = self.db.scalar(stmt)
        if existing is None:
            rec = AttendanceRecord(
                intern_id=intern_id,
                date=attendance_date,
                status=status,
                notes=notes.strip(),
                recorded_by=recorded_by,
            )
            self.db.add(rec)
        else:
            existing.status = status
            existing.notes = notes.strip()
            existing.recorded_by = recorded_by
            rec = existing
        self.db.commit()
        self.db.refresh(rec)
        return rec

    # --- Notes ---
    def list_notes(self, intern_id: int) -> list[InternNote]:
        stmt = (
            select(InternNote)
            .where(InternNote.intern_id == intern_id)
            .order_by(InternNote.created_at.desc(), InternNote.id.desc())
        )
        return list(self.db.scalars(stmt).all())

    def add_note(self, *, intern_id: int, author_id: int | None, content: str) -> InternNote:
        note = InternNote(
            intern_id=intern_id,
            author_id=author_id,
            content=content.strip(),
        )
        self.db.add(note)
        self.db.commit()
        self.db.refresh(note)
        return note
