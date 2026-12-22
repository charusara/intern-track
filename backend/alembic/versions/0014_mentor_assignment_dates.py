"""Add optional per-assignment period_start and period_end dates on mentor_assignments.

Revision ID: 0014_mentor_assignment_dates
Revises: 0013_schedule_merge_context
Create Date: 2026-12-22
"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "0014_mentor_assignment_dates"
down_revision = "0013_schedule_merge_context"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "mentor_assignments",
        sa.Column("period_start", sa.Date(), nullable=True),
    )
    op.add_column(
        "mentor_assignments",
        sa.Column("period_end", sa.Date(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("mentor_assignments", "period_end")
    op.drop_column("mentor_assignments", "period_start")
