from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class LearningTopicOut(BaseModel):
    id: int
    source_sheet: str = ""
    technology: str
    topic_name: str
    subtopics_text: str
    comments: str
    display_order: int
    resources: list[dict] = Field(default_factory=list)


class LearningWeekSummary(BaseModel):
    id: int
    week_number: int
    title: str
    programme_year: int = 2027
    week_start_date: date | None
    technologies: str
    topics_count: int
    is_published: bool
    scheduled_email_at: datetime | None = None
    email_status: str = "not_scheduled"
    email_status_reason: str | None = None
    schedule_id: int | None = None


class LearningWeekDetail(BaseModel):
    id: int
    week_number: int
    title: str
    programme_year: int = 2027
    week_start_date: date | None
    working_days: list[date] = Field(default_factory=list)
    technologies: str
    learning_objectives: str
    study_instructions: str
    material_markdown: str
    is_published: bool
    updated_at: datetime
    topics: list[LearningTopicOut]
    schedules: list[dict] = Field(default_factory=list)


class LearningWeekUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=255)
    week_start_date: date | None = None
    learning_objectives: str | None = None
    study_instructions: str | None = None
    material_markdown: str | None = None
    is_published: bool | None = None


class CalendarRecalculateRequest(BaseModel):
    batch_id: int | None = None
    programme_year: int | None = Field(default=None, ge=2024, le=2035)
    batch_start_date: date


class EmailRecipientCreate(BaseModel):
    name: str = Field(default="", max_length=255)
    email: str = Field(..., min_length=3, max_length=255)
    recipient_type: Literal["head", "intern", "custom"] = "custom"


class EmailRecipientUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, min_length=3, max_length=255)
    recipient_type: Literal["head", "intern", "custom"] | None = None
    is_active: bool | None = None


class EmailRecipientOut(BaseModel):
    id: int
    name: str
    email: str
    recipient_type: str
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class EmailPreviewRequest(BaseModel):
    week_number: int
    batch_id: int | None = None
    recipient_emails: list[str] | None = None
    subject: str | None = None
    body: str | None = None
    attach_material: bool | None = None


class EmailTestSendRequest(BaseModel):
    week_number: int | None = None
    batch_id: int | None = None
    recipient_email: str | None = Field(default=None, max_length=255)
    preview_recipient_name: str | None = Field(default=None, max_length=255)
    subject: str | None = None
    body: str | None = None
    attach_material: bool = True
    attachment_source: Literal["workbook", "weekly_cumulative"] | None = None
    preview_row_data: dict[str, str] | None = None
    sheet_columns: list[str] = Field(default_factory=list)
    sheet_rows: list[dict[str, str]] = Field(default_factory=list)


class WorkbookUploadRequest(BaseModel):
    filename: str = Field(..., min_length=1, max_length=255)
    content_type: str = Field(
        default="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    content_base64: str = Field(..., min_length=4)


class WorkbookGridSheetIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=31)
    columns: list[str] = Field(..., min_length=1)
    rows: list[dict[str, str]] = Field(default_factory=list)


class WorkbookGridSaveRequest(BaseModel):
    filename: str | None = Field(default=None, max_length=255)
    sheets: list[WorkbookGridSheetIn] = Field(..., min_length=1)


class BulkRecipientImportItem(BaseModel):
    name: str = Field(default="", max_length=255)
    email: str = Field(..., min_length=3, max_length=255)
    recipient_type: Literal["head", "intern", "custom"] = "custom"


class BulkRecipientImportRequest(BaseModel):
    recipients: list[BulkRecipientImportItem] = Field(..., min_length=1)


class UnifiedEmailPreviewRequest(BaseModel):
    week_number: int | None = None
    batch_id: int | None = None
    subject: str = ""
    body: str = ""
    recipient_emails: list[str] = Field(default_factory=list)
    preview_recipient_email: str | None = None
    preview_row_data: dict[str, str] | None = None
    sheet_columns: list[str] = Field(default_factory=list)
    sheet_rows: list[dict[str, str]] = Field(default_factory=list)
    attach_material: bool = True
    attachment_source: Literal["workbook", "weekly_cumulative"] = "workbook"


class UnifiedEmailSendRequest(BaseModel):
    week_number: int | None = None
    batch_id: int | None = None
    subject: str = Field(..., min_length=1, max_length=255)
    body: str = Field(..., min_length=1)
    recipient_emails: list[str] = Field(..., min_length=1)
    scheduled_for: datetime | None = None
    send_immediately: bool = True
    attach_material: bool = True
    attachment_source: Literal["workbook", "weekly_cumulative"] = "workbook"
    sheet_columns: list[str] = Field(default_factory=list)
    sheet_rows: list[dict[str, str]] = Field(default_factory=list)
    fallback_row_data: dict[str, str] | None = None


class EmailScheduleCreateRequest(BaseModel):
    week_number: int
    subject: str = Field(..., min_length=2, max_length=255)
    body: str = Field(..., min_length=5)
    recipient_emails: list[str] = Field(..., min_length=1)
    scheduled_for: datetime
    attachments: list[str] = Field(default_factory=list)
    send_immediately: bool = False
    batch_id: int | None = None


class EmailScheduleUpdateRequest(BaseModel):
    subject: str | None = None
    body: str | None = None
    recipient_emails: list[str] | None = None
    scheduled_for: datetime | None = None
    attachments: list[str] | None = None
    status: Literal["scheduled", "cancelled"] | None = None


class EmailDeliveryLogOut(BaseModel):
    id: int
    schedule_id: int
    recipient_email: str
    status: str
    provider_message_id: str
    error_detail: str
    attempted_at: datetime


class EmailScheduleResponse(BaseModel):
    id: int
    schedule_type: str
    week_id: int | None
    batch_id: int | None = None
    technology: str | None
    subject: str
    body: str
    attachments: list[str]
    attachment_filename: str | None = None
    attachment_size: int | None = None
    has_attachment_blob: bool = False
    recipient_emails: list[str]
    scheduled_for: datetime
    status: str
    retry_count: int
    last_error: str
    sent_at: datetime | None
    created_at: datetime
    delivery_logs: list[EmailDeliveryLogOut] = Field(default_factory=list)


class UseCaseItemOut(BaseModel):
    id: int
    batch_id: int | None
    technology: str
    code: str
    title: str
    problem_statement: str
    requirements: str
    is_active: bool = True


class UseCaseCreateRequest(BaseModel):
    batch_id: int | None = None
    technology: Literal["Excel", "SQL", "Python"]
    title: str = Field(..., min_length=2, max_length=255)
    problem_statement: str = Field(default="")
    requirements: str = Field(default="")
    is_active: bool = True


class UseCaseUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=255)
    problem_statement: str | None = None
    requirements: str | None = None
    is_active: bool | None = None


class UseCaseTemplateUpdateRequest(BaseModel):
    batch_id: int | None = None
    technology: Literal["Excel", "SQL", "Python"]
    template_markdown: str = Field(..., min_length=10)


class UseCaseGenerateRequest(BaseModel):
    batch_id: int | None = None
    technology: Literal["Excel", "SQL", "Python"]


class UseCaseShuffleRequest(BaseModel):
    batch_id: int | None = None
    technology: Literal["Excel", "SQL", "Python"]


class UseCaseConfirmItem(BaseModel):
    intern_id: int
    use_case_id: int
    source: Literal["shuffled", "edited"] = "shuffled"


class UseCaseConfirmRequest(BaseModel):
    batch_id: int | None = None
    technology: Literal["Excel", "SQL", "Python"]
    assignments: list[UseCaseConfirmItem]


class UseCaseSendEmailsRequest(BaseModel):
    batch_id: int | None = None
    technology: Literal["Excel", "SQL", "Python"]
    confirm_send: bool = False
