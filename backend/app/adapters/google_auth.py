from dataclasses import dataclass
import time

import httpx

from app.adapters.exceptions import AuthenticationError, IntegrationNotConfiguredError
from app.config import settings


@dataclass
class GoogleUserInfo:
    email: str
    name: str
    email_verified: bool


class GoogleAuthAdapter:
    """Verifies Google ID tokens server-side against Google's tokeninfo endpoint."""

    TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"

    def verify_id_token(self, id_token: str) -> GoogleUserInfo:
        if not settings.google_client_id:
            raise IntegrationNotConfiguredError(
                "GOOGLE_CLIENT_ID is not configured on the backend."
            )
        if not id_token or not id_token.strip():
            raise AuthenticationError("Google ID token is required.")

        try:
            response = httpx.get(
                self.TOKENINFO_URL,
                params={"id_token": id_token.strip()},
                timeout=10.0,
            )
        except httpx.HTTPError as exc:
            raise AuthenticationError(f"Failed to contact Google auth service: {exc}") from exc

        if response.status_code != 200:
            raise AuthenticationError("Invalid or expired Google ID token.")

        payload = response.json()
        if payload.get("aud") != settings.google_client_id:
            raise AuthenticationError("Google ID token audience does not match this application.")

        iss = payload.get("iss", "")
        if iss not in {"accounts.google.com", "https://accounts.google.com"}:
            raise AuthenticationError("Invalid Google ID token issuer.")

        exp_raw = payload.get("exp")
        if exp_raw is not None and int(exp_raw) <= int(time.time()):
            raise AuthenticationError("Google ID token has expired.")

        email_verified = str(payload.get("email_verified", "")).lower() == "true"
        email = str(payload.get("email", "")).strip().lower()
        name = str(payload.get("name", "")).strip() or email.split("@")[0]

        if not email or not email_verified:
            raise AuthenticationError("Google account email is missing or not verified.")

        return GoogleUserInfo(email=email, name=name, email_verified=email_verified)
