"""Phase 2 v1.1.0: Remove score phases & version history, enforce unique current score & 0-5 CHECK.

Revision ID: 0011_phase2_scoring_slots_no_phase
Revises: 0010_phase1_staff_only_roles
Create Date: 2026-12-21
"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "0011_phase2_scoring_slots_no_phase"
down_revision = "0010_phase1_staff_only_roles"
branch_labels = None
depends_on = None


def _dedupe_latest(bind, table_name: str, key_col: str) -> None:
    """Keep only the most recent row per (intern_id, key_col), deleting older duplicates."""
    bind.execute(
        sa.text(
            f"""
            DELETE FROM {table_name}
            WHERE id NOT IN (
                SELECT keep_id FROM (
                    SELECT DISTINCT ON (intern_id, {key_col}) id AS keep_id
                    FROM {table_name}
                    ORDER BY intern_id, {key_col}, scored_at DESC, id DESC
                ) AS latest_rows
            )
            """
        )
        if bind.dialect.name == "postgresql"
        else sa.text(
            f"""
            DELETE FROM {table_name}
            WHERE id NOT IN (
                SELECT id FROM (
                    SELECT id,
                           ROW_NUMBER() OVER (
                               PARTITION BY intern_id, {key_col}
                               ORDER BY scored_at DESC, id DESC
                           ) AS rn
                    FROM {table_name}
                ) AS ranked
                WHERE rn = 1
            )
            """
        )
    )


def upgrade() -> None:
    bind = op.get_bind()

    # 1. Deduplicate keeping latest row per (intern, subtopic) and (intern, subject).
    #    Destructive step: removes only older duplicate history rows.
    _dedupe_latest(bind, "subtopic_scores", "subtopic_id")
    _dedupe_latest(bind, "subject_scores", "subject")

    # 2. Alter subtopic_scores
    with op.batch_alter_table("subtopic_scores") as batch_op:
        batch_op.add_column(sa.Column("saved_by", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.create_foreign_key(
            "fk_subtopic_scores_saved_by_users",
            "users",
            ["saved_by"],
            ["id"],
            ondelete="SET NULL",
        )
    bind.execute(sa.text("UPDATE subtopic_scores SET saved_by = mentor_id, updated_at = scored_at"))
    with op.batch_alter_table("subtopic_scores") as batch_op:
        batch_op.alter_column("updated_at", nullable=False)
        batch_op.drop_column("phase")
        batch_op.create_unique_constraint(
            "uq_subtopic_score_intern_subtopic", ["intern_id", "subtopic_id"]
        )
        batch_op.create_check_constraint(
            "ck_subtopic_score_range", "score >= 0 AND score <= 5"
        )

    # 3. Alter subject_scores
    with op.batch_alter_table("subject_scores") as batch_op:
        batch_op.add_column(sa.Column("saved_by", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.create_foreign_key(
            "fk_subject_scores_saved_by_users",
            "users",
            ["saved_by"],
            ["id"],
            ondelete="SET NULL",
        )
    bind.execute(sa.text("UPDATE subject_scores SET saved_by = mentor_id, updated_at = scored_at"))
    with op.batch_alter_table("subject_scores") as batch_op:
        batch_op.alter_column("updated_at", nullable=False)
        batch_op.drop_column("phase")
        batch_op.create_unique_constraint(
            "uq_subject_score_intern_subject", ["intern_id", "subject"]
        )
        batch_op.create_check_constraint(
            "ck_subject_score_range", "score >= 0 AND score <= 5"
        )


def downgrade() -> None:
    with op.batch_alter_table("subject_scores") as batch_op:
        batch_op.drop_constraint("ck_subject_score_range", type_="check")
        batch_op.drop_constraint("uq_subject_score_intern_subject", type_="unique")
        batch_op.add_column(
            sa.Column("phase", sa.Integer(), nullable=False, server_default="1")
        )
        batch_op.drop_constraint("fk_subject_scores_saved_by_users", type_="foreignkey")
        batch_op.drop_column("updated_at")
        batch_op.drop_column("saved_by")

    with op.batch_alter_table("subtopic_scores") as batch_op:
        batch_op.drop_constraint("ck_subtopic_score_range", type_="check")
        batch_op.drop_constraint("uq_subtopic_score_intern_subtopic", type_="unique")
        batch_op.add_column(
            sa.Column("phase", sa.Integer(), nullable=False, server_default="1")
        )
        batch_op.drop_constraint("fk_subtopic_scores_saved_by_users", type_="foreignkey")
        batch_op.drop_column("updated_at")
        batch_op.drop_column("saved_by")
