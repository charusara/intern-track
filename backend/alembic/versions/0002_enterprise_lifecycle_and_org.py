"""Add organisation tables, intern lifecycle fields, history, activities, audit, notifications.

Revision ID: 0002_enterprise_lifecycle_and_org
Revises: 0001_initial_schema
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa

revision = "0002_org_and_lifecycle"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "departments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("head_name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("code", name="uq_departments_code"),
        sa.UniqueConstraint("name", name="uq_departments_name"),
    )
    op.create_index("ix_departments_code", "departments", ["code"], unique=True)

    op.create_table(
        "teams",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id"), nullable=False),
        sa.Column("lead_name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("department_id", "name", name="uq_team_dept_name"),
    )
    op.create_index("ix_teams_department_id", "teams", ["department_id"])

    op.add_column(
        "users",
        sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id"), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("team_id", sa.Integer(), sa.ForeignKey("teams.id"), nullable=True),
    )
    op.create_index("ix_users_department_id", "users", ["department_id"])
    op.create_index("ix_users_team_id", "users", ["team_id"])

    op.add_column(
        "interns",
        sa.Column("intern_code", sa.String(length=32), nullable=True),
    )
    op.add_column(
        "interns",
        sa.Column(
            "internship_title",
            sa.String(length=255),
            nullable=False,
            server_default="Data & Analytics Intern",
        ),
    )
    op.add_column(
        "interns",
        sa.Column("status", sa.String(length=32), nullable=False, server_default="active"),
    )
    op.add_column(
        "interns",
        sa.Column("department_id", sa.Integer(), sa.ForeignKey("departments.id"), nullable=True),
    )
    op.add_column(
        "interns",
        sa.Column("team_id", sa.Integer(), sa.ForeignKey("teams.id"), nullable=True),
    )
    op.add_column(
        "interns",
        sa.Column("mentor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
    )
    op.add_column(
        "interns",
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
    )
    op.create_index("ix_interns_intern_code", "interns", ["intern_code"], unique=True)
    op.create_index("ix_interns_status", "interns", ["status"])
    op.create_index("ix_interns_department_id", "interns", ["department_id"])
    op.create_index("ix_interns_team_id", "interns", ["team_id"])
    op.create_index("ix_interns_mentor_id", "interns", ["mentor_id"])

    op.create_table(
        "internship_status_history",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=False),
        sa.Column("from_status", sa.String(length=32), nullable=True),
        sa.Column("to_status", sa.String(length=32), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("changed_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_internship_status_history_intern_id", "internship_status_history", ["intern_id"])
    op.create_index("ix_internship_status_history_changed_at", "internship_status_history", ["changed_at"])

    op.create_table(
        "internship_activities",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("interns.id"), nullable=True),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_internship_activities_intern_id", "internship_activities", ["intern_id"])
    op.create_index("ix_internship_activities_created_at", "internship_activities", ["created_at"])

    op.create_table(
        "notifications",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("category", sa.String(length=32), nullable=False, server_default="system"),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_notifications_user_id", "notifications", ["user_id"])
    op.create_index("ix_notifications_is_read", "notifications", ["is_read"])
    op.create_index("ix_notifications_created_at", "notifications", ["created_at"])

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("actor_email", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("entity_type", sa.String(length=64), nullable=False),
        sa.Column("entity_id", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("details", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])


def downgrade() -> None:
    op.drop_table("audit_logs")
    op.drop_table("notifications")
    op.drop_table("internship_activities")
    op.drop_table("internship_status_history")

    op.drop_index("ix_interns_mentor_id", table_name="interns")
    op.drop_index("ix_interns_team_id", table_name="interns")
    op.drop_index("ix_interns_department_id", table_name="interns")
    op.drop_index("ix_interns_status", table_name="interns")
    op.drop_index("ix_interns_intern_code", table_name="interns")
    op.drop_column("interns", "notes")
    op.drop_column("interns", "mentor_id")
    op.drop_column("interns", "team_id")
    op.drop_column("interns", "department_id")
    op.drop_column("interns", "status")
    op.drop_column("interns", "internship_title")
    op.drop_column("interns", "intern_code")

    op.drop_index("ix_users_team_id", table_name="users")
    op.drop_index("ix_users_department_id", table_name="users")
    op.drop_column("users", "team_id")
    op.drop_column("users", "department_id")

    op.drop_table("teams")
    op.drop_table("departments")
