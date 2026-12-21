from tests.conftest import auth_headers, login_head


def test_rotation_preview_edit_approve_and_phase_two(client):
    head_jwt = login_head(client)

    # Create 2 mentors and 4 interns
    mentors = []
    for idx in (1, 2):
        r = client.post(
            "/people/users",
            headers=auth_headers(head_jwt),
            json={"email": f"m{idx}@example.com", "name": f"Mentor {idx}", "role": "mentor"},
        )
        mentors.append(r.json())

    interns = []
    for idx in range(1, 5):
        r = client.post(
            "/people/interns",
            headers=auth_headers(head_jwt),
            json={
                "name": f"Intern {idx}",
                "email": f"i{idx}@example.com",
                "start_date": "2026-12-01",
            },
        )
        interns.append(r.json())

    # Phase 1 preview
    p1 = client.post(
        "/rotation/preview",
        headers=auth_headers(head_jwt),
        json={"phase": 1, "period_start": "2026-12-01", "period_end": "2027-02-28"},
    )
    assert p1.status_code == 200
    p1_assignments = p1.json()["assignments"]
    assert len(p1_assignments) == 4

    # Approve Phase 1
    a1 = client.post(
        "/rotation/approve",
        headers=auth_headers(head_jwt),
        json={
            "phase": 1,
            "period_start": "2026-12-01",
            "period_end": "2027-02-28",
            "assignments": [
                {"intern_id": x["intern_id"], "mentor_id": x["mentor_id"], "source": "shuffled"}
                for x in p1_assignments
            ],
        },
    )
    assert a1.status_code == 201
    assert a1.json()["warnings"] == []

    # Phase 2 preview excludes Phase 1 mentors
    p2 = client.post(
        "/rotation/preview",
        headers=auth_headers(head_jwt),
        json={"phase": 2, "period_start": "2027-03-01", "period_end": "2027-05-31"},
    )
    assert p2.status_code == 200
    p1_map = {x["intern_id"]: x["mentor_id"] for x in p1_assignments}
    p2_assignments = p2.json()["assignments"]
    for item in p2_assignments:
        assert item["mentor_id"] != p1_map[item["intern_id"]]

    # Hand-editing one intern back to their Phase 1 mentor is rejected (same person cannot hold both slots)
    edited_payload = [
        {"intern_id": x["intern_id"], "mentor_id": x["mentor_id"], "source": "shuffled"}
        for x in p2_assignments
    ]
    edited_payload[0]["mentor_id"] = p1_map[edited_payload[0]["intern_id"]]
    edited_payload[0]["source"] = "edited"
    a2_conflict = client.post(
        "/rotation/approve",
        headers=auth_headers(head_jwt),
        json={
            "phase": 2,
            "period_start": "2027-03-01",
            "period_end": "2027-05-31",
            "assignments": edited_payload,
        },
    )
    assert a2_conflict.status_code == 400

    # Approving the valid non-repeating Phase 2 shuffle succeeds
    a2 = client.post(
        "/rotation/approve",
        headers=auth_headers(head_jwt),
        json={
            "phase": 2,
            "period_start": "2027-03-01",
            "period_end": "2027-05-31",
            "assignments": [
                {"intern_id": x["intern_id"], "mentor_id": x["mentor_id"], "source": "shuffled"}
                for x in p2_assignments
            ],
        },
    )
    assert a2.status_code == 201
