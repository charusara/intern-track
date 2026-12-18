from datetime import date
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

_FIXTURE_WORKBOOK = Path(__file__).resolve().parent / "fixtures" / "sample_curriculum.xlsx"

os.environ["APP_ENV"] = "development"
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["SECRET_KEY"] = "test-secret-key-for-unit-tests-only-12345"
os.environ["GOOGLE_CLIENT_ID"] = "test-google-client-id"
os.environ["INITIAL_HEAD_EMAIL"] = "head@example.com"
os.environ["JOB_TOKEN"] = "test-job-token"
os.environ["TRAINING_MATERIAL_PATH"] = str(_FIXTURE_WORKBOOK)

from app.adapters.exceptions import AuthenticationError  # noqa: E402
from app.adapters.google_auth import GoogleUserInfo  # noqa: E402
from app.adapters.sheets import LeaveSheetRow, WfhSheetRow  # noqa: E402
from app.api.deps import (  # noqa: E402
    get_gemini_adapter,
    get_gmail_adapter,
    get_google_auth_adapter,
    get_sheets_adapter,
)
from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.seed_service import seed_default_subtopics  # noqa: E402


class FakeGoogleAuthAdapter:
    def __init__(self) -> None:
        self.tokens: dict[str, GoogleUserInfo] = {
            "head-token": GoogleUserInfo(
                email="head@example.com", name="Intern Head", email_verified=True
            ),
            "mentor1-token": GoogleUserInfo(
                email="mentor1@example.com", name="Mentor One", email_verified=True
            ),
            "mentor2-token": GoogleUserInfo(
                email="mentor2@example.com", name="Mentor Two", email_verified=True
            ),
            "outsider-token": GoogleUserInfo(
                email="outsider@example.com", name="Outsider", email_verified=True
            ),
        }

    def verify_id_token(self, id_token: str) -> GoogleUserInfo:
        if id_token not in self.tokens:
            raise AuthenticationError("Invalid test Google token.")
        return self.tokens[id_token]


class FakeGmailAdapter:
    def __init__(self) -> None:
        self.sent_messages: list[dict] = []

    def send_email(
        self,
        *,
        to_emails,
        subject,
        body_text,
        body_html=None,
        use_bcc=True,
        attachments=None,
    ) -> dict:
        self.sent_messages.append(
            {
                "to_emails": list(to_emails),
                "subject": subject,
                "body_text": body_text,
                "body_html": body_html,
                "use_bcc": use_bcc,
                "attachments": list(attachments) if attachments else [],
            }
        )
        return {"sent": len(to_emails), "message_id": f"fake-msg-{len(self.sent_messages)}"}


class FakeSheetsAdapter:
    def __init__(self) -> None:
        self.rows: list[LeaveSheetRow] = []
        self.wfh_rows: list[WfhSheetRow] = []

    def fetch_leave_rows(self) -> list[LeaveSheetRow]:
        return list(self.rows)

    def fetch_wfh_rows(self) -> list[WfhSheetRow]:
        return list(self.wfh_rows)


class FakeGeminiAdapter:
    def __init__(self) -> None:
        self.last_tool_results: list[tuple[str, dict]] = []

    def generate_with_tools(
        self,
        *,
        system_instruction,
        user_prompt,
        tool_declarations,
        tool_executor,
        max_turns=6,
    ):
        tools_used = []
        for fn_name in ("get_cohort_overview", "get_intern_scores", "get_leave_summary", "get_early_warnings"):
            tools_used.append(fn_name)
            res = tool_executor(fn_name, {})
            self.last_tool_results.append((fn_name, res))
        overview = self.last_tool_results[0][1]
        answer = (
            f"Cohort Summary: {overview['active_interns_count']} active interns, "
            f"{overview['active_mentors_count']} active mentors."
        )
        return answer, tools_used


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        bind=engine, autocommit=False, autoflush=False, expire_on_commit=False
    )
    db = TestingSessionLocal()
    seed_default_subtopics(db)
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def fakes():
    return {
        "google": FakeGoogleAuthAdapter(),
        "gmail": FakeGmailAdapter(),
        "sheets": FakeSheetsAdapter(),
        "gemini": FakeGeminiAdapter(),
    }


@pytest.fixture()
def client(db_session, fakes):
    def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_google_auth_adapter] = lambda: fakes["google"]
    app.dependency_overrides[get_gmail_adapter] = lambda: fakes["gmail"]
    app.dependency_overrides[get_sheets_adapter] = lambda: fakes["sheets"]
    app.dependency_overrides[get_gemini_adapter] = lambda: fakes["gemini"]

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()


def auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def login_head(client: TestClient) -> str:
    resp = client.post("/auth/google", json={"token": "head-token"})
    assert resp.status_code == 200
    return resp.json()["access_token"]


def sample_start_date() -> str:
    return date(2026, 12, 1).isoformat()
