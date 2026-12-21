"""Phase 1 v1.1.0: Deactivate legacy intern-role login accounts (staff-only users).

Revision ID: 0010_phase1_staff_only_roles
Revises: 0009_v2_refinements
Create Date: 2026-12-21
"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "0010_phase1_staff_only_roles"
down_revision = "0009_v2_refinements"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Deactivate existing user accounts with role='intern' without deleting history or touching interns table."""
    bind = op.get_bind()
    bind.execute(
        sa.text(
            """
            UPDATE users
            SET is_active = FALSE,
                deactivated_at = COALESCE(deactivated_at, CURRENT_TIMESTAMP),
                deactivation_note = COALESCE(
                    NULLIF(TRIM(deactivation_note), ''),
                    'Deactivated in v1.1.0: intern login role removed (intern record preserved).'
                )
            WHERE role = 'intern'
              AND is_active = TRUE
            """
        )
    )


def downgrade() -> None:
    """Keep deactivated intern accounts inactive for safety (reversible metadata cleanup not destructive)."""
    # Intentionally a no-op so downgrading never re-enables removed portal login roles.
    pass
