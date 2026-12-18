from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.adapters.gemini import GeminiAdapter
from app.api.deps import get_current_user, get_gemini_adapter
from app.config import settings
from app.database import get_db
from app.domain.dates import to_ist
from app.models.user import User
from app.schemas.assistant import (
    AssistantAnswerResponse,
    AssistantAskRequest,
    AssistantLogResponse,
)
from app.services import assistant_service, export_service

router = APIRouter(prefix="/assistant", tags=["assistant"])


class ExportReportRequest(BaseModel):
    title: str = Field(default="InternTrack Cohort Report", min_length=1, max_length=200)
    content: str = Field(..., min_length=1)
    format: Literal["pdf", "docx"] = "pdf"


@router.post("/ask", response_model=AssistantAnswerResponse)
def ask_assistant(
    body: AssistantAskRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    gemini_adapter: GeminiAdapter = Depends(get_gemini_adapter),
):
    return assistant_service.ask_assistant(
        db, user=current_user, question=body.question, gemini_adapter=gemini_adapter
    )


@router.post("/cohort-report", response_model=AssistantAnswerResponse)
def cohort_report(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    gemini_adapter: GeminiAdapter = Depends(get_gemini_adapter),
):
    return assistant_service.generate_cohort_report(
        db, user=current_user, gemini_adapter=gemini_adapter
    )


@router.post("/intern-report/{intern_id}", response_model=AssistantAnswerResponse)
def intern_report(
    intern_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    gemini_adapter: GeminiAdapter = Depends(get_gemini_adapter),
):
    return assistant_service.generate_intern_report(
        db, user=current_user, intern_id=intern_id, gemini_adapter=gemini_adapter
    )


@router.get("/role-suitability/{intern_id}")
def role_suitability(
    intern_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return assistant_service.get_role_suitability_for_intern(
        db, requesting_user=current_user, intern_id=intern_id
    )


@router.get("/early-warnings")
def early_warnings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return {"flags": assistant_service.compute_early_warnings(db, requesting_user=current_user)}


@router.post("/export")
def export_report(
    body: ExportReportRequest,
    current_user: User = Depends(get_current_user),
):
    ist_now = to_ist(datetime.now(timezone.utc), settings.app_timezone).strftime("%Y-%m-%d %H:%M IST")
    subtitle = f"Generated {ist_now}"
    if body.format == "docx":
        data = export_service.generate_report_docx(body.title, subtitle, body.content)
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": 'attachment; filename="interntrack-report.docx"'},
        )
    data = export_service.generate_report_pdf(body.title, subtitle, body.content)
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="interntrack-report.pdf"'},
    )


@router.get("/logs", response_model=list[AssistantLogResponse])
def list_logs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return assistant_service.list_assistant_logs(db, user=current_user)


@router.get("/export-latest")
def export_latest_cohort_report(
    format: Literal["pdf", "docx"] = Query(default="pdf"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    logs = assistant_service.list_assistant_logs(db, user=current_user)
    report = next(
        (item for item in logs if item["mode"] == "cohort_report"),
        logs[0] if logs else None,
    )
    title = "InternTrack Cohort Report"
    content = report["answer"] if report else "No cohort report generated yet."
    ist_now = to_ist(datetime.now(timezone.utc), settings.app_timezone).strftime("%Y-%m-%d %H:%M IST")
    if format == "docx":
        data = export_service.generate_report_docx(title, f"Generated {ist_now}", content)
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": 'attachment; filename="interntrack-report.docx"'},
        )
    data = export_service.generate_report_pdf(title, f"Generated {ist_now}", content)
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="interntrack-report.pdf"'},
    )
