from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.adapters.google_auth import GoogleAuthAdapter
from app.api.deps import get_current_user, get_google_auth_adapter
from app.config import settings
from app.database import get_db
from app.models.user import User
from app.schemas.auth import AuthTokenResponse, DevLoginRequest, GoogleLoginRequest, UserOut
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/google", response_model=AuthTokenResponse)
def google_sign_in(
    body: GoogleLoginRequest,
    db: Session = Depends(get_db),
    google_adapter: GoogleAuthAdapter = Depends(get_google_auth_adapter),
):
    token, user = auth_service.login_with_google(
        db, google_id_token=body.token, google_adapter=google_adapter
    )
    return AuthTokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/dev-login", response_model=AuthTokenResponse)
def dev_sign_in(
    body: DevLoginRequest,
    db: Session = Depends(get_db),
):
    """Local development sign-in that still enforces the users table allow-list."""
    token, user = auth_service.login_dev(db, email=body.email, name=body.name)
    return AuthTokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.get("/config")
def get_auth_config():
    """Public auth configuration needed by the frontend sign-in screen."""
    is_dev = settings.app_env == "development"
    dev_presets = (
        [
            {"label": item["name"], "email": item["email"], "role": item["role"]}
            for item in settings.parsed_bootstrap_users
        ]
        if is_dev
        else []
    )
    return {
        "google_client_id": settings.google_client_id,
        "dev_login_enabled": is_dev,
        "dev_hint_email": settings.initial_head_email if is_dev else "",
        "dev_presets": dev_presets,
        "timezone": settings.app_timezone,
    }
