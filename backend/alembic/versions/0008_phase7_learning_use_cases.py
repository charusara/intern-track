"""Phase 7: Add is_active to use_cases and learning_workbooks table for workbook bytea storage.

Revision ID: 0008_phase7_learning_use_cases
Revises: 0007_phase4_attendance_wfh
Create Date: 2026-12-15
"""

from alembic import op
import sqlalchemy as sa

revision = "0008_phase7_learning_use_cases"
down_revision = "0007_phase4_attendance_wfh"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    uc_cols = {c["name"] for c in inspector.get_columns("use_cases")}
    if "is_active" not in uc_cols:
        op.add_column(
            "use_cases",
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        )

    tables = set(inspector.get_table_names())
    if "learning_workbooks" not in tables:
        op.create_table(
            "learning_workbooks",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "filename",
                sa.String(length=255),
                nullable=False,
                server_default="Training Material.xlsx",
            ),
            sa.Column(
                "content_type",
                sa.String(length=128),
                nullable=False,
                server_default="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ),
            sa.Column("file_bytes", sa.LargeBinary(), nullable=False),
            sa.Column("file_size", sa.Integer(), nullable=False, server_default="0"),
            sa.Column(
                "uploaded_by",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )


def downgrade() -> None:
    op.drop_table("learning_workbooks")
    op.drop_column("use_cases", "is_active")
