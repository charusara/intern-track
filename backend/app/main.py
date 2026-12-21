import asyncio
from contextlib import asynccontextmanager
import logging
import uuid

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import inspect
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.adapters.exceptions import (
    AuthenticationError,
    ExternalServiceError,
    IntegrationNotConfiguredError,
)
from app.adapters.gmail import GmailAdapter
from app.api import (
    assistant,
    attendance,
    auth,
    dashboard,
    jobs,
    learning_plan,
    leave,
    people,
    rotation,
    scoring,
)
from app.config import settings
from app.database import get_engine, get_session_factory
from app.domain.rotation import RotationInfeasibleError
from app.services.curriculum_extractor import seed_workbook_curriculum
from app.services.exceptions import (
    AuthorizationError,
    ConflictError,
    InternExitedError,
    NotFoundError,
)
from app.services.learning_plan_service import dispatch_due_email_schedules
from app.services.seed_service import bootstrap_users_from_config, seed_default_subtopics

logger = logging.getLogger("interntrack")


async def _email_scheduler_loop() -> None:
    """Periodic background loop dispatching due scheduled weekly/use-case emails."""
    while True:
        try:
            await asyncio.sleep(60)
            if not (settings.gmail_refresh_token and settings.gmail_sender):
                continue
            engine = get_engine()
            if not inspect(engine).has_table("email_schedules"):
                continue
            db = get_session_factory()()
            try:
                res = dispatch_due_email_schedules(db, gmail_adapter=GmailAdapter())
                if res["processed"] > 0:
                    logger.info("Scheduled email dispatch run: %s", res)
            finally:
                db.close()
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.warning("Email scheduler tick failed: %s", exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Seed default scoring subtopics and curriculum if configured.
    try:
        engine = get_engine()
        inspector = inspect(engine)
        if inspector.has_table("subtopics"):
            db = get_session_factory()()
            try:
                seed_default_subtopics(db)
                if inspector.has_table("users") and inspector.has_table("batches"):
                    bootstrap_users_from_config(db)
                if inspector.has_table("learning_weeks"):
                    seed_workbook_curriculum(db)
            finally:
                db.close()
    except Exception:
        # Do not block /health or test startup if DB is offline during unit tests.
        pass

    scheduler_task = None
    if settings.enable_email_scheduler and settings.gmail_refresh_token:
        scheduler_task = asyncio.create_task(_email_scheduler_loop())

    try:
        yield
    finally:
        if scheduler_task is not None:
            scheduler_task.cancel()
            try:
                await scheduler_task
            except asyncio.CancelledError:
                pass


app = FastAPI(title="InternTrack API", version="1.1.1", lifespan=lifespan)

_cors_origins = list(
    dict.fromkeys(
        [
            settings.frontend_url.rstrip("/"),
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:5174",
            "http://127.0.0.1:5174",
        ]
    )
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_request_id(request: Request) -> str:
    rid = getattr(request.state, "request_id", None) or request.headers.get("X-Request-ID")
    if not rid:
        rid = uuid.uuid4().hex
        request.state.request_id = rid
    return str(rid)


def _error_json_response(
    request: Request,
    *,
    status_code: int,
    code: str,
    message: str,
    hint: str | None = None,
    field_errors: dict[str, str] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    req_id = _get_request_id(request)
    resp_headers = {
        "X-Request-ID": req_id,
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    }
    if headers:
        resp_headers.update(headers)
    return JSONResponse(
        status_code=status_code,
        headers=resp_headers,
        content={
            "code": code,
            "message": message,
            "hint": hint,
            "field_errors": field_errors or {},
            "request_id": req_id,
            "detail": message,
        },
    )


@app.middleware("http")
async def security_headers_and_request_id(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


@app.exception_handler(RequestValidationError)
def handle_validation_error(request: Request, exc: RequestValidationError):
    field_errors: dict[str, str] = {}
    for err in exc.errors():
        loc = [str(part) for part in err.get("loc", []) if part not in {"body", "query", "path"}]
        field_key = ".".join(loc) if loc else "request"
        msg = str(err.get("msg") or "Invalid value.")
        field_errors.setdefault(field_key, msg)
    first_msg = next(iter(field_errors.values()), "Please check the highlighted input fields.")
    summary = (
        f"Validation failed: {first_msg}"
        if len(field_errors) <= 1
        else "Please fix the highlighted fields and try again."
    )
    return _error_json_response(
        request,
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        code="validation_error",
        message=summary,
        hint="Check the field formats and ranges and submit again.",
        field_errors=field_errors,
    )


@app.exception_handler(StarletteHTTPException)
def handle_http_exception(request: Request, exc: StarletteHTTPException):
    code_by_status = {
        400: "bad_request",
        401: "unauthorized",
        403: "forbidden",
        404: "not_found",
        409: "conflict",
        422: "validation_error",
        429: "rate_limited",
    }
    msg = exc.detail if isinstance(exc.detail, str) else "Request could not be completed."
    hint = (
        "Ask the Intern Head if you need access."
        if exc.status_code == 403
        else ("Please sign in again." if exc.status_code == 401 else None)
    )
    return _error_json_response(
        request,
        status_code=exc.status_code,
        code=code_by_status.get(exc.status_code, "http_error"),
        message=msg,
        hint=hint,
        headers=dict(exc.headers) if exc.headers else None,
    )


@app.exception_handler(AuthenticationError)
def handle_auth_error(request: Request, exc: AuthenticationError):
    return _error_json_response(
        request,
        status_code=status.HTTP_401_UNAUTHORIZED,
        code="unauthorized",
        message=str(exc) or "Your session expired. Please sign in again.",
        hint="Sign in with an authorized account to continue.",
    )


@app.exception_handler(AuthorizationError)
def handle_authz_error(request: Request, exc: AuthorizationError):
    return _error_json_response(
        request,
        status_code=status.HTTP_403_FORBIDDEN,
        code="forbidden",
        message=str(exc) or "You don't have permission to perform this action.",
        hint="Ask the Intern Head if you need access.",
    )


@app.exception_handler(NotFoundError)
def handle_not_found(request: Request, exc: NotFoundError):
    return _error_json_response(
        request,
        status_code=status.HTTP_404_NOT_FOUND,
        code="not_found",
        message=str(exc) or "The requested record was not found.",
        hint="Refresh the page and verify the item still exists.",
    )


@app.exception_handler(InternExitedError)
def handle_intern_exited(request: Request, exc: InternExitedError):
    return _error_json_response(
        request,
        status_code=status.HTTP_409_CONFLICT,
        code=exc.code,
        message=str(exc),
        hint="Exited interns are read-only for audit preservation.",
    )


@app.exception_handler(ConflictError)
def handle_conflict(request: Request, exc: ConflictError):
    return _error_json_response(
        request,
        status_code=status.HTTP_409_CONFLICT,
        code="conflict",
        message=str(exc),
        hint="Update or refresh the conflicting record and try again.",
    )


@app.exception_handler(RotationInfeasibleError)
def handle_rotation_infeasible(request: Request, exc: RotationInfeasibleError):
    return _error_json_response(
        request,
        status_code=status.HTTP_400_BAD_REQUEST,
        code="rotation_infeasible",
        message=str(exc),
        hint="Ensure enough distinct active mentors are assigned to this batch.",
    )


@app.exception_handler(ValueError)
def handle_value_error(request: Request, exc: ValueError):
    return _error_json_response(
        request,
        status_code=status.HTTP_400_BAD_REQUEST,
        code="bad_request",
        message=str(exc),
        hint="Check the submitted values and try again.",
    )


@app.exception_handler(IntegrationNotConfiguredError)
def handle_not_configured(request: Request, exc: IntegrationNotConfiguredError):
    return _error_json_response(
        request,
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        code="integration_not_configured",
        message=str(exc),
        hint="Configure the external integration in .env or continue with local options.",
    )


@app.exception_handler(ExternalServiceError)
def handle_external_error(request: Request, exc: ExternalServiceError):
    return _error_json_response(
        request,
        status_code=status.HTTP_502_BAD_GATEWAY,
        code="external_service_error",
        message=str(exc),
        hint="Verify credentials and retry the external request.",
    )


@app.exception_handler(Exception)
def handle_unexpected_error(request: Request, exc: Exception):
    req_id = _get_request_id(request)
    logger.exception("Unhandled API error [%s]: %s", req_id, exc)
    return _error_json_response(
        request,
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        code="internal_error",
        message="Something went wrong on our side.",
        hint=f"Please try again (reference: {req_id}).",
    )


@app.get("/health")
def health():
    return {"status": "ok"}


app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(people.router)
app.include_router(rotation.router)
app.include_router(learning_plan.router)
app.include_router(leave.router)
app.include_router(attendance.router)
app.include_router(scoring.router)
app.include_router(assistant.router)
app.include_router(jobs.router)
