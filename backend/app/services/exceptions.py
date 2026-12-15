class ConflictError(ValueError):
    """Raised when creating or updating a record conflicts with existing data or rules."""


class NotFoundError(LookupError):
    """Raised when a requested entity does not exist."""


class AuthorizationError(PermissionError):
    """Raised when an authenticated user is not permitted to access a resource."""
