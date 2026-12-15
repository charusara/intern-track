class IntegrationNotConfiguredError(RuntimeError):
    """Raised when an external service integration lacks required environment configuration."""


class ExternalServiceError(RuntimeError):
    """Raised when an external API returns an unexpected error."""


class AuthenticationError(ValueError):
    """Raised when Google ID token or JWT verification fails."""
