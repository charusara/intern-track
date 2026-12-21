import base64
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email import encoders

import httpx

from app.adapters.exceptions import ExternalServiceError, IntegrationNotConfiguredError
from app.config import settings

GMAIL_MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024


class GmailAdapter:
    """Sends emails through Gmail API using a configured OAuth2 refresh token."""

    OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
    GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"

    def _get_access_token(self) -> str:
        if not (
            settings.google_client_id
            and settings.google_client_secret
            and settings.gmail_refresh_token
            and settings.gmail_sender
        ):
            raise IntegrationNotConfiguredError(
                "Gmail integration requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, "
                "GMAIL_SENDER, and GMAIL_REFRESH_TOKEN."
            )

        resp = httpx.post(
            self.OAUTH_TOKEN_URL,
            data={
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "refresh_token": settings.gmail_refresh_token,
                "grant_type": "refresh_token",
            },
            timeout=15.0,
        )
        if resp.status_code != 200:
            raise ExternalServiceError(
                f"Failed to refresh Gmail OAuth token: {resp.status_code} {resp.text}"
            )
        token = resp.json().get("access_token")
        if not token:
            raise ExternalServiceError("Gmail OAuth response did not contain access_token.")
        return token

    def send_email(
        self,
        *,
        to_emails: list[str],
        subject: str,
        body_text: str,
        body_html: str | None = None,
        use_bcc: bool = True,
        attachments: list[tuple[str, bytes, str]] | None = None,
    ) -> dict:
        if not to_emails:
            return {"sent": 0, "message_id": None}

        access_token = self._get_access_token()

        if attachments:
            total_bytes = sum(len(content_bytes) for _, content_bytes, _ in attachments)
            if total_bytes > GMAIL_MAX_ATTACHMENT_BYTES:
                mb_size = total_bytes / (1024 * 1024)
                raise ExternalServiceError(
                    f"Email attachments total {mb_size:.1f} MB, exceeding Gmail's 25 MB limit."
                )

        alt_part = MIMEMultipart("alternative")
        alt_part.attach(MIMEText(body_text, "plain", "utf-8"))
        if body_html:
            alt_part.attach(MIMEText(body_html, "html", "utf-8"))

        if attachments:
            msg = MIMEMultipart("mixed")
            msg.attach(alt_part)
            for filename, content_bytes, mime_type in attachments:
                maintype, subtype = (
                    mime_type.split("/", 1) if "/" in mime_type else ("application", "octet-stream")
                )
                part = MIMEBase(maintype, subtype, name=filename)
                part.set_payload(content_bytes)
                encoders.encode_base64(part)
                part.add_header("Content-Disposition", "attachment", filename=filename)
                msg.attach(part)
        else:
            msg = alt_part

        msg["Subject"] = subject
        msg["From"] = settings.gmail_sender
        if use_bcc and len(to_emails) > 1:
            msg["To"] = settings.gmail_sender
            msg["Bcc"] = ", ".join(to_emails)
        else:
            msg["To"] = ", ".join(to_emails)

        raw = base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")
        resp = httpx.post(
            self.GMAIL_SEND_URL,
            headers={"Authorization": f"Bearer {access_token}"},
            json={"raw": raw},
            timeout=20.0,
        )
        if resp.status_code not in {200, 202}:
            raise ExternalServiceError(
                f"Gmail send failed with {resp.status_code}: {resp.text}"
            )
        data = resp.json()
        return {"sent": len(to_emails), "message_id": data.get("id")}
