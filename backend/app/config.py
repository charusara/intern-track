import json
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    """Application settings loaded from environment variables and root .env."""

    model_config = SettingsConfigDict(
        env_file=ROOT_ENV,
        extra="ignore",
    )

    # Database
    postgres_user: str = ""
    postgres_password: str = ""
    postgres_db: str = ""
    postgres_host: str = "localhost"
    postgres_port: int = 5434
    database_url_override: str = Field("", validation_alias="DATABASE_URL")

    # Application
    app_env: str = "development"
    app_timezone: str = "Asia/Kolkata"
    frontend_url: str = "http://localhost:5173"

    # Auth & JWT
    secret_key: str = ""
    access_token_expire_minutes: int = 720
    google_client_id: str = ""
    google_client_secret: str = ""
    initial_head_email: str = ""
    bootstrap_users: str = ""

    # Gmail API
    gmail_sender: str = ""
    gmail_refresh_token: str = ""

    # Google Sheets API
    google_sheet_id: str = ""
    google_sheet_range: str = "Leave Tracker!A:H"
    google_wfh_sheet_range: str = "WFH Tracker!A:E"
    google_service_account_json: str = ""

    # Gemini AI API
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.1-flash-lite"

    # Scheduled jobs
    job_token: str = ""
    enable_email_scheduler: bool = True

    # External training workbook path (kept outside repo; empty by default)
    training_material_path: str = ""
    learning_attachment_filename: str = "Learning_Material.xlsx"

    # Configurable scorecard & role-fit subject weights (sum normalized at compute time)
    score_weight_excel: float = 0.25
    score_weight_sql: float = 0.40
    score_weight_python: float = 0.35

    @model_validator(mode="after")
    def validate_settings(self) -> "Settings":
        # Validate timezone string early so invalid config fails at startup.
        ZoneInfo(self.app_timezone)

        if self.app_env == "production":
            missing = []
            if not self.secret_key or self.secret_key.startswith(("replace-", "<paste", "generate-")):
                missing.append("SECRET_KEY")
            if not self.google_client_id:
                missing.append("GOOGLE_CLIENT_ID")
            if not self.job_token or self.job_token.startswith("replace-"):
                missing.append("JOB_TOKEN")
            if not self.database_url_override and not (
                self.postgres_user and self.postgres_password and self.postgres_db
            ):
                missing.append("DATABASE_URL")
            if missing:
                raise ValueError(
                    f"Missing required production settings: {', '.join(missing)}"
                )
        return self

    @property
    def effective_secret_key(self) -> str:
        """Return configured SECRET_KEY, or an explicit dev-only fallback outside production."""
        if self.secret_key and not self.secret_key.startswith(("replace-", "<paste", "generate-")):
            return self.secret_key
        if self.app_env == "production":
            raise ValueError("SECRET_KEY must be set in production")
        return "dev-insecure-local-secret-change-before-production"

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.app_timezone)

    @property
    def parsed_bootstrap_users(self) -> list[dict[str, str]]:
        """Parse BOOTSTRAP_USERS from JSON array or semicolon/comma-separated email:role:name entries."""
        raw = (self.bootstrap_users or "").strip()
        if not raw:
            return []
        valid_roles = {"head", "manager", "mentor"}
        entries: list[dict[str, str]] = []
        if raw.startswith("["):
            try:
                loaded = json.loads(raw)
                if isinstance(loaded, list):
                    for item in loaded:
                        if not isinstance(item, dict):
                            continue
                        email = str(item.get("email", "")).strip().lower()
                        role = str(item.get("role", "")).strip().lower()
                        name = str(item.get("name", "")).strip() or email.split("@")[0]
                        if email and role in valid_roles:
                            entries.append({"email": email, "role": role, "name": name})
                    return entries
            except json.JSONDecodeError:
                pass
        for chunk in raw.replace(";", ",").split(","):
            part = chunk.strip()
            if not part:
                continue
            pieces = [p.strip() for p in part.split(":")]
            if len(pieces) >= 2:
                email = pieces[0].lower()
                role = pieces[1].lower()
                name = pieces[2] if len(pieces) >= 3 and pieces[2] else email.split("@")[0]
                if email and role in valid_roles:
                    entries.append({"email": email, "role": role, "name": name})
        return entries

    @property
    def database_url(self) -> str:
        if self.database_url_override:
            url = self.database_url_override
            # Normalize postgres:// or postgresql:// to SQLAlchemy psycopg3 dialect.
            if url.startswith("postgres://"):
                url = "postgresql+psycopg://" + url[len("postgres://") :]
            elif url.startswith("postgresql://"):
                url = "postgresql+psycopg://" + url[len("postgresql://") :]
            return url
        if not (self.postgres_user and self.postgres_password and self.postgres_db):
            raise ValueError("Set DATABASE_URL or POSTGRES_* values in .env")
        return URL.create(
            drivername="postgresql+psycopg",
            username=self.postgres_user,
            password=self.postgres_password,
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        ).render_as_string(hide_password=False)


settings = Settings()
