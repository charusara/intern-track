"""Clean schema: drop legacy unused tables/columns, add source_sheet and proper FK cascades.

Revision ID: 0005_clean_schema
Revises: 0004_complete_refinement
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa

revision = "0005_clean_schema"
down_revision = "0004_complete_refinement"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Preserve any valid department allocation before dropping legacy department_id/team_id
    op.execute(
        """
        UPDATE interns
        SET department_allocation = (
            SELECT d.name FROM departments d WHERE d.id = interns.department_id
        )
        WHERE department_allocation IS NULL
          AND department_id IS NOT NULL
          AND EXISTS (
              SELECT 1 FROM departments d
              WHERE d.id = interns.department_id
                AND d.name IN ('Data Engineering', 'Power BI', 'Data Science')
          )
        """
    )

    # Add source_sheet and programme_year metadata for the 4 workbook sheets
    op.add_column(
        "learning_weeks",
        sa.Column("programme_year", sa.Integer(), nullable=False, server_default="2027"),
    )
    op.add_column(
        "learning_topics",
        sa.Column("source_sheet", sa.String(length=64), nullable=False, server_default="SQL & Python"),
    )
    op.create_index("ix_learning_topics_source_sheet", "learning_topics", ["source_sheet"])

    op.add_column(
        "learning_resources",
        sa.Column("source_sheet", sa.String(length=64), nullable=False, server_default="Online Resource"),
    )
    op.add_column(
        "learning_resources",
        sa.Column("subtopics_text", sa.Text(), nullable=False, server_default=""),
    )
    op.add_column(
        "learning_resources",
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_learning_resources_source_sheet", "learning_resources", ["source_sheet"])

    # Backfill accurate source_sheet on any pre-existing curriculum rows without losing edits
    op.execute(
        """
        UPDATE learning_topics
        SET source_sheet = 'Pre-Induction (Soft Skills, Exc'
        WHERE week_id IN (SELECT id FROM learning_weeks WHERE week_number = 1)
        """
    )
    op.execute(
        """
        UPDATE learning_topics
        SET source_sheet = 'Data Fundamentatls'
        WHERE week_id IN (SELECT id FROM learning_weeks WHERE week_number = 10)
        """
    )
    op.execute(
        """
        UPDATE learning_resources
        SET source_sheet = 'Pre-Induction (Soft Skills, Exc'
        WHERE url LIKE '%nptel.ac.in%' OR url LIKE '%drive.google.com%'
        """
    )

    # Drop legacy org columns from interns & users
    with op.batch_alter_table("interns") as batch_op:
        batch_op.drop_index("ix_interns_team_id")
        batch_op.drop_index("ix_interns_department_id")
        batch_op.drop_column("team_id")
        batch_op.drop_column("department_id")

    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_index("ix_users_team_id")
        batch_op.drop_index("ix_users_department_id")
        batch_op.drop_column("team_id")
        batch_op.drop_column("department_id")

    op.create_index("ix_users_role", "users", ["role"])
    op.create_index("ix_rotation_batches_phase", "rotation_batches", ["phase"])
    op.create_index("ix_mentor_assignments_batch_id", "mentor_assignments", ["batch_id"])
    op.create_index("ix_mentor_assignments_intern_id", "mentor_assignments", ["intern_id"])
    op.create_index("ix_mentor_assignments_mentor_id", "mentor_assignments", ["mentor_id"])
    op.create_index("ix_use_case_assignments_use_case_id", "use_case_assignments", ["use_case_id"])

    # Drop unused legacy tables
    op.drop_table("teams")
    op.drop_table("departments")
    op.drop_table("holidays")
    op.drop_table("plan_templates")
    op.drop_table("programme_config")
    op.drop_table("email_log")


def downgrade() -> None:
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
    )
    op.create_table(
        "holidays",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
    )
    op.create_table(
        "departments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("head_name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "teams",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id"), nullable=False),
        sa.Column("lead_name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.drop_index("ix_use_case_assignments_use_case_id", table_name="use_case_assignments")
    op.drop_index("ix_mentor_assignments_mentor_id", table_name="mentor_assignments")
    op.drop_index("ix_mentor_assignments_intern_id", table_name="mentor_assignments")
    op.drop_index("ix_mentor_assignments_batch_id", table_name="mentor_assignments")
    op.drop_index("ix_rotation_batches_phase", table_name="rotation_batches")
    op.drop_index("ix_users_role", table_name="users")

    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("department_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("team_id", sa.Integer(), nullable=True))

    with op.batch_alter_table("interns") as batch_op:
        batch_op.add_column(sa.Column("department_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("team_id", sa.Integer(), nullable=True))

    op.drop_index("ix_learning_resources_source_sheet", table_name="learning_resources")
    op.drop_column("learning_resources", "display_order")
    op.drop_column("learning_resources", "subtopics_text")
    op.drop_column("learning_resources", "source_sheet")
    op.drop_index("ix_learning_topics_source_sheet", table_name="learning_topics")
    op.drop_column("learning_topics", "source_sheet")
    op.drop_column("learning_weeks", "programme_year")
