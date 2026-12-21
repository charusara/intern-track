from datetime import date

from app.adapters.sheets import LeaveSheetRow
from tests.conftest import auth_headers, login_head


def test_leave_sync_upsert_and_scoring_authorization(client, fakes):
    head_jwt = login_head(client)

    # Create 2 mentors and 2 interns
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

    i1 = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={"name": "Kiran", "email": "kiran@example.com", "start_date": "2026-12-01"},
    ).json()
    i2 = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={"name": "Neha", "email": "neha@example.com", "start_date": "2026-12-01"},
    ).json()

    # Assign Kiran -> Mentor 1, Neha -> Mentor 2
    client.post(
        "/rotation/approve",
        headers=auth_headers(head_jwt),
        json={
            "phase": 1,
            "period_start": "2026-12-01",
            "period_end": "2027-02-28",
            "assignments": [
                {"intern_id": i1["id"], "mentor_id": m1["id"], "source": "edited"},
                {"intern_id": i2["id"], "mentor_id": m2["id"], "source": "edited"},
            ],
        },
    )

    # Sync leave from fake Google Sheet (first insert, then edited update)
    fakes["sheets"].rows = [
        LeaveSheetRow(
            intern_name="Kiran",
            requested_date=date(2026, 12, 4),
            leave_date=date(2026, 12, 5),
            leave_type="Full Day",
            leave_category="Sick",
            approver_name="Head",
            reason="Cold",
            comments="",
        )
    ]
    sync1 = client.post("/jobs/leave-sync", headers={"X-Job-Token": "test-job-token"})
    assert sync1.status_code == 200
    assert sync1.json()["created"] == 1

    # Edit same leave date to Half Day and re-sync -> updates without duplicate
    fakes["sheets"].rows[0].leave_type = "Half Day"
    sync2 = client.post("/jobs/leave-sync", headers={"X-Job-Token": "test-job-token"})
    assert sync2.status_code == 200
    assert sync2.json()["updated"] == 1
    assert sync2.json()["created"] == 0

    summary = client.get("/leave/summary", headers=auth_headers(head_jwt)).json()
    assert summary["total_days"] == 0.5

    # Mentor 1 logs in
    m1_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]

    # Mentor 1 (primary slot) can score Excel & SQL for Kiran (assigned), not Python (403) or Neha (403)
    subtopics = client.get("/scoring/subtopics", headers=auth_headers(m1_jwt)).json()
    excel_sub = next(s for s in subtopics if s["subject"] == "Excel")
    ok_sub = client.post(
        "/scoring/subtopic-scores",
        headers=auth_headers(m1_jwt),
        json={"intern_id": i1["id"], "scores": [{"subtopic_id": excel_sub["id"], "score": 4}]},
    )
    assert ok_sub.status_code == 201

    ok_subj = client.post(
        "/scoring/subject-scores",
        headers=auth_headers(m1_jwt),
        json={
            "intern_id": i1["id"],
            "scores": [
                {"subject": "Excel", "score": 4},
                {"subject": "SQL", "score": 3},
            ],
        },
    )
    assert ok_subj.status_code == 201

    forbidden_slot = client.post(
        "/scoring/subject-scores",
        headers=auth_headers(m1_jwt),
        json={"intern_id": i1["id"], "scores": [{"subject": "Python", "score": 5}]},
    )
    assert forbidden_slot.status_code == 403

    forbidden_other = client.post(
        "/scoring/subject-scores",
        headers=auth_headers(m1_jwt),
        json={"intern_id": i2["id"], "scores": [{"subject": "Excel", "score": 5}]},
    )
    assert forbidden_other.status_code == 403

    # Mentor cannot view cohort ranking (403) and sees only assigned interns on /scoring/interns
    m1_ranking = client.get("/scoring/ranking", headers=auth_headers(m1_jwt))
    assert m1_ranking.status_code == 403
    m1_list = client.get("/scoring/interns", headers=auth_headers(m1_jwt)).json()
    assert [x["intern_name"] for x in m1_list["items"]] == ["Kiran"]

    # Head sees global ranking
    ranking = client.get("/scoring/ranking", headers=auth_headers(head_jwt))
    assert ranking.status_code == 200
    assert len(ranking.json()) == 2
    assert ranking.json()[0]["intern_name"] == "Kiran"
    assert ranking.json()[0]["overall_average"] == 3.5
