from tests.conftest import auth_headers, login_head


def test_google_login_allowlist_and_role_enforcement(client):
    # Unknown user is rejected with 403
    outsider = client.post("/auth/google", json={"token": "outsider-token"})
    assert outsider.status_code == 403

    # INITIAL_HEAD_EMAIL bootstraps Head user on first login
    head_jwt = login_head(client)
    me = client.get("/auth/me", headers=auth_headers(head_jwt))
    assert me.status_code == 200
    assert me.json()["role"] == "head"

    # Head adds Mentor 1
    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor1@example.com", "name": "Mentor One", "role": "mentor"},
    )
    assert m1.status_code == 201
    mentor1_id = m1.json()["id"]

    # Mentor 1 logs in and gets JWT, but cannot access Head-only endpoints (403)
    m1_login = client.post("/auth/google", json={"token": "mentor1-token"})
    assert m1_login.status_code == 200
    mentor_jwt = m1_login.json()["access_token"]

    forbidden = client.get("/people/users", headers=auth_headers(mentor_jwt))
    assert forbidden.status_code == 403

    # Deactivating without a mandatory note fails (400)
    deact_no_note = client.patch(
        f"/people/users/{mentor1_id}",
        headers=auth_headers(head_jwt),
        json={"is_active": False},
    )
    assert deact_no_note.status_code == 400

    # Head deactivates Mentor 1 with note -> Mentor 1's existing JWT is rejected immediately
    deact = client.patch(
        f"/people/users/{mentor1_id}",
        headers=auth_headers(head_jwt),
        json={"is_active": False, "note": "Completed mentorship cohort"},
    )
    assert deact.status_code == 200
    assert deact.json()["is_active"] is False
    assert deact.json()["deactivation_note"] == "Completed mentorship cohort"

    blocked = client.get("/auth/me", headers=auth_headers(mentor_jwt))
    assert blocked.status_code == 403


def test_people_intern_crud_and_cannot_deactivate_last_head(client):
    head_jwt = login_head(client)
    users = client.get("/people/users", headers=auth_headers(head_jwt)).json()
    head_id = users[0]["id"]

    last_head_resp = client.patch(
        f"/people/users/{head_id}",
        headers=auth_headers(head_jwt),
        json={"is_active": False},
    )
    assert last_head_resp.status_code == 409

    created = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Ananya",
            "email": "ananya@example.com",
            "start_date": "2026-12-01",
        },
    )
    assert created.status_code == 201
    intern_id = created.json()["id"]

    updated = client.patch(
        f"/people/interns/{intern_id}",
        headers=auth_headers(head_jwt),
        json={"is_active": False},
    )
    assert updated.status_code == 200
    assert updated.json()["is_active"] is False
