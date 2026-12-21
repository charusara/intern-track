"""Phase 2 v1.1.0 tests: slot-based scoring permission matrix, 0-5 range, single current row."""

from app.domain.scoring import MENTOR_SLOT_SUBJECTS, SUBJECTS, validate_score_value
from app.models.lifecycle import AuditLog
from app.models.scoring import SubjectScore


def auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def login_head(client) -> str:
    return client.post("/auth/google", json={"token": "head-token"}).json()["access_token"]


def test_domain_scoring_constants_and_zero_to_five_range():
    assert SUBJECTS == ("Excel", "SQL", "Python", "Data Fundamentals")
    assert MENTOR_SLOT_SUBJECTS["primary"] == ("Excel", "SQL")
    assert MENTOR_SLOT_SUBJECTS["secondary"] == ("Python", "Data Fundamentals")
    assert validate_score_value(0) == 0
    assert validate_score_value(5) == 5
    for bad in (-1, 6, True):
        try:
            validate_score_value(bad)
            raise AssertionError(f"Expected ValueError for {bad!r}")
        except ValueError:
            pass


def test_scoring_permission_matrix_and_single_current_row(client, db_session):
    head_jwt = login_head(client)
    batch = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={"name": "2026 Batch", "programme_year": 2026, "start_date": "2026-10-05", "is_current": True},
    ).json()

    manager = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "manager@example.com", "name": "Mgr", "role": "manager"},
    ).json()
    assert manager["role"] == "manager"
    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "m1@example.com", "name": "First Mentor", "role": "mentor"},
    ).json()
    m2 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "m2@example.com", "name": "Second Mentor", "role": "mentor"},
    ).json()
    m3 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "m3@example.com", "name": "Unrelated Mentor", "role": "mentor"},
    ).json()
    assert m3["role"] == "mentor"

    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Devika",
            "email": "devika@example.com",
            "batch_id": batch["id"],
            "mentor_id": m1["id"],
            "second_mentor_id": m2["id"],
            "status": "active",
            "start_date": "2026-10-05",
        },
    ).json()

    m1_jwt = client.post("/auth/dev-login", json={"email": "m1@example.com"}).json()["access_token"]
    m2_jwt = client.post("/auth/dev-login", json={"email": "m2@example.com"}).json()["access_token"]
    m3_jwt = client.post("/auth/dev-login", json={"email": "m3@example.com"}).json()["access_token"]
    mgr_jwt = client.post("/auth/dev-login", json={"email": "manager@example.com"}).json()["access_token"]

    # First mentor: Excel & SQL allowed (including 0); Python & Data Fundamentals forbidden (403)
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m1_jwt),
            json={
                "intern_id": intern["id"],
                "scores": [{"subject": "Excel", "score": 0}, {"subject": "SQL", "score": 4}],
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m1_jwt),
            json={"intern_id": intern["id"], "scores": [{"subject": "Python", "score": 3}]},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m1_jwt),
            json={"intern_id": intern["id"], "scores": [{"subject": "Data Fundamentals", "score": 3}]},
        ).status_code
        == 403
    )

    # Second mentor: Python & Data Fundamentals allowed; Excel & SQL forbidden (403)
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m2_jwt),
            json={
                "intern_id": intern["id"],
                "scores": [{"subject": "Python", "score": 5}, {"subject": "Data Fundamentals", "score": 4}],
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m2_jwt),
            json={"intern_id": intern["id"], "scores": [{"subject": "Excel", "score": 5}]},
        ).status_code
        == 403
    )

    # Unrelated mentor: cannot view or score (403)
    assert client.get(f"/scoring/interns/{intern['id']}", headers=auth_headers(m3_jwt)).status_code == 403
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m3_jwt),
            json={"intern_id": intern["id"], "scores": [{"subject": "SQL", "score": 2}]},
        ).status_code
        == 403
    )

    # Manager and Head can edit ANY subject and upsert updates existing row in place
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(mgr_jwt),
            json={"intern_id": intern["id"], "scores": [{"subject": "Excel", "score": 3}]},
        ).status_code
        == 201
    )
    rows = db_session.query(SubjectScore).filter(SubjectScore.intern_id == intern["id"]).all()
    assert len(rows) == 4

    summary = client.get(f"/scoring/interns/{intern['id']}", headers=auth_headers(head_jwt)).json()
    assert summary["overall_average"] == 4.0
    assert "history" not in summary

    # Audit log captured saves
    audits = db_session.query(AuditLog).filter(AuditLog.entity_type == "subject_score").all()
    assert len(audits) >= 3

    # Deactivating mentor with assigned intern requires replacement; afterwards mentor loses access immediately (403)
    assert (
        client.patch(
            f"/people/users/{m1['id']}",
            headers=auth_headers(head_jwt),
            json={"is_active": False, "note": "Completed rotation"},
        ).status_code
        == 409
    )
    assert (
        client.patch(
            f"/people/users/{m1['id']}",
            headers=auth_headers(head_jwt),
            json={
                "is_active": False,
                "note": "Completed rotation",
                "replacements": [
                    {"intern_id": intern["id"], "slot": "primary", "replacement_mentor_id": m3["id"]}
                ],
            },
        ).status_code
        == 200
    )
    assert client.get(f"/scoring/interns/{intern['id']}", headers=auth_headers(m1_jwt)).status_code == 403


def test_0011_migration_deduplicates_keeping_latest_score(tmp_path):
    """Verify migration 0011 keeps only the latest row per (intern, subject/subtopic) and drops phase."""
    import importlib.util
    from pathlib import Path
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    import sqlalchemy as sa

    mig_path = (
        Path(__file__).resolve().parents[1]
        / "alembic"
        / "versions"
        / "0011_phase2_scoring_slots_no_phase.py"
    )
    spec = importlib.util.spec_from_file_location("mig_0011", mig_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    db_url = f"sqlite:///{tmp_path / 'dup_test.db'}"
    engine = sa.create_engine(db_url)
    with engine.begin() as conn:
        conn.execute(sa.text("CREATE TABLE users (id INTEGER PRIMARY KEY)"))
        conn.execute(sa.text("INSERT INTO users (id) VALUES (1)"))
        conn.execute(
            sa.text(
                """
                CREATE TABLE subtopic_scores (
                    id INTEGER PRIMARY KEY,
                    intern_id INTEGER NOT NULL,
                    mentor_id INTEGER NOT NULL,
                    subtopic_id INTEGER NOT NULL,
                    score INTEGER NOT NULL,
                    max_score INTEGER NOT NULL,
                    phase INTEGER NOT NULL,
                    assessment_date DATE,
                    comment TEXT NOT NULL,
                    scored_at DATETIME NOT NULL
                )
                """
            )
        )
        conn.execute(
            sa.text(
                """
                CREATE TABLE subject_scores (
                    id INTEGER PRIMARY KEY,
                    intern_id INTEGER NOT NULL,
                    mentor_id INTEGER NOT NULL,
                    subject VARCHAR(64) NOT NULL,
                    score INTEGER NOT NULL,
                    max_score INTEGER NOT NULL,
                    phase INTEGER NOT NULL,
                    assessment_date DATE,
                    comment TEXT NOT NULL,
                    scored_at DATETIME NOT NULL
                )
                """
            )
        )
        conn.execute(
            sa.text(
                """
                INSERT INTO subtopic_scores (id, intern_id, mentor_id, subtopic_id, score, max_score, phase, comment, scored_at) VALUES
                (1, 10, 1, 5, 2, 5, 1, 'old', '2026-09-01 10:00:00'),
                (2, 10, 1, 5, 5, 5, 2, 'new', '2026-10-01 10:00:00')
                """
            )
        )
        conn.execute(
            sa.text(
                """
                INSERT INTO subject_scores (id, intern_id, mentor_id, subject, score, max_score, phase, comment, scored_at) VALUES
                (1, 10, 1, 'SQL', 1, 5, 1, 'old', '2026-09-01 10:00:00'),
                (2, 10, 1, 'SQL', 4, 5, 2, 'new', '2026-10-01 10:00:00')
                """
            )
        )

        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            mod.op = Operations(ctx)
            mod.upgrade()

        subj_rows = conn.execute(sa.text("SELECT id, score, comment FROM subject_scores")).fetchall()
        subt_rows = conn.execute(sa.text("SELECT id, score, comment FROM subtopic_scores")).fetchall()
        assert subj_rows == [(2, 4, "new")]
        assert subt_rows == [(2, 5, "new")]
        cols = [r[1] for r in conn.execute(sa.text("PRAGMA table_info(subject_scores)")).fetchall()]
        assert "phase" not in cols
        assert "saved_by" in cols
        assert "updated_at" in cols
