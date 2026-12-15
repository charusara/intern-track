"""Phase 2: Simplify roles, remove batch code, add phase column to scores.

Revision ID: 0006_phase2_roles_batches
Revises: 0005_clean_schema
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa

revision = "0006_phase2_roles_batches"
down_revision = "0005_clean_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Normalize legacy user roles to: head, manager, mentor, intern
    op.execute(
        """
        UPDATE users
        SET role = 'manager'
        WHERE role IN ('hr_coordinator', 'department_manager')
        """
    )
    op.execute(
        """
        UPDATE users
        SET role = 'intern'
        WHERE role = 'viewer'
        """
    )

    # 2. Drop batch code column and replace General Cohort naming
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    batch_indexes = {idx["name"] for idx in inspector.get_indexes("batches")}
    if "ix_batches_code" in batch_indexes:
        op.drop_index("ix_batches_code", table_name="batches")
    batch_cols = {c["name"] for c in inspector.get_columns("batches")}
    if "code" in batch_cols:
        op.drop_column("batches", "code")

    op.execute(
        """
        UPDATE batches
        SET name = '2026 Batch', programme_year = 2026
        WHERE name = 'General Cohort'
        """
    )

    # 3. Add phase column to subtopic_scores and subject_scores for Phase 1 / Phase 2 scoping
    sub_cols = {c["name"] for c in inspector.get_columns("subtopic_scores")}
    if "phase" not in sub_cols:
        op.add_column(
            "subtopic_scores",
            sa.Column("phase", sa.Integer(), nullable=False, server_default="1"),
        )

    subj_cols = {c["name"] for c in inspector.get_columns("subject_scores")}
    if "phase" not in subj_cols:
        op.add_column(
            "subject_scores",
            sa.Column("phase", sa.Integer(), nullable=False, server_default="1"),
        )


def downgrade() -> None:
    op.drop_column("subject_scores", "phase")
    op.drop_column("subtopic_scores", "phase")
    op.add_column(
        "batches",
        sa.Column("code", sa.String(length=32), nullable=True),
    )
