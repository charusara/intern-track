"""Phase 4: Add leave_type and half_day to leave_records; create wfh_records table.

Revision ID: 0007_phase4_attendance_wfh
Revises: 0006_phase2_roles_batches
Create Date: 2026-12-14
"""

from alembic import op
import sqlalchemy as sa

revision = "0007_phase4_attendance_wfh"
down_revision = "0006_phase2_roles_batches"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    leave_cols = {c["name"] for c in inspector.get_columns("leave_records")}
    if "leave_type" not in leave_cols:
        op.add_column(
            "leave_records",
            sa.Column("leave_type", sa.String(length=24), nullable=False, server_default="casual"),
        )
    if "half_day" not in leave_cols:
        op.add_column(
            "leave_records",
            sa.Column("half_day", sa.Boolean(), nullable=False, server_default=sa.false()),
        )

    op.execute(
        """
        UPDATE leave_records
        SET
            half_day = CASE WHEN day_type = 'half' OR days = 0.5 THEN TRUE ELSE FALSE END,
            leave_type = CASE
                WHEN LOWER(category) IN ('sick', 'menstrual') THEN 'sick'
                WHEN LOWER(category) = 'casual' THEN 'casual'
                WHEN LOWER(category) IN ('planned', 'optional') THEN 'planned'
                WHEN LOWER(category) IN ('college', 'college leave') THEN 'college'
                ELSE 'other'
            END
        """
    )

    if not inspector.has_table("wfh_records"):
        op.create_table(
            "wfh_records",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "intern_id",
                sa.Integer(),
                sa.ForeignKey("interns.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("date", sa.Date(), nullable=False),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
            sa.Column(
                "recorded_by",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "synced_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.UniqueConstraint("intern_id", "date", name="uq_wfh_intern_date"),
        )
        op.create_index("ix_wfh_records_intern_id", "wfh_records", ["intern_id"])
        op.create_index("ix_wfh_records_date", "wfh_records", ["date"])


def downgrade() -> None:
    op.drop_table("wfh_records")
    op.drop_column("leave_records", "half_day")
    op.drop_column("leave_records", "leave_type")
