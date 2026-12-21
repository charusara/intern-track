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

    # Phase 1: Mentor 1 logs in and scores Riya
    m1_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]
    subtopics = client.get("/scoring/subtopics", headers=auth_headers(m1_jwt)).json()
    assert (
        client.post(
            "/scoring/subtopic-scores",
            headers=auth_headers(m1_jwt),
            json={
                "intern_id": intern["id"],
                "phase": 1,
                "scores": [{"subtopic_id": subtopics[0]["id"], "score": 5}],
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
                "phase": 1,
                "scores": [{"subject": "Excel", "score": 4}],
            },
        ).status_code
        == 201
    )

    # Phase 2 rotation: Riya rotates to Mentor 2
    client.post(
        "/rotation/assign",
        headers=auth_headers(head_jwt),
        json={"intern_id": intern["id"], "mentor_id": m2["id"], "phase": 2},
    )
    m2_jwt = client.post("/auth/google", json={"token": "mentor2-token"}).json()["access_token"]

    # Mentor 2 MUST NOT see Mentor 1's Phase 1 scores anywhere
    m2_summary = client.get(f"/scoring/interns/{intern['id']}", headers=auth_headers(m2_jwt)).json()
    assert m2_summary["overall_average"] is None
    assert m2_summary["history"] == []

    m2_detail = client.get(f"/people/interns/{intern['id']}", headers=auth_headers(m2_jwt)).json()
    assert m2_detail["overall_score_average"] is None

    m2_dash = client.get("/dashboard/summary", headers=auth_headers(m2_jwt)).json()
    assert m2_dash["top_performers"] == []
    assert client.get("/scoring/ranking", headers=auth_headers(m2_jwt)).status_code == 403

    # Head sees all scores and can filter by phase (subtopic average 5.0 drives Excel subject score)
    head_p1 = client.get(
        f"/scoring/interns/{intern['id']}?phase=1", headers=auth_headers(head_jwt)
    ).json()
    assert head_p1["overall_average"] == 5.0

    head_p2 = client.get(
        f"/scoring/interns/{intern['id']}?phase=2", headers=auth_headers(head_jwt)
    ).json()
    assert head_p2["overall_average"] is None

    # Mentor 2 cannot access Learning endpoints (403)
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
