from datetime import datetime, timedelta, timezone

from tests.conftest import auth_headers, login_head


def test_four_workbook_sheets_and_idempotent_email_dispatch_job(client, fakes):
    head_jwt = login_head(client)

    # 1. Verify all 4 sheets from Training Material(1).xlsx are seeded and exposed via /learning-plan/sheets
    sheets_resp = client.get("/learning-plan/sheets", headers=auth_headers(head_jwt))
    assert sheets_resp.status_code == 200
    sheets = sheets_resp.json()["sheets"]
    assert [s["key"] for s in sheets] == [
        "pre_induction",
        "sql_python",
        "data_fundamentals",
        "online_resource",
    ]
    assert all(len(s["rows"]) > 0 for s in sheets)

    # 2. Create two interns and verify scheduled email dispatch + duplicate prevention
    for idx in (1, 2):
        r = client.post(
            "/people/interns",
            headers=auth_headers(head_jwt),
            json={
                "name": f"Learner {idx}",
                "email": f"learner{idx}@example.com",
                "start_date": "2027-02-01",
                "status": "active",
            },
        )
        assert r.status_code == 201

    # Create a due email schedule (scheduled 10 minutes in the past)
    due_at = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    sched_resp = client.post(
        "/learning-plan/emails/schedules",
        headers=auth_headers(head_jwt),
        json={
            "week_number": 1,
            "subject": "InternTrack Week 1 Study Plan",
            "body": "Hi [Intern Name], please review Week 1 materials.",
            "recipient_emails": ["learner1@example.com", "learner2@example.com"],
            "scheduled_for": due_at,
            "attachments": ["weekly_material_pdf"],
            "send_immediately": False,
        },
    )
    assert sched_resp.status_code == 201
    sched_id = sched_resp.json()["id"]
    assert sched_resp.json()["status"] == "scheduled"

    # Dispatch job requires valid X-Job-Token
    assert client.post("/jobs/dispatch-emails").status_code == 401

    job_1 = client.post(
        "/jobs/dispatch-emails",
        headers={"X-Job-Token": "test-job-token"},
    )
    assert job_1.status_code == 200
    assert job_1.json()["processed"] == 1
    assert job_1.json()["sent"] == 1
    assert len(fakes["gmail"].sent_messages) == 2

    # Second run is idempotent — same schedule is already "sent" and must not re-send
    job_2 = client.post(
        "/jobs/dispatch-emails",
        headers={"X-Job-Token": "test-job-token"},
    )
    assert job_2.status_code == 200
    assert job_2.json()["processed"] == 0
    assert job_2.json()["sent"] == 0
    assert len(fakes["gmail"].sent_messages) == 2

    # Confirm schedule status updated to sent
    list_scheds = client.get("/learning-plan/emails/schedules", headers=auth_headers(head_jwt))
    assert list_scheds.status_code == 200
    matched = next(s for s in list_scheds.json() if s["id"] == sched_id)
    assert matched["status"] == "sent"
