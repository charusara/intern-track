from tests.conftest import auth_headers, login_head


def test_batches_lifecycle_search_department_allocation_and_rbac(client):
    head_jwt = login_head(client)

    # 1. Intern Head creates a Batch & Mentors
    batch_resp = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={
            "name": "2026 Batch",
            "programme_year": 2026,
            "start_date": "2027-02-01",
            "end_date": "2027-07-31",
        },
    )
    assert batch_resp.status_code == 201
    batch_id = batch_resp.json()["id"]

    r_mentor = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor1@example.com", "name": "Mentor One", "role": "mentor"},
    )
    assert r_mentor.status_code == 201

    # Legacy intern login role is rejected on user creation (staff only)
    r_intern_user = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "outsider@example.com", "name": "Outsider", "role": "intern"},
    )
    assert r_intern_user.status_code == 422

    mentor_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]
    assert client.post("/auth/google", json={"token": "outsider-token"}).status_code == 403

    # Non-head users cannot create batches or users
    assert (
        client.post(
            "/people/batches",
            headers=auth_headers(mentor_jwt),
            json={"name": "Nope", "programme_year": 2027, "start_date": "2027-03-01"},
        ).status_code
        == 403
    )

    # Get mentor1 user_id
    users_resp = client.get("/people/users", headers=auth_headers(head_jwt))
    assert users_resp.status_code == 200
    mentor_id = next(u["id"] for u in users_resp.json() if u["email"] == "mentor1@example.com")

    # 2. Create two interns (one assigned to mentor1, one unassigned)
    intern_a = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Aarav Verma",
            "email": "aarav@example.com",
            "intern_code": "INT-2027-010",
            "internship_title": "Data & Analytics Intern",
            "status": "active",
            "batch_id": batch_id,
            "mentor_id": mentor_id,
            "start_date": "2027-02-01",
        },
    )
    assert intern_a.status_code == 201
    intern_a_id = intern_a.json()["id"]

    intern_b = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Meera Nair",
            "email": "meera@example.com",
            "intern_code": "INT-2027-011",
            "internship_title": "Data & Analytics Intern",
            "status": "upcoming",
            "batch_id": batch_id,
            "start_date": "2027-02-01",
        },
    )
    assert intern_b.status_code == 201
    intern_b_id = intern_b.json()["id"]

    # 3. Search & Pagination
    search_resp = client.get(
        "/people/interns/search?search=INT-2027-010&page=1&page_size=10",
        headers=auth_headers(head_jwt),
    )
    assert search_resp.status_code == 200
    payload = search_resp.json()
    assert payload["total"] == 1
    assert payload["items"][0]["intern_code"] == "INT-2027-010"

    # Mentor sees only assigned intern in search
    mentor_search = client.get("/people/interns/search", headers=auth_headers(mentor_jwt))
    assert mentor_search.status_code == 200
    assert mentor_search.json()["total"] == 1
    assert mentor_search.json()["items"][0]["id"] == intern_a_id

    # 4. Head-only department allocation & status lifecycle transition
    assert (
        client.put(
            f"/people/interns/{intern_a_id}/department-allocation",
            headers=auth_headers(mentor_jwt),
            json={"department_allocation": "Data Engineering"},
        ).status_code
        == 403
    )

    alloc = client.put(
        f"/people/interns/{intern_a_id}/department-allocation",
        headers=auth_headers(head_jwt),
        json={"department_allocation": "Data Engineering"},
    )
    assert alloc.status_code == 200
    assert alloc.json()["department_allocation"] == "Data Engineering"

    status_up = client.post(
        f"/people/interns/{intern_b_id}/status",
        headers=auth_headers(head_jwt),
        json={"status": "active", "reason": "Confirmed batch induction"},
    )
    assert status_up.status_code == 200
    assert status_up.json()["status"] == "active"

    # Mentor cannot mutate status
    assert (
        client.post(
            f"/people/interns/{intern_b_id}/status",
            headers=auth_headers(mentor_jwt),
            json={"status": "completed", "reason": "Self mark"},
        ).status_code
        == 403
    )

    # 5. Dashboard overview metrics reconcile with DB
    dash = client.get("/dashboard/summary", headers=auth_headers(head_jwt))
    assert dash.status_code == 200
    metrics = dash.json()
    assert metrics["total_interns"] == 2
    assert metrics["active_interns"] == 2
    assert metrics["selected_interns"] == 0
    assert metrics["completed_interns"] == 0
    assert metrics["total_mentors"] == 1

    # 6. CSV export works for Head and is forbidden for Mentor
    csv_resp = client.get("/people/interns/export", headers=auth_headers(head_jwt))
    assert csv_resp.status_code == 200
    assert "INT-2027-010" in csv_resp.text
    assert client.get("/people/interns/export", headers=auth_headers(mentor_jwt)).status_code == 403
