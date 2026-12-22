import base64

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.adapters.gmail import GmailAdapter
from app.api.deps import get_gmail_adapter, require_head
from app.database import get_db
from app.models.user import User
from app.schemas.learning_plan import (
    BulkRecipientImportRequest,
    CalendarRecalculateRequest,
    EmailPreviewRequest,
    EmailRecipientCreate,
    EmailRecipientOut,
    EmailRecipientUpdate,
    EmailScheduleCreateRequest,
    EmailScheduleResponse,
    EmailScheduleUpdateRequest,
    EmailTestSendRequest,
    LearningWeekDetail,
    LearningWeekSummary,
    LearningWeekUpdate,
    UnifiedEmailPreviewRequest,
    UnifiedEmailSendRequest,
    UseCaseConfirmRequest,
    UseCaseCreateRequest,
    UseCaseGenerateRequest,
    UseCaseItemOut,
    UseCaseSendEmailsRequest,
    UseCaseShuffleRequest,
    UseCaseTemplateUpdateRequest,
    UseCaseUpdateRequest,
    WorkbookGridSaveRequest,
    WorkbookUploadRequest,
)
from app.services import learning_plan_service, use_case_service

router = APIRouter(prefix="/learning-plan", tags=["learning-plan"])


# ==============================================================================
# Curriculum Weeks, All 4 Workbook Sheets & Weekly Document Generation
# ==============================================================================
@router.get("/sheets")
def get_workbook_sheets(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.get_workbook_sheets(db)


@router.get("/workbook")
def get_workbook_metadata(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.get_workbook_info(db)


@router.get("/workbook/download")
def download_workbook_file(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    filename, content, media_type = learning_plan_service.get_workbook_file(db)
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/workbook")
def replace_workbook_file(
    body: WorkbookUploadRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    content = base64.b64decode(body.content_base64, validate=True)
    return learning_plan_service.replace_workbook_file(
        db,
        filename=body.filename,
        content_type=body.content_type,
        file_bytes=content,
        actor=actor,
    )


@router.get("/workbook/grid")
def get_workbook_grid(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.get_workbook_grid(db)


@router.put("/workbook/grid")
def save_workbook_grid(
    body: WorkbookGridSaveRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.save_workbook_grid(
        db,
        sheets=[s.model_dump() for s in body.sheets],
        filename=body.filename,
        actor=actor,
    )


@router.get("/weeks", response_model=list[LearningWeekSummary])
def list_weeks(
    batch_id: int | None = Query(default=None),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.list_weeks(db, batch_id=batch_id)


@router.get("/weeks/{week_number}", response_model=LearningWeekDetail)
def get_week_detail(
    week_number: int,
    batch_id: int | None = Query(default=None),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.get_week_detail(db, week_number=week_number, batch_id=batch_id)


@router.patch("/weeks/{week_number}", response_model=LearningWeekDetail)
def update_week(
    week_number: int,
    body: LearningWeekUpdate,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.update_week(
        db,
        week_number=week_number,
        actor=actor,
        **body.model_dump(exclude_unset=True),
    )


@router.post("/calendar/recalculate", response_model=list[LearningWeekSummary])
def recalculate_calendar(
    body: CalendarRecalculateRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.recalculate_calendar(
        db,
        batch_id=body.batch_id,
        programme_year=body.programme_year,
        batch_start_date=body.batch_start_date,
        actor=actor,
    )


@router.get("/weeks/{week_number}/download")
def download_week_material(
    week_number: int,
    format: str = Query(default="pdf"),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    filename, content, media_type = learning_plan_service.generate_weekly_document(
        db, week_number=week_number, fmt=format
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/weeks/{week_number}/attachment/preview")
def preview_cumulative_week_attachment(
    week_number: int,
    batch_id: int | None = Query(default=None),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.build_cumulative_attachment_preview(
        db, week_number=week_number, batch_id=batch_id
    )


@router.get("/weeks/{week_number}/attachment/download")
def download_cumulative_week_attachment(
    week_number: int,
    batch_id: int | None = Query(default=None),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    filename, content, media_type = learning_plan_service.build_cumulative_attachment_file(
        db, week_number=week_number, batch_id=batch_id
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ==============================================================================
# Recipients & Scheduled Weekly Emails
# ==============================================================================
@router.get("/recipients")
def list_recipients(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.list_recipients(db)


@router.post("/recipients", response_model=EmailRecipientOut, status_code=status.HTTP_201_CREATED)
def create_recipient(
    body: EmailRecipientCreate,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.create_recipient(
        db, name=body.name, email=body.email, recipient_type=body.recipient_type
    )


@router.patch("/recipients/{recipient_id}", response_model=EmailRecipientOut)
def update_recipient(
    recipient_id: int,
    body: EmailRecipientUpdate,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.update_recipient(
        db, recipient_id=recipient_id, **body.model_dump(exclude_unset=True)
    )


@router.delete("/recipients/{recipient_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recipient(
    recipient_id: int,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    learning_plan_service.delete_recipient(db, recipient_id=recipient_id)


@router.post("/recipients/import-sheet")
def import_recipients_from_sheet(
    body: BulkRecipientImportRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.bulk_import_recipients(
        db,
        recipients=[r.model_dump() for r in body.recipients],
        actor=actor,
    )


@router.post("/emails/preview")
def preview_weekly_email(
    body: EmailPreviewRequest,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.preview_weekly_email(
        db,
        week_number=body.week_number,
        batch_id=body.batch_id,
        recipient_emails=body.recipient_emails,
        subject=body.subject,
        body=body.body,
        attach_material=body.attach_material,
    )


@router.post("/emails/unified-preview")
def preview_unified_email(
    body: UnifiedEmailPreviewRequest,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.preview_unified_email(
        db,
        week_number=body.week_number,
        batch_id=body.batch_id,
        subject=body.subject,
        body=body.body,
        recipient_emails=body.recipient_emails,
        preview_recipient_email=body.preview_recipient_email,
        preview_row_data=body.preview_row_data,
        sheet_columns=body.sheet_columns,
        sheet_rows=body.sheet_rows,
        attach_material=body.attach_material,
        attachment_source=body.attachment_source,
    )


@router.post("/emails/unified-send", response_model=EmailScheduleResponse, status_code=status.HTTP_201_CREATED)
def send_or_schedule_unified_email(
    body: UnifiedEmailSendRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
    gmail_adapter: GmailAdapter = Depends(get_gmail_adapter),
):
    return learning_plan_service.send_or_schedule_unified_email(
        db,
        week_number=body.week_number,
        batch_id=body.batch_id,
        subject=body.subject,
        body=body.body,
        recipient_emails=body.recipient_emails,
        scheduled_for=body.scheduled_for,
        send_immediately=body.send_immediately,
        attach_material=body.attach_material,
        attachment_source=body.attachment_source,
        sheet_columns=body.sheet_columns,
        sheet_rows=body.sheet_rows,
        fallback_row_data=body.fallback_row_data,
        actor=actor,
        gmail_adapter=gmail_adapter,
    )


@router.post("/emails/send-test")
def send_test_weekly_email(
    body: EmailTestSendRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
    gmail_adapter: GmailAdapter = Depends(get_gmail_adapter),
):
    return learning_plan_service.send_test_weekly_email(
        db,
        week_number=body.week_number,
        actor=actor,
        gmail_adapter=gmail_adapter,
        recipient_email=body.recipient_email,
        preview_recipient_name=body.preview_recipient_name,
        subject=body.subject,
        body=body.body,
        batch_id=body.batch_id,
        attach_material=body.attach_material,
        attachment_source=body.attachment_source,
        preview_row_data=body.preview_row_data,
        sheet_columns=body.sheet_columns,
        sheet_rows=body.sheet_rows,
    )


@router.get("/emails/schedules", response_model=list[EmailScheduleResponse])
def list_email_schedules(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.list_email_schedules(db)


@router.post("/emails/schedules", response_model=EmailScheduleResponse, status_code=status.HTTP_201_CREATED)
def create_email_schedule(
    body: EmailScheduleCreateRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
    gmail_adapter: GmailAdapter = Depends(get_gmail_adapter),
):
    return learning_plan_service.create_email_schedule(
        db,
        week_number=body.week_number,
        subject=body.subject,
        body=body.body,
        recipient_emails=body.recipient_emails,
        scheduled_for=body.scheduled_for,
        attachments=body.attachments,
        send_immediately=body.send_immediately,
        batch_id=body.batch_id,
        actor=actor,
        gmail_adapter=gmail_adapter,
    )


@router.patch("/emails/schedules/{schedule_id}", response_model=EmailScheduleResponse)
def update_email_schedule(
    schedule_id: int,
    body: EmailScheduleUpdateRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.update_email_schedule(
        db,
        schedule_id=schedule_id,
        actor=actor,
        **body.model_dump(exclude_unset=True),
    )


@router.post("/emails/schedules/{schedule_id}/send-now", response_model=EmailScheduleResponse)
def send_schedule_now(
    schedule_id: int,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
    gmail_adapter: GmailAdapter = Depends(get_gmail_adapter),
):
    return learning_plan_service.dispatch_schedule_by_id(
        db, schedule_id=schedule_id, gmail_adapter=gmail_adapter, actor=actor
    )


@router.post("/emails/schedules/{schedule_id}/cancel", response_model=EmailScheduleResponse)
def cancel_email_schedule(
    schedule_id: int,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return learning_plan_service.update_email_schedule(
        db, schedule_id=schedule_id, actor=actor, status="cancelled"
    )


@router.get("/emails/schedules/{schedule_id}/attachment")
def download_schedule_attachment(
    schedule_id: int,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    filename, content, media_type = learning_plan_service.get_schedule_attachment_file(
        db, schedule_id=schedule_id
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/emails/dispatch-due")
def dispatch_due_emails(
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
    gmail_adapter: GmailAdapter = Depends(get_gmail_adapter),
):
    return learning_plan_service.dispatch_due_email_schedules(db, gmail_adapter=gmail_adapter)


# ==============================================================================
# Three Practical Use-Case Weeks (Excel, SQL, Python)
# ==============================================================================
@router.get("/use-cases")
def list_use_cases(
    batch_id: int | None = Query(default=None),
    technology: str | None = Query(default=None),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return use_case_service.list_use_cases_and_assignments(
        db, batch_id=batch_id, technology=technology
    )


@router.post("/use-cases", response_model=UseCaseItemOut, status_code=status.HTTP_201_CREATED)
def create_use_case(
    body: UseCaseCreateRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return use_case_service.create_use_case(
        db,
        batch_id=body.batch_id,
        technology=body.technology,
        title=body.title,
        problem_statement=body.problem_statement,
        requirements=body.requirements,
        is_active=body.is_active,
        actor=actor,
    )


@router.post("/use-cases/generate")
def generate_use_cases(
    body: UseCaseGenerateRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return use_case_service.generate_use_cases_for_technology(
        db, batch_id=body.batch_id, technology=body.technology, actor=actor
    )


@router.patch("/use-cases/{use_case_id}", response_model=UseCaseItemOut)
def update_use_case(
    use_case_id: int,
    body: UseCaseUpdateRequest,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return use_case_service.update_use_case(
        db, use_case_id=use_case_id, **body.model_dump(exclude_unset=True)
    )


@router.put("/use-cases/template")
def update_technology_template(
    body: UseCaseTemplateUpdateRequest,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    updated_count = use_case_service.update_technology_template(
        db,
        batch_id=body.batch_id,
        technology=body.technology,
        template_markdown=body.template_markdown,
    )
    return {"updated": updated_count}


@router.post("/use-cases/shuffle")
def shuffle_use_cases(
    body: UseCaseShuffleRequest,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return use_case_service.shuffle_use_cases_preview(
        db, batch_id=body.batch_id, technology=body.technology
    )


@router.post("/use-cases/confirm")
def confirm_use_cases(
    body: UseCaseConfirmRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return use_case_service.confirm_use_case_assignments(
        db,
        batch_id=body.batch_id,
        technology=body.technology,
        assignments=[a.model_dump() for a in body.assignments],
        actor=actor,
    )


@router.get("/use-cases/export")
def export_use_cases_csv(
    batch_id: int | None = Query(default=None),
    technology: str = Query(default="ALL"),
    include_exited: bool = Query(default=False),
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    csv_bytes = use_case_service.export_use_cases_csv(
        db, batch_id=batch_id, technology=technology, include_exited=include_exited
    )
    fname = f"interntrack-use-cases-{technology.lower()}.csv"
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@router.post("/use-cases/preview-emails")
def preview_use_case_emails(
    body: UseCaseShuffleRequest,
    _: User = Depends(require_head),
    db: Session = Depends(get_db),
):
    return {
        "previews": use_case_service.preview_use_case_emails(
            db, batch_id=body.batch_id, technology=body.technology
        )
    }


@router.post("/use-cases/send-emails")
def send_use_case_emails(
    body: UseCaseSendEmailsRequest,
    actor: User = Depends(require_head),
    db: Session = Depends(get_db),
    gmail_adapter: GmailAdapter = Depends(get_gmail_adapter),
):
    return use_case_service.send_use_case_assignment_emails(
        db,
        batch_id=body.batch_id,
        technology=body.technology,
        confirm_send=body.confirm_send,
        actor=actor,
        gmail_adapter=gmail_adapter,
    )
