"""Version 2 schema refinements: batch_mentors, batch is_current, user/intern deactivation fields, status standardization.

Revision ID: 0009_v2_refinements
Revises: 0008_phase7_learning_use_cases
Create Date: 2026-12-18
"""

from alembic import op
import sqlalchemy as sa

revision = "0009_v2_refinements"
down_revision = "0008_phase7_learning_use_cases"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # 1. Batches: add is_current flag and mark the newest active batch current if none set
    batch_cols = {c["name"] for c in inspector.get_columns("batches")}
    if "is_current" not in batch_cols:
        op.add_column(
            "batches",
            sa.Column("is_current", sa.Boolean(), nullable=False, server_default=sa.false()),
        )
        op.execute(
            """
            UPDATE batches
            SET is_current = TRUE
            WHERE id = (
                SELECT id FROM batches WHERE is_active = TRUE ORDER BY id DESC LIMIT 1
            )
            """
        )

    # 2. batch_mentors many-to-many join table + backfill from active intern mentor links
    if "batch_mentors" not in tables:
        op.create_table(
            "batch_mentors",
            sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("mentor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column(
                "assigned_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )
        op.execute(
            """
            INSERT INTO batch_mentors (batch_id, mentor_id)
            SELECT DISTINCT i.batch_id, i.mentor_id
            FROM interns i
            JOIN users u ON u.id = i.mentor_id
            WHERE i.batch_id IS NOT NULL AND i.mentor_id IS NOT NULL AND u.role = 'mentor'
            ON CONFLICT DO NOTHING
            """
        )
        op.execute(
            """
            INSERT INTO batch_mentors (batch_id, mentor_id)
            SELECT DISTINCT i.batch_id, i.second_mentor_id
            FROM interns i
            JOIN users u ON u.id = i.second_mentor_id
            WHERE i.batch_id IS NOT NULL AND i.second_mentor_id IS NOT NULL AND u.role = 'mentor'
            ON CONFLICT DO NOTHING
            """
        )

    # 3. Users: deactivated_at & deactivation_note
    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "deactivated_at" not in user_cols:
        op.add_column(
            "users",
            sa.Column("deactivated_at", sa.DateTime(timezone=True), nullable=True),
        )
    if "deactivation_note" not in user_cols:
        op.add_column(
            "users",
            sa.Column("deactivation_note", sa.Text(), nullable=True),
        )

    # 4. Interns: exit_date, exit_note, and standard 5-status normalization
    intern_cols = {c["name"] for c in inspector.get_columns("interns")}
    if "exit_date" not in intern_cols:
        op.add_column("interns", sa.Column("exit_date", sa.Date(), nullable=True))
    if "exit_note" not in intern_cols:
        op.add_column(
            "interns",
            sa.Column("exit_note", sa.Text(), nullable=False, server_default=""),
        )

    op.execute("UPDATE interns SET status = 'selected' WHERE status IN ('upcoming', 'new')")
    op.execute("UPDATE interns SET status = 'resigned' WHERE status IN ('withdrawn', 'left on their own')")
    op.execute("UPDATE interns SET status = 'active' WHERE status IN ('on_hold', 'on progress')")
    op.execute(
        """
        UPDATE interns
        SET exit_date = COALESCE(end_date, CURRENT_DATE)
        WHERE status IN ('completed', 'resigned', 'terminated') AND exit_date IS NULL
        """
    )

    op.execute(
        "UPDATE internship_status_history SET from_status = 'selected' WHERE from_status = 'upcoming'"
    )
    op.execute(
        "UPDATE internship_status_history SET to_status = 'selected' WHERE to_status = 'upcoming'"
    )
    op.execute(
        "UPDATE internship_status_history SET from_status = 'resigned' WHERE from_status = 'withdrawn'"
    )
    op.execute(
        "UPDATE internship_status_history SET to_status = 'resigned' WHERE to_status = 'withdrawn'"
    )
    op.execute(
        "UPDATE internship_status_history SET from_status = 'active' WHERE from_status = 'on_hold'"
    )
    op.execute(
        "UPDATE internship_status_history SET to_status = 'active' WHERE to_status = 'on_hold'"
    )

    # 5. Scrub default original Excel name in learning_workbooks
    op.execute(
        """
        UPDATE learning_workbooks
        SET filename = 'InternTrack_Workbook.xlsx'
        WHERE lower(filename) LIKE '%training material%'
           OR lower(filename) LIKE '%training_material%'
        """
    )

    # 6. Persistent app_settings key-value store (scoring weights, etc.)
    if "app_settings" not in tables:
        op.create_table(
            "app_settings",
            sa.Column("key", sa.String(length=64), primary_key=True),
            sa.Column("value_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )

    # 7. Shuffle random seed persisted on rotation_batches
    rot_cols = {c["name"] for c in inspector.get_columns("rotation_batches")}
    if "shuffle_seed" not in rot_cols:
        op.add_column("rotation_batches", sa.Column("shuffle_seed", sa.BigInteger(), nullable=True))


def downgrade() -> None:
    op.execute("UPDATE interns SET status = 'upcoming' WHERE status = 'selected'")
    op.execute("UPDATE interns SET status = 'withdrawn' WHERE status = 'resigned'")
    op.drop_column("rotation_batches", "shuffle_seed")
    op.drop_table("app_settings")
    op.drop_column("interns", "exit_note")
    op.drop_column("interns", "exit_date")
    op.drop_column("users", "deactivation_note")
    op.drop_column("users", "deactivated_at")
    op.drop_table("batch_mentors")
    op.drop_column("batches", "is_current")
