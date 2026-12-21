"""Phase 1 v1.1.0 tests: staff-only login accounts, mentor slot changes & visibility."""

from app.models.lifecycle import AuditLog
from app.models.user import User


def auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def login_head(client) -> str:
    resp = client.post("/auth/google", json={"token": "head-token"})
    assert resp.status_code == 200
    return resp.json()["access_token"]


def test_phase1_staff_only_login_and_mentor_slot_change_visibility(client, db_session):
    head_jwt = login_head(client)
    batch = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={"name": "2026 Batch", "programme_year": 2026, "start_date": "2026-10-05", "is_current": True},
    ).json()

    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor1@example.com", "name": "Mentor One", "role": "mentor", "batch_ids": [batch["id"]]},
    ).json()
    m2 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor2@example.com", "name": "Mentor Two", "role": "mentor", "batch_ids": [batch["id"]]},
    ).json()

    # Legacy intern user already in DB cannot log in
    legacy_intern = User(email="legacy.intern@example.com", name="Legacy Intern", role="intern", is_active=True)
    db_session.add(legacy_intern)
    db_session.commit()
    assert client.post("/auth/dev-login", json={"email": "legacy.intern@example.com"}).status_code == 403

    # Create intern record with mentor1 in primary slot
    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Priya Nair",
            "email": "priya.nair@example.com",
            "batch_id": batch["id"],
            "mentor_id": m1["id"],
            "status": "active",
            "start_date": "2026-10-05",
        },
    ).json()

    # Duplicate intern email gives clear 409 error
    dup = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Priya Dup",
            "email": "PRIYA.NAIR@EXAMPLE.COM",
            "batch_id": batch["id"],
            "status": "selected",
            "start_date": "2026-10-05",
        },
    )
    assert dup.status_code == 409

    # Same user cannot be assigned to both first and second mentor slots
    bad_second = client.patch(
        f"/people/interns/{intern['id']}/mentors",
        headers=auth_headers(head_jwt),
        json={"slot": "secondary", "mentor_id": m1["id"]},
    )
    assert bad_second.status_code == 400

    # Assign mentor2 to secondary slot -> both mentors see intern
    ok_second = client.patch(
        f"/people/interns/{intern['id']}/mentors",
        headers=auth_headers(head_jwt),
        json={"slot": "secondary", "mentor_id": m2["id"]},
    )
    assert ok_second.status_code == 200
    assert ok_second.json()["second_mentor_id"] == m2["id"]

    m1_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]
    m2_jwt = client.post("/auth/google", json={"token": "mentor2-token"}).json()["access_token"]
    assert client.get(f"/people/interns/{intern['id']}", headers=auth_headers(m1_jwt)).status_code == 200
    assert client.get(f"/people/interns/{intern['id']}", headers=auth_headers(m2_jwt)).status_code == 200

    # Unassign mentor2, deactivate mentor2, then verify deactivated mentor cannot be assigned to a slot
    client.patch(
        f"/people/interns/{intern['id']}/mentors",
        headers=auth_headers(head_jwt),
        json={"slot": "secondary", "mentor_id": None},
    )
    client.patch(
        f"/people/users/{m2['id']}",
        headers=auth_headers(head_jwt),
        json={"is_active": False, "note": "Left programme"},
    )
    deact_resp = client.patch(
        f"/people/interns/{intern['id']}/mentors",
        headers=auth_headers(head_jwt),
        json={"slot": "primary", "mentor_id": m2["id"]},
    )
    assert deact_resp.status_code == 404

    # Replace primary mentor with None -> mentor1 immediately loses visibility
    replace = client.patch(
        f"/people/interns/{intern['id']}/mentors",
        headers=auth_headers(head_jwt),
        json={"slot": "primary", "mentor_id": None, "note": "Reassigning"},
    )
    assert replace.status_code == 200
    assert client.get(f"/people/interns/{intern['id']}", headers=auth_headers(m1_jwt)).status_code == 403

    # Audit log captured mentor changes
    mentor_audits = (
        db_session.query(AuditLog)
        .filter(AuditLog.entity_type == "intern", AuditLog.action == "mentor_changed")
        .all()
    )
    assert len(mentor_audits) >= 2


def test_phase1_mentor_deactivation_requires_replacement_and_exited_exclusion(client):
    head_jwt = login_head(client)
    batch = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={"name": "2026 Batch", "programme_year": 2026, "start_date": "2026-10-05", "is_current": True},
    ).json()
    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "leaving@example.com", "name": "Leaving Mentor", "role": "mentor"},
    ).json()
    m2 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "taking@example.com", "name": "Taking Mentor", "role": "mentor"},
    ).json()
    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Ravi",
            "email": "ravi@example.com",
            "batch_id": batch["id"],
            "mentor_id": m1["id"],
            "status": "active",
            "start_date": "2026-10-05",
        },
    ).json()

    # Deactivating mentor with assigned intern without replacement returns 409
    blocked = client.patch(
        f"/people/users/{m1['id']}",
        headers=auth_headers(head_jwt),
        json={"is_active": False, "note": "Resigned"},
    )
    assert blocked.status_code == 409

    # Providing replacement succeeds atomically in one transaction
    ok = client.patch(
        f"/people/users/{m1['id']}",
        headers=auth_headers(head_jwt),
        json={
            "is_active": False,
            "note": "Resigned",
            "replacements": [
                {"intern_id": intern["id"], "slot": "primary", "replacement_mentor_id": m2["id"]}
            ],
        },
    )
    assert ok.status_code == 200
    assert ok.json()["is_active"] is False

    # Move intern to resigned with short reason -> rejected (400), valid reason -> accepted
    assert (
        client.post(
            f"/people/interns/{intern['id']}/status",
            headers=auth_headers(head_jwt),
            json={"status": "withdrawn", "exit_date": "2026-11-01", "exit_note": "x"},
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/people/interns/{intern['id']}/status",
            headers=auth_headers(head_jwt),
            json={"status": "withdrawn", "exit_date": "2026-11-01", "exit_note": "Joined university"},
        ).status_code
        == 200
    )

    # Exited intern appears on /people/interns/exited and is excluded from /scoring/interns
    exited = client.get("/people/interns/exited", headers=auth_headers(head_jwt)).json()
    assert [x["id"] for x in exited] == [intern["id"]]
    scoring_list = client.get(f"/scoring/interns?batch_id={batch['id']}", headers=auth_headers(head_jwt)).json()
    assert all(x["intern_id"] != intern["id"] for x in scoring_list["items"])
