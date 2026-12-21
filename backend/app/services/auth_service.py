import base64
import hashlib
import hmac
import json
import time

from sqlalchemy.orm import Session

from app.adapters.exceptions import AuthenticationError
from app.adapters.google_auth import GoogleAuthAdapter
from app.config import settings
from app.models.user import User
from app.repositories.user_repo import UserRepository
from app.services.exceptions import AuthorizationError


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(raw: str) -> bytes:
    padding = "=" * (-len(raw) % 4)
    return base64.urlsafe_b64decode(raw + padding)


def create_access_token(*, user_id: int, role: str) -> str:
    """Issue an HS256-signed application JWT."""
    now = int(time.time())
    exp = now + settings.access_token_expire_minutes * 60
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {"sub": str(user_id), "role": role, "iat": now, "exp": exp}
    signing_input = (
        f"{_b64url_encode(json.dumps(header, separators=(',', ':')).encode('utf-8'))}."
        f"{_b64url_encode(json.dumps(payload, separators=(',', ':')).encode('utf-8'))}"
    )
    signature = hmac.new(
        settings.effective_secret_key.encode("utf-8"),
        signing_input.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{signing_input}.{_b64url_encode(signature)}"


def decode_access_token(token: str) -> dict:
    """Verify and decode an HS256-signed application JWT."""
    parts = token.strip().split(".")
    if len(parts) != 3:
        raise AuthenticationError("Malformed authentication token.")

    signing_input = f"{parts[0]}.{parts[1]}"
    try:
        header = json.loads(_b64url_decode(parts[0]))
        payload = json.loads(_b64url_decode(parts[1]))
        provided_sig = _b64url_decode(parts[2])
    except Exception as exc:
        raise AuthenticationError("Invalid token encoding.") from exc

    if header.get("alg") != "HS256":
        raise AuthenticationError("Unsupported token algorithm.")

    expected_sig = hmac.new(
        settings.effective_secret_key.encode("utf-8"),
        signing_input.encode("ascii"),
        hashlib.sha256,
    ).digest()
    if not hmac.compare_digest(provided_sig, expected_sig):
        raise AuthenticationError("Invalid token signature.")

    if int(payload.get("exp", 0)) <= int(time.time()):
        raise AuthenticationError("Session token has expired.")

    return payload


def _resolve_or_bootstrap_user(db: Session, *, email: str, name: str) -> User:
    repo = UserRepository(db)
    normalized_email = email.strip().lower()
    user = repo.get_by_email(normalized_email)

    if user is None:
        initial_head = settings.initial_head_email.strip().lower()
        if initial_head and normalized_email == initial_head:
            user = repo.create(
                email=normalized_email,
                name=name.strip() or normalized_email.split("@")[0],
                role="head",
                is_active=True,
            )
        else:
            raise AuthorizationError(
                "Your email is not in the InternTrack allow-list. Ask the Intern Head to add you."
            )

    if not user.is_active:
        raise AuthorizationError("Your InternTrack account is deactivated.")

    if user.role not in {"head", "manager", "mentor"}:
        raise AuthorizationError("Only staff accounts (head, manager, mentor) may sign in.")

    return user


def login_with_google(
    db: Session,
    *,
    google_id_token: str,
    google_adapter: GoogleAuthAdapter,
) -> tuple[str, User]:
    info = google_adapter.verify_id_token(google_id_token)
    user = _resolve_or_bootstrap_user(db, email=info.email, name=info.name)
    token = create_access_token(user_id=user.id, role=user.role)
    return token, user


def login_dev(db: Session, *, email: str, name: str | None = None) -> tuple[str, User]:
    """Local development-only login enforcing the exact same allow-list & active rules."""
    if settings.app_env != "development":
        raise AuthorizationError("Development login is disabled outside development mode.")
    display_name = (name or "").strip() or email.split("@")[0]
    user = _resolve_or_bootstrap_user(db, email=email, name=display_name)
    token = create_access_token(user_id=user.id, role=user.role)
    return token, user
