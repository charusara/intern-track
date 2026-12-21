"""Add nullable merge_context_json column to email_schedules for per-recipient Excel placeholder merging.

Revision ID: 0013_schedule_merge_context
Revises: 0012_schedule_attachment_blob
Create Date: 2026-12-21
"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "0013_schedule_merge_context"
down_revision = "0012_schedule_attachment_blob"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "email_schedules",
        sa.Column("merge_context_json", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("email_schedules", "merge_context_json")
