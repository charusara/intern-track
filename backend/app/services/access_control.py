"""Centralized backend authorization and data-scoping rules.

Staff login roles:
- head / manager: full cohort access and administration
- mentor: strictly interns where intern.mentor_id or intern.second_mentor_id equals their user id
"""

from sqlalchemy.orm import Session

from app.models.intern import Intern
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.services.exceptions import AuthorizationError

ADMIN_ROLES = {"head", "manager"}
STAFF_ROLES = {"head", "manager", "mentor"}


def is_head_or_manager(user: User | None) -> bool:
    return bool(user is not None and user.role in ADMIN_ROLES)


def get_assigned_intern_ids_for_mentor(db: Session, mentor_id: int) -> set[int]:
    """Return IDs of interns where this mentor occupies either mentor slot."""
    interns = InternRepository(db).list_interns(include_inactive=True)
    return {
        i.id
        for i in interns
        if i.mentor_id == mentor_id or i.second_mentor_id == mentor_id
    }


def get_permitted_intern_ids(db: Session, user: User) -> set[int] | None:
    """Return permitted intern IDs for the given staff user, or None if unrestricted."""
    if is_head_or_manager(user):
        return None
    if user.role == "mentor":
        return get_assigned_intern_ids_for_mentor(db, user.id)
    return set()


def get_visible_score_mentor_id(user: User | None) -> int | None:
    """For mentors, restrict score rows to only those entered by this mentor (updated in Phase 2)."""
    if user is not None and user.role == "mentor":
        return user.id
    return None


def ensure_can_view_intern(db: Session, user: User, intern: Intern) -> None:
    permitted = get_permitted_intern_ids(db, user)
    if permitted is not None and intern.id not in permitted:
        if user.role == "mentor":
            raise AuthorizationError("Mentors may only access interns assigned to them.")
        raise AuthorizationError("You do not have permission to access this intern record.")


def ensure_can_view_intern_scores(db: Session, user: User, intern: Intern) -> None:
    ensure_can_view_intern(db, user, intern)


def ensure_can_edit_intern_scores(db: Session, user: User, intern: Intern) -> None:
    if is_head_or_manager(user):
        return
    if user.role == "mentor":
        if intern.id in get_assigned_intern_ids_for_mentor(db, user.id):
            return
        raise AuthorizationError(
            "Mentors may only enter or edit performance scores for their assigned interns."
        )
    raise AuthorizationError("Only the Intern Head, Manager, or an assigned Mentor may edit scores.")


def ensure_can_add_intern_note(db: Session, user: User, intern: Intern) -> None:
    if is_head_or_manager(user):
        return
    if user.role == "mentor" and intern.id in get_assigned_intern_ids_for_mentor(db, user.id):
        return
    raise AuthorizationError("Only the Intern Head, Manager, or an assigned Mentor may add intern notes.")
