from app.domain.lifecycle import is_exited_status


class ConflictError(ValueError):
    """Raised when creating or updating a record conflicts with existing data or rules."""


class InternExitedError(ConflictError):
    """Raised when attempting to modify records of a resigned or terminated intern."""

    code = "intern_exited"

    def __init__(
        self,
        message: str = "This intern has exited the programme, so their records can no longer be changed.",
    ) -> None:
        super().__init__(message)


class NotFoundError(LookupError):
    """Raised when a requested entity does not exist."""


class AuthorizationError(PermissionError):
    """Raised when an authenticated user is not permitted to access a resource."""


def assert_intern_not_exited(intern: object) -> None:
    """Reject mutations on exited (resigned/terminated) interns with 409 intern_exited."""
    if intern is not None and is_exited_status(getattr(intern, "status", None)):
        raise InternExitedError()
