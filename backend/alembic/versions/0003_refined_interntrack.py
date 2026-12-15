"""Add batches, attendance, intern notes, curriculum weeks/topics/resources, use cases, email schedules.

Revision ID: 0003_refined_interntrack
Revises: 0002_org_and_lifecycle
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa

revision = "0003_refined_interntrack"
down_revision = "0002_org_and_lifecycle"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "batches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("programme_year", sa.Integer(), nullable=False, server_default="2027"),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("code", name="uq_batches_code"),
        sa.UniqueConstraint("name", name="uq_batches_name"),
    )
    op.create_index("ix_batches_code", "batches", ["code"], unique=True)

    op.add_column(
        "interns",
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id"), nullable=True),
    )
    op.add_column(
        "interns",
        sa.Column("department_allocation", sa.String(length=64), nullable=True),
    )
    op.create_index("ix_interns_batch_id", "interns", ["batch_id"])
    op.create_index("ix_interns_department_allocation", "interns", ["department_allocation"])

    op.add_column(
        "rotation_batches",
        sa.Column("cohort_batch_id", sa.Integer(), sa.ForeignKey("batches.id"), nullable=True),
    )
    op.add_column(
        "rotation_batches",
        sa.Column("confirmed_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
    )
    op.add_column(
        "rotation_batches",
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_rotation_batches_cohort_batch_id", "rotation_batches", ["cohort_batch_id"])

    op.add_column(
        "subtopic_scores",
        sa.Column("max_score", sa.Integer(), nullable=False, server_default="5"),
    )
    op.add_column(
        "subtopic_scores",
        sa.Column("assessment_date", sa.Date(), nullable=True),
    )

    op.create_table(
        "attendance_records",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="present"),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("recorded_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("intern_id", "date", name="uq_attendance_intern_date"),
    )
    op.create_index("ix_attendance_records_intern_id", "attendance_records", ["intern_id"])
    op.create_index("ix_attendance_records_date", "attendance_records", ["date"])

    op.create_table(
        "intern_notes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=False),
        sa.Column("author_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_intern_notes_intern_id", "intern_notes", ["intern_id"])
    op.create_index("ix_intern_notes_created_at", "intern_notes", ["created_at"])

    op.create_table(
        "learning_weeks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("week_number", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("week_start_date", sa.Date(), nullable=True),
        sa.Column("technologies", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("learning_objectives", sa.Text(), nullable=False, server_default=""),
        sa.Column("study_instructions", sa.Text(), nullable=False, server_default=""),
        sa.Column("material_markdown", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_published", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("week_number", name="uq_learning_weeks_week_number"),
    )
    op.create_index("ix_learning_weeks_week_number", "learning_weeks", ["week_number"], unique=True)

    op.create_table(
        "learning_topics",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("week_id", sa.Integer(), sa.ForeignKey("learning_weeks.id"), nullable=False),
        sa.Column("technology", sa.String(length=128), nullable=False),
        sa.Column("topic_name", sa.String(length=255), nullable=False),
        sa.Column("subtopics_text", sa.Text(), nullable=False, server_default=""),
        sa.Column("comments", sa.Text(), nullable=False, server_default=""),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_learning_topics_week_id", "learning_topics", ["week_id"])

    op.create_table(
        "learning_resources",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("topic_id", sa.Integer(), sa.ForeignKey("learning_topics.id"), nullable=True),
        sa.Column("technology", sa.String(length=128), nullable=False),
        sa.Column("topic_name", sa.String(length=255), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False, server_default="Reference Link"),
        sa.Column("url", sa.Text(), nullable=False),
    )
    op.create_index("ix_learning_resources_topic_id", "learning_resources", ["topic_id"])

    op.create_table(
        "use_cases",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id"), nullable=True),
        sa.Column("technology", sa.String(length=32), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("problem_statement", sa.Text(), nullable=False, server_default=""),
        sa.Column("requirements", sa.Text(), nullable=False, server_default=""),
        sa.Column("template_markdown", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_use_cases_batch_id", "use_cases", ["batch_id"])
    op.create_index("ix_use_cases_technology", "use_cases", ["technology"])

    op.create_table(
        "use_case_assignments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id"), nullable=True),
        sa.Column("technology", sa.String(length=32), nullable=False),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=False),
        sa.Column("use_case_id", sa.Integer(), sa.ForeignKey("use_cases.id"), nullable=False),
        sa.Column("assignment_date", sa.Date(), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False, server_default="shuffled"),
        sa.Column("confirmed_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("batch_id", "technology", "intern_id", name="uq_uc_batch_tech_intern"),
    )
    op.create_index("ix_use_case_assignments_batch_id", "use_case_assignments", ["batch_id"])
    op.create_index("ix_use_case_assignments_technology", "use_case_assignments", ["technology"])
    op.create_index("ix_use_case_assignments_intern_id", "use_case_assignments", ["intern_id"])

    op.create_table(
        "email_schedules",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("schedule_type", sa.String(length=32), nullable=False, server_default="weekly"),
        sa.Column("week_id", sa.Integer(), sa.ForeignKey("learning_weeks.id"), nullable=True),
        sa.Column("technology", sa.String(length=32), nullable=True),
        sa.Column("subject", sa.String(length=255), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("attachments_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("recipient_emails_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("scheduled_for", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="scheduled"),
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_error", sa.Text(), nullable=False, server_default=""),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_email_schedules_week_id", "email_schedules", ["week_id"])
    op.create_index("ix_email_schedules_scheduled_for", "email_schedules", ["scheduled_for"])
    op.create_index("ix_email_schedules_status", "email_schedules", ["status"])

    op.create_table(
        "email_delivery_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("schedule_id", sa.Integer(), sa.ForeignKey("email_schedules.id"), nullable=False),
        sa.Column("recipient_email", sa.String(length=255), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("provider_message_id", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("error_detail", sa.Text(), nullable=False, server_default=""),
        sa.Column("attempted_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_email_delivery_logs_schedule_id", "email_delivery_logs", ["schedule_id"])


def downgrade() -> None:
    op.drop_table("email_delivery_logs")
    op.drop_table("email_schedules")
    op.drop_table("use_case_assignments")
    op.drop_table("use_cases")
    op.drop_table("learning_resources")
    op.drop_table("learning_topics")
    op.drop_table("learning_weeks")
    op.drop_table("intern_notes")
    op.drop_table("attendance_records")
    op.drop_column("subtopic_scores", "assessment_date")
    op.drop_column("subtopic_scores", "max_score")
    op.drop_index("ix_rotation_batches_cohort_batch_id", table_name="rotation_batches")
    op.drop_column("rotation_batches", "confirmed_at")
    op.drop_column("rotation_batches", "confirmed_by")
    op.drop_column("rotation_batches", "cohort_batch_id")
    op.drop_index("ix_interns_department_allocation", table_name="interns")
    op.drop_index("ix_interns_batch_id", table_name="interns")
    op.drop_column("interns", "department_allocation")
    op.drop_column("interns", "batch_id")
    op.drop_table("batches")
