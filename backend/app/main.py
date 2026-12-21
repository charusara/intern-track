import asyncio
from contextlib import asynccontextmanager
import logging
import uuid

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import inspect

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


@app.middleware("http")
async def security_headers_and_request_id(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


@app.exception_handler(AuthenticationError)
def handle_auth_error(_request: Request, exc: AuthenticationError):
    return JSONResponse(status_code=status.HTTP_401_UNAUTHORIZED, content={"detail": str(exc)})


@app.exception_handler(AuthorizationError)
def handle_authz_error(_request: Request, exc: AuthorizationError):
    return JSONResponse(status_code=status.HTTP_403_FORBIDDEN, content={"detail": str(exc)})


@app.exception_handler(NotFoundError)
def handle_not_found(_request: Request, exc: NotFoundError):
    return JSONResponse(status_code=status.HTTP_404_NOT_FOUND, content={"detail": str(exc)})


@app.exception_handler(InternExitedError)
def handle_intern_exited(_request: Request, exc: InternExitedError):
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content={"code": exc.code, "message": str(exc), "detail": str(exc)},
    )


@app.exception_handler(ConflictError)
def handle_conflict(_request: Request, exc: ConflictError):
    return JSONResponse(status_code=status.HTTP_409_CONFLICT, content={"detail": str(exc)})


@app.exception_handler(RotationInfeasibleError)
def handle_rotation_infeasible(_request: Request, exc: RotationInfeasibleError):
    return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content={"detail": str(exc)})


@app.exception_handler(ValueError)
def handle_value_error(_request: Request, exc: ValueError):
    return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content={"detail": str(exc)})


@app.exception_handler(IntegrationNotConfiguredError)
def handle_not_configured(_request: Request, exc: IntegrationNotConfiguredError):
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE, content={"detail": str(exc)}
    )


@app.exception_handler(ExternalServiceError)
def handle_external_error(_request: Request, exc: ExternalServiceError):
    return JSONResponse(status_code=status.HTTP_502_BAD_GATEWAY, content={"detail": str(exc)})


@app.exception_handler(Exception)
def handle_unexpected_error(_request: Request, exc: Exception):
    logger.exception("Unhandled API error: %s", exc)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Internal server error while processing request."},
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
