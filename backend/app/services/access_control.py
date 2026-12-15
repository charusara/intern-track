"""Centralized backend authorization and data-scoping rules.

Roles:
- head / manager: full cohort access and administration
- mentor: strictly their assigned interns (primary or secondary); only scores they entered
- intern: strictly their own matching intern record (by email), read-only
"""

from sqlalchemy.orm import Session

from app.models.intern import Intern
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.rotation_repo import RotationRepository
from app.services.exceptions import AuthorizationError

ADMIN_ROLES = {"head", "manager"}


def is_head_or_manager(user: User | None) -> bool:
    return bool(user is not None and user.role in ADMIN_ROLES)


def get_assigned_intern_ids_for_mentor(db: Session, mentor_id: int) -> set[int]:
    """Return IDs of interns currently assigned to this mentor (primary or secondary)."""
    interns = InternRepository(db).list_interns(include_inactive=True)
    direct_ids = {
        i.id
        for i in interns
        if i.mentor_id == mentor_id or i.second_mentor_id == mentor_id
    }
    rot_ids = RotationRepository(db).get_intern_ids_for_mentor(mentor_id)
    intern_by_id = {i.id: i for i in interns}
    valid_rot_ids = set()
    for iid in rot_ids:
        i = intern_by_id.get(iid)
        if i is None:
            continue
        if i.mentor_id is None or i.mentor_id == mentor_id or i.second_mentor_id == mentor_id:
            valid_rot_ids.add(iid)
    return direct_ids | valid_rot_ids


def get_permitted_intern_ids(db: Session, user: User) -> set[int] | None:
    """Return permitted intern IDs for the given user, or None if unrestricted."""
    if is_head_or_manager(user):
        return None
    if user.role == "mentor":
        return get_assigned_intern_ids_for_mentor(db, user.id)
    if user.role == "intern":
        email = user.email.strip().lower()
        return {
            i.id
            for i in InternRepository(db).list_interns(include_inactive=True)
            if i.email.strip().lower() == email
        }
    return set()


def get_visible_score_mentor_id(user: User | None) -> int | None:
    """For mentors, restrict score rows to only those entered by this mentor."""
    if user is not None and user.role == "mentor":
        return user.id
    return None


def ensure_can_view_intern(db: Session, user: User, intern: Intern) -> None:
    permitted = get_permitted_intern_ids(db, user)
    if permitted is not None and intern.id not in permitted:
        if user.role == "mentor":
            raise AuthorizationError("Mentors may only access interns assigned to them.")
        if user.role == "intern":
            raise AuthorizationError("Interns may only view their own profile and records.")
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
