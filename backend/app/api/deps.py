import hmac

from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.adapters.exceptions import AuthenticationError
from app.adapters.gemini import GeminiAdapter
from app.adapters.gmail import GmailAdapter
from app.adapters.google_auth import GoogleAuthAdapter
from app.adapters.sheets import SheetsAdapter
from app.config import settings
from app.database import get_db
from app.models.user import User
from app.repositories.user_repo import UserRepository
from app.services.access_control import is_head_or_manager
from app.services.auth_service import decode_access_token

bearer_scheme = HTTPBearer(auto_error=False)


def get_google_auth_adapter() -> GoogleAuthAdapter:
    return GoogleAuthAdapter()


def get_gmail_adapter() -> GmailAdapter:
    return GmailAdapter()


def get_sheets_adapter() -> SheetsAdapter:
    return SheetsAdapter()


def get_gemini_adapter() -> GeminiAdapter:
    return GeminiAdapter()


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = int(payload["sub"])
    except (AuthenticationError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc) or "Invalid authentication token.",
        ) from exc

    user = UserRepository(db).get_by_id(user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated user no longer exists.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been deactivated.",
        )
    return user


def require_head_or_manager(current_user: User = Depends(get_current_user)) -> User:
    if not is_head_or_manager(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Intern Head or Manager permission required.",
        )
    return current_user


# Alias so Manager shares the exact same permission helper as Head
require_head = require_head_or_manager


def require_job_token(
    x_job_token: str | None = Header(default=None, alias="X-Job-Token"),
) -> None:
    expected = settings.job_token
    if not expected or expected.startswith("replace-"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="JOB_TOKEN is not configured on the server.",
        )
    if not x_job_token or not hmac.compare_digest(x_job_token, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-Job-Token header.",
        )
