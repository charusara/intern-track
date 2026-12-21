from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import (
    get_current_user,
    require_head,
)
from app.database import get_db
from app.models.user import User
from app.schemas.people import (
    AttendanceCreateRequest,
    AttendanceSummaryOut,
    BatchCreate,
    BatchResponse,
    BatchUpdate,
    ChangeMentorSlotRequest,
    DepartmentAllocationRequest,
    InternCreate,
    InternDetailResponse,
    InternNoteCreateRequest,
    InternNoteOut,
    InternResponse,
    InternStatusUpdateRequest,
    InternUpdate,
    PaginatedInternsResponse,
    PastePeopleImportRequest,
    PastePeoplePreviewRequest,
    PersonCreateRequest,
    UserCreate,
    UserResponse,
    UserUpdate,
)
from app.services import people_service

router = APIRouter(prefix="/people", tags=["people"])


@router.get("/users", response_model=list[UserResponse])
def list_users(
    include_inactive: bool = Query(default=True),
    role: str | None = Query(default=None),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.list_users(db, include_inactive=include_inactive, role=role)


@router.get("/mentors")
def list_mentors_for_filter(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return people_service.list_mentors_with_interns(db, requesting_user=current_user)


@router.post("/users", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(
    body: UserCreate,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.create_user(
        db,
        email=body.email,
        name=body.name,
        role=body.role,
        batch_ids=body.batch_ids,
        actor=actor,
    )


@router.get("/users/{user_id}/assigned-interns")
def list_mentor_assigned_interns(
    user_id: int,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.list_assigned_interns_for_mentor(db, user_id=user_id)


@router.get("/interns/exited", response_model=list[InternResponse])
def list_exited_interns(
    batch_id: int | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return people_service.list_exited_interns(
        db, requesting_user=current_user, batch_id=batch_id
    )


@router.patch("/users/{user_id}", response_model=UserResponse)
def update_user(
    user_id: int,
    body: UserUpdate,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.update_user(
        db,
        user_id=user_id,
        name=body.name,
        role=body.role,
        is_active=body.is_active,
        batch_ids=body.batch_ids,
        note=body.note,
        replacements=[r.model_dump() for r in body.replacements] if body.replacements is not None else None,
        actor=actor,
    )


@router.post("/persons", status_code=status.HTTP_201_CREATED)
def create_person(
    body: PersonCreateRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.create_person(
        db,
        role=body.role,
        name=body.name,
        email=body.email,
        batch_id=body.batch_id,
        batch_ids=body.batch_ids,
        start_date=body.start_date,
        end_date=body.end_date,
        status=body.status,
        internship_title=body.internship_title,
        actor=actor,
    )


@router.post("/import/preview")
def preview_paste_people(
    body: PastePeoplePreviewRequest,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.preview_paste_people(
        db,
        raw_text=body.raw_text,
        rows=[r.model_dump() for r in body.rows] if body.rows is not None else None,
        default_batch_id=body.default_batch_id,
    )


@router.post("/import", status_code=status.HTTP_201_CREATED)
def import_paste_people(
    body: PastePeopleImportRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.import_paste_people(
        db,
        rows=[r.model_dump() for r in body.rows],
        default_batch_id=body.default_batch_id,
        actor=actor,
    )


@router.get("/batches", response_model=list[BatchResponse])
def list_batches(
    include_inactive: bool = Query(default=True),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return people_service.list_batches(db, include_inactive=include_inactive)


@router.post("/batches", response_model=BatchResponse, status_code=status.HTTP_201_CREATED)
def create_batch(
    body: BatchCreate,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.create_batch(
        db,
        name=body.name,
        programme_year=body.programme_year,
        start_date=body.start_date,
        end_date=body.end_date,
        is_current=body.is_current,
        mentor_ids=body.mentor_ids,
        actor=actor,
    )


@router.patch("/batches/{batch_id}", response_model=BatchResponse)
def update_batch(
    batch_id: int,
    body: BatchUpdate,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.update_batch(
        db,
        batch_id=batch_id,
        actor=actor,
        **body.model_dump(exclude_unset=True),
    )


@router.get("/interns", response_model=list[InternResponse])
def list_interns(
    include_inactive: bool = Query(default=True),
    include_exited: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return people_service.list_interns_for_user(
        db,
        requesting_user=current_user,
        include_inactive=include_inactive,
        include_exited=include_exited,
    )


@router.get("/interns/search", response_model=PaginatedInternsResponse)
def search_interns(
    search: str = Query(default=""),
    batch_id: int | None = Query(default=None),
    mentor_id: int | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    include_inactive: bool = Query(default=True),
    include_exited: bool = Query(default=False),
    exited_only: bool = Query(default=False),
    sort_by: str = Query(default="name"),
    sort_dir: str = Query(default="asc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return people_service.search_interns_for_user(
        db,
        requesting_user=current_user,
        search=search,
        batch_id=batch_id,
        mentor_id=mentor_id,
        status=status_filter,
        include_inactive=include_inactive,
        include_exited=include_exited,
        exited_only=exited_only,
        sort_by=sort_by,
        sort_dir=sort_dir,
        page=page,
        page_size=page_size,
    )


@router.get("/interns/export")
def export_interns_csv(
    batch_id: int | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    include_exited: bool = Query(default=False),
    current_user: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    csv_bytes = people_service.export_interns_csv(
        db,
        requesting_user=current_user,
        batch_id=batch_id,
        status=status_filter,
        include_exited=include_exited,
    )
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="interntrack-interns.csv"'},
    )


@router.get("/interns/{intern_id}", response_model=InternDetailResponse)
def get_intern_detail(
    intern_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return people_service.get_intern_detail(
        db, requesting_user=current_user, intern_id=intern_id
    )


@router.post("/interns", response_model=InternResponse, status_code=status.HTTP_201_CREATED)
def create_intern(
    body: InternCreate,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.create_intern(
        db,
        name=body.name,
        email=body.email,
        start_date=body.start_date,
        end_date=body.end_date,
        intern_code=body.intern_code,
        internship_title=body.internship_title,
        status=body.status,
        batch_id=body.batch_id,
        department_allocation=body.department_allocation,
        mentor_id=body.mentor_id,
        second_mentor_id=body.second_mentor_id,
        notes=body.notes,
        exit_date=body.exit_date,
        exit_note=body.exit_note,
        actor=actor,
    )


@router.patch("/interns/{intern_id}", response_model=InternResponse)
def update_intern(
    intern_id: int,
    body: InternUpdate,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    payload = body.model_dump(exclude_unset=True)
    return people_service.update_intern(
        db,
        intern_id=intern_id,
        name=body.name,
        email=body.email,
        start_date=body.start_date,
        end_date=body.end_date,
        clear_end_date="end_date" in payload and payload["end_date"] is None,
        intern_code=body.intern_code,
        internship_title=body.internship_title,
        status=body.status,
        batch_id=body.batch_id,
        clear_batch_id="batch_id" in payload and payload["batch_id"] is None,
        department_allocation=body.department_allocation,
        clear_department_allocation="department_allocation" in payload
        and payload["department_allocation"] is None,
        mentor_id=body.mentor_id,
        clear_mentor_id="mentor_id" in payload and payload["mentor_id"] is None,
        second_mentor_id=body.second_mentor_id,
        clear_second_mentor_id="second_mentor_id" in payload
        and payload["second_mentor_id"] is None,
        notes=body.notes,
        is_active=body.is_active,
        exit_date=body.exit_date,
        exit_note=body.exit_note,
        reason=body.reason,
        actor=actor,
    )


@router.patch("/interns/{intern_id}/mentors", response_model=InternResponse)
def change_intern_mentor(
    intern_id: int,
    body: ChangeMentorSlotRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.change_intern_mentor(
        db,
        intern_id=intern_id,
        slot=body.slot,
        mentor_id=body.mentor_id,
        note=body.note,
        actor=actor,
    )


@router.put("/interns/{intern_id}/department-allocation", response_model=InternResponse)
def allocate_department(
    intern_id: int,
    body: DepartmentAllocationRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.update_department_allocation(
        db,
        intern_id=intern_id,
        department_allocation=body.department_allocation,
        actor=actor,
    )


@router.post("/interns/{intern_id}/status", response_model=InternResponse)
def update_intern_status(
    intern_id: int,
    body: InternStatusUpdateRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.transition_intern_status(
        db,
        intern_id=intern_id,
        new_status=body.status,
        reason=body.reason,
        end_date=body.end_date,
        exit_date=body.exit_date,
        exit_note=body.exit_note,
        actor=actor,
    )


@router.get("/interns/{intern_id}/attendance", response_model=AttendanceSummaryOut)
def get_attendance(
    intern_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return people_service.get_intern_attendance_summary(
        db, requesting_user=current_user, intern_id=intern_id
    )


@router.post("/interns/{intern_id}/attendance", response_model=AttendanceSummaryOut)
def record_attendance(
    intern_id: int,
    body: AttendanceCreateRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return people_service.record_intern_attendance(
        db,
        intern_id=intern_id,
        attendance_date=body.date,
        status=body.status,
        notes=body.notes,
        actor=actor,
    )


@router.post("/interns/{intern_id}/notes", response_model=InternNoteOut, status_code=status.HTTP_201_CREATED)
def add_note(
    intern_id: int,
    body: InternNoteCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return people_service.add_intern_note(
        db, intern_id=intern_id, content=body.content, actor=current_user
    )
