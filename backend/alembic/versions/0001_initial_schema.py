"""Initial InternTrack database schema.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "interns",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("email", name="uq_interns_email"),
    )
    op.create_index("ix_interns_email", "interns", ["email"], unique=True)

    op.create_table(
        "rotation_batches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("phase", sa.Integer(), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "mentor_assignments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("rotation_batches.id"), nullable=False),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=False),
        sa.Column("mentor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("phase", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False, server_default="shuffled"),
        sa.UniqueConstraint("batch_id", "intern_id", name="uq_batch_intern"),
    )

    op.create_table(
        "programme_config",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("programme_start_date", sa.Date(), nullable=False),
        sa.Column("holiday_rule", sa.String(length=16), nullable=False, server_default="shift"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "plan_templates",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("week_number", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("week_number", name="uq_plan_templates_week_number"),
    )

    op.create_table(
        "holidays",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.UniqueConstraint("date", name="uq_holidays_date"),
    )

    op.create_table(
        "email_log",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("week_number", sa.Integer(), nullable=False),
        sa.Column("plan_title", sa.String(length=255), nullable=False),
        sa.Column("recipient_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("recipients_summary", sa.Text(), nullable=False, server_default=""),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("detail", sa.Text(), nullable=True),
    )

    op.create_table(
        "leave_records",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("requested_date", sa.Date(), nullable=True),
        sa.Column("day_type", sa.String(length=16), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("days", sa.Float(), nullable=False),
        sa.Column("approver", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("comments", sa.Text(), nullable=False, server_default=""),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("intern_id", "date", name="uq_leave_intern_date"),
    )
    op.create_index("ix_leave_records_intern_id", "leave_records", ["intern_id"])
    op.create_index("ix_leave_records_date", "leave_records", ["date"])

    op.create_table(
        "subtopics",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("subject", sa.String(length=64), nullable=False),
        sa.Column("topic", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.UniqueConstraint("subject", "topic", "name", name="uq_subtopic_subject_topic_name"),
    )
    op.create_index("ix_subtopics_subject", "subtopics", ["subject"])

    op.create_table(
        "subtopic_scores",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=False),
        sa.Column("mentor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("subtopic_id", sa.Integer(), sa.ForeignKey("subtopics.id"), nullable=False),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("comment", sa.Text(), nullable=False, server_default=""),
        sa.Column("scored_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_subtopic_scores_intern_id", "subtopic_scores", ["intern_id"])
    op.create_index("ix_subtopic_scores_mentor_id", "subtopic_scores", ["mentor_id"])
    op.create_index("ix_subtopic_scores_subtopic_id", "subtopic_scores", ["subtopic_id"])
    op.create_index("ix_subtopic_scores_scored_at", "subtopic_scores", ["scored_at"])

    op.create_table(
        "subject_scores",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=False),
        sa.Column("mentor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("subject", sa.String(length=64), nullable=False),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("comment", sa.Text(), nullable=False, server_default=""),
        sa.Column("scored_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_subject_scores_intern_id", "subject_scores", ["intern_id"])
    op.create_index("ix_subject_scores_mentor_id", "subject_scores", ["mentor_id"])
    op.create_index("ix_subject_scores_subject", "subject_scores", ["subject"])
    op.create_index("ix_subject_scores_scored_at", "subject_scores", ["scored_at"])

    op.create_table(
        "assistant_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("mode", sa.String(length=32), nullable=False, server_default="ask"),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column("tools_used", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_assistant_logs_user_id", "assistant_logs", ["user_id"])


def downgrade() -> None:
    op.drop_table("assistant_logs")
    op.drop_table("subject_scores")
    op.drop_table("subtopic_scores")
    op.drop_table("subtopics")
    op.drop_table("leave_records")
    op.drop_table("email_log")
    op.drop_table("holidays")
    op.drop_table("plan_templates")
    op.drop_table("programme_config")
    op.drop_table("mentor_assignments")
    op.drop_table("rotation_batches")
    op.drop_table("interns")
    op.drop_table("users")
