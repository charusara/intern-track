"""Add second_mentor_id, mentor_role, subject_scores assessment fields, email_recipients, batch_id on email_schedules.

Revision ID: 0004_complete_refinement
Revises: 0003_refined_interntrack
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa

revision = "0004_complete_refinement"
down_revision = "0003_refined_interntrack"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "interns",
        sa.Column("second_mentor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
    )
    op.create_index("ix_interns_second_mentor_id", "interns", ["second_mentor_id"])

    op.add_column(
        "subject_scores",
        sa.Column("max_score", sa.Integer(), nullable=False, server_default="5"),
    )
    op.add_column(
        "subject_scores",
        sa.Column("assessment_date", sa.Date(), nullable=True),
    )

    with op.batch_alter_table("mentor_assignments") as batch_op:
        batch_op.add_column(
            sa.Column("mentor_role", sa.String(length=16), nullable=False, server_default="primary")
        )
        batch_op.drop_constraint("uq_batch_intern", type_="unique")
        batch_op.create_unique_constraint(
            "uq_batch_intern_role", ["batch_id", "intern_id", "mentor_role"]
        )

    op.add_column(
        "email_schedules",
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id"), nullable=True),
    )
    op.create_index("ix_email_schedules_batch_id", "email_schedules", ["batch_id"])

    op.create_table(
        "email_recipients",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("recipient_type", sa.String(length=24), nullable=False, server_default="custom"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("email", name="uq_email_recipients_email"),
    )
    op.create_index("ix_email_recipients_email", "email_recipients", ["email"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_email_recipients_email", table_name="email_recipients")
    op.drop_table("email_recipients")
    op.drop_index("ix_email_schedules_batch_id", table_name="email_schedules")
    op.drop_column("email_schedules", "batch_id")

    with op.batch_alter_table("mentor_assignments") as batch_op:
        batch_op.drop_constraint("uq_batch_intern_role", type_="unique")
        batch_op.create_unique_constraint("uq_batch_intern", ["batch_id", "intern_id"])
        batch_op.drop_column("mentor_role")

    op.drop_column("subject_scores", "assessment_date")
    op.drop_column("subject_scores", "max_score")
    op.drop_index("ix_interns_second_mentor_id", table_name="interns")
    op.drop_column("interns", "second_mentor_id")
