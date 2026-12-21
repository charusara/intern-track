from app.config import settings
from app.services.seed_service import bootstrap_users_from_config
from tests.conftest import auth_headers, login_head


def test_manager_permissions_equal_head_and_legacy_roles_rejected(client, fakes):
    head_jwt = login_head(client)

    # Legacy roles are rejected
    for bad_role in ("hr_coordinator", "department_manager", "viewer"):
        resp = client.post(
            "/people/users",
            headers=auth_headers(head_jwt),
            json={"email": f"{bad_role}@example.com", "name": "Bad", "role": bad_role},
        )
        assert resp.status_code == 422

    # Manager created by Head has full Head privileges
    mgr = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mgr@example.com", "name": "Manager User", "role": "manager"},
    )
    assert mgr.status_code == 201

    from app.adapters.google_auth import GoogleUserInfo

    fakes["google"].tokens["mgr-token"] = GoogleUserInfo(
        email="mgr@example.com", name="Manager User", email_verified=True
    )
    mgr_jwt = client.post("/auth/google", json={"token": "mgr-token"}).json()["access_token"]

    # Manager can list users, create batches without code, and access learning plan
    assert client.get("/people/users", headers=auth_headers(mgr_jwt)).status_code == 200
    batch_resp = client.post(
        "/people/batches",
        headers=auth_headers(mgr_jwt),
        json={"name": "2026 Batch", "programme_year": 2026, "start_date": "2027-02-01"},
    )
    assert batch_resp.status_code == 201
    assert "code" not in batch_resp.json()
    assert client.get("/learning-plan/weeks", headers=auth_headers(mgr_jwt)).status_code == 200


def test_mentor_score_isolation_across_phases(client, fakes):
    head_jwt = login_head(client)

    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor1@example.com", "name": "Mentor One", "role": "mentor"},
    ).json()
    m2 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor2@example.com", "name": "Mentor Two", "role": "mentor"},
    ).json()

    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Riya",
            "email": "riya@example.com",
            "start_date": "2026-12-01",
            "mentor_id": m1["id"],
        },
    ).json()

    # Mentor 1 (primary slot) scores Excel subtopic & overall
    m1_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]
    subtopics = client.get("/scoring/subtopics", headers=auth_headers(m1_jwt)).json()
    excel_sub = next(s for s in subtopics if s["subject"] == "Excel")
    assert (
        client.post(
            "/scoring/subtopic-scores",
            headers=auth_headers(m1_jwt),
            json={
                "intern_id": intern["id"],
                "scores": [{"subtopic_id": excel_sub["id"], "score": 5}],
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m1_jwt),
            json={
                "intern_id": intern["id"],
                "scores": [{"subject": "Excel", "score": 4}],
            },
        ).status_code
        == 201
    )

    # Replace mentor with Mentor 2 -> Mentor 2 inherits primary slot and sees current Excel score (5.0 from subtopic)
    client.patch(
        f"/people/interns/{intern['id']}/mentors",
        headers=auth_headers(head_jwt),
        json={"slot": "primary", "mentor_id": m2["id"]},
    )
    m2_jwt = client.post("/auth/google", json={"token": "mentor2-token"}).json()["access_token"]

    m2_summary = client.get(f"/scoring/interns/{intern['id']}", headers=auth_headers(m2_jwt)).json()
    assert m2_summary["overall_average"] == 5.0
    assert "history" not in m2_summary
    assert m2_summary["editable_subjects"] == ["Excel", "SQL"]

    m2_dash = client.get("/dashboard/summary", headers=auth_headers(m2_jwt)).json()
    assert m2_dash["top_performers"] == []
    assert client.get("/scoring/ranking", headers=auth_headers(m2_jwt)).status_code == 403

    # Mentor 1 no longer owns slot and cannot access intern or Learning
    assert client.get(f"/scoring/interns/{intern['id']}", headers=auth_headers(m1_jwt)).status_code == 403
    assert client.get("/learning-plan/weeks", headers=auth_headers(m2_jwt)).status_code == 403


def test_bootstrap_users_from_env_ignores_intern_role_and_seeds_staff_only(db_session, monkeypatch):
    monkeypatch.setattr(
        settings,
        "bootstrap_users",
        "h@example.com:head:Head User;mg@example.com:manager:Mgr User;mt@example.com:mentor:Mtr User;in@example.com:intern:Int User",
    )
    count = bootstrap_users_from_config(db_session)
    assert count == 3

    from sqlalchemy import select
    from app.models.user import User

    assert db_session.scalar(select(User).where(User.email == "in@example.com")) is None
    assert db_session.scalar(select(User).where(User.email == "h@example.com")) is not None
    assert db_session.scalar(select(User).where(User.email == "mg@example.com")) is not None
    assert db_session.scalar(select(User).where(User.email == "mt@example.com")) is not None
