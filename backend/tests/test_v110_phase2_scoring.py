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
