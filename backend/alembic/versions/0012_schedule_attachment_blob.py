"""Group F v1.1.1: Store weekly email .xlsx attachment snapshot metadata and binary on email_schedules.

Revision ID: 0012_schedule_attachment_blob
Revises: 0011_scoring_slots_no_phase
Create Date: 2026-12-21
"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "0012_schedule_attachment_blob"
down_revision = "0011_scoring_slots_no_phase"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "email_schedules",
        sa.Column("attachment_filename", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "email_schedules",
        sa.Column("attachment_size", sa.Integer(), nullable=True),
    )
    op.add_column(
        "email_schedules",
        sa.Column("attachment_bytes", sa.LargeBinary(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("email_schedules", "attachment_bytes")
    op.drop_column("email_schedules", "attachment_size")
    op.drop_column("email_schedules", "attachment_filename")
