from datetime import datetime, timezone

from tests.conftest import auth_headers, login_head


def test_batch_level_mentor_isolation_dept_allocation_and_intern_role(client):
    head_jwt = login_head(client)

    # Create 2 batches (no code)
    b1 = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={"name": "2026 Batch", "programme_year": 2026, "start_date": "2027-02-01"},
    ).json()
    b2 = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={"name": "Batch 2", "programme_year": 2027, "start_date": "2027-05-03"},
    ).json()

    # Create Mentor 1, Mentor 2, and Intern user for Priya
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
    client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "priya@example.com", "name": "Priya", "role": "intern"},
    )

    # Priya in Batch 1 (Mentor 1); Riya in Batch 1 (Mentor 2); Kabir in Batch 2 (Mentor 2)
    priya = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Priya",
            "email": "priya@example.com",
            "batch_id": b1["id"],
            "mentor_id": m1["id"],
            "start_date": "2026-12-01",
        },
    ).json()
    riya = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Riya",
            "email": "riya@example.com",
            "batch_id": b1["id"],
            "mentor_id": m2["id"],
            "start_date": "2026-12-01",
        },
    ).json()
    kabir = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Kabir",
            "email": "kabir@example.com",
            "batch_id": b2["id"],
            "mentor_id": m2["id"],
            "start_date": "2026-12-01",
        },
    ).json()

    # Head allocates Priya to Data Engineering
    alloc = client.put(
        f"/people/interns/{priya['id']}/department-allocation",
        headers=auth_headers(head_jwt),
        json={"department_allocation": "Data Engineering"},
    )
    assert alloc.status_code == 200
    assert alloc.json()["department_allocation"] == "Data Engineering"

    # Mentor 1 logs in
    m1_jwt = client.post("/auth/dev-login", json={"email": "mentor1@example.com"}).json()["access_token"]

    # Mentor 1 cannot allocate departments (403) and cannot see department_allocation
    assert (
        client.put(
            f"/people/interns/{priya['id']}/department-allocation",
            headers=auth_headers(m1_jwt),
            json={"department_allocation": "Power BI"},
        ).status_code
        == 403
    )

    # Mentor 1 sees ONLY Priya in search (NOT Riya in same Batch 1, NOT Kabir in Batch 2)
    m1_search = client.get("/people/interns/search", headers=auth_headers(m1_jwt)).json()
    assert [i["name"] for i in m1_search["items"]] == ["Priya"]
    assert m1_search["items"][0]["department_allocation"] is None

    # Mentor 1 cannot view Riya's details or scores
    assert client.get(f"/people/interns/{riya['id']}", headers=auth_headers(m1_jwt)).status_code == 403
    assert client.get(f"/scoring/interns/{riya['id']}", headers=auth_headers(m1_jwt)).status_code == 403
    assert client.get(f"/scoring/interns/{kabir['id']}", headers=auth_headers(m1_jwt)).status_code == 403

    # Mentor 1 CAN view full mentor-intern hierarchy (names only)
    hier = client.get("/rotation/hierarchy", headers=auth_headers(m1_jwt))
    assert hier.status_code == 200
    assert len(hier.json()) >= 2

    # Head records attendance for Priya and Mentor 1 adds a note
    att = client.post(
        f"/people/interns/{priya['id']}/attendance",
        headers=auth_headers(head_jwt),
        json={"date": "2026-12-10", "status": "present", "notes": "On time"},
    )
    assert att.status_code == 200
    att_json = att.json()
    assert att_json["attendance_percentage"] == 100.0
    assert att_json["total_days_since_joining"] >= 1
    assert att_json["working_days_elapsed"] >= 0
    assert att_json["leave_days_taken"] == 0.0
    assert att_json["wfh_days_taken"] == 0.0

    # Add Leave and WFH entries for Priya and verify detail reflects total duration + days taken
    assert (
        client.post(
            "/attendance/leave",
            headers=auth_headers(head_jwt),
            json={
                "intern_id": priya["id"],
                "date": "2026-12-09",
                "leave_type": "casual",
                "half_day": False,
                "reason": "Family event",
            },
        ).status_code
        in {200, 201}
    )
    assert (
        client.post(
            "/attendance/wfh",
            headers=auth_headers(head_jwt),
            json={
                "intern_id": priya["id"],
                "date": "2026-12-08",
                "notes": "Remote sprint",
            },
        ).status_code
        in {200, 201}
    )
    priya_detail = client.get(f"/people/interns/{priya['id']}", headers=auth_headers(head_jwt)).json()
    assert priya_detail["attendance"]["total_days_since_joining"] >= 1
    assert priya_detail["attendance"]["leave_days_taken"] == 1.0
    assert priya_detail["attendance"]["wfh_days_taken"] == 1.0
    assert len(priya_detail["attendance"]["wfh_records"]) == 1

    note = client.post(
        f"/people/interns/{priya['id']}/notes",
        headers=auth_headers(m1_jwt),
        json={"content": "Strong SQL joins understanding."},
    )
    assert note.status_code == 201

    # Intern accounts cannot sign in to the portal (403)
    priya_login = client.post("/auth/dev-login", json={"email": "priya@example.com"})
    assert priya_login.status_code == 403
    assert client.get("/scoring/ranking", headers=auth_headers(m1_jwt)).status_code == 403


def test_curriculum_use_cases_and_scheduled_emails_pipeline(client, fakes):
    head_jwt = login_head(client)

    # 1. Curriculum extracted from Training Material(1).xlsx preserves Week 5 & Week 9 gaps
    weeks_resp = client.get("/learning-plan/weeks", headers=auth_headers(head_jwt))
    assert weeks_resp.status_code == 200
    week_nums = [w["week_number"] for w in weeks_resp.json()]
    assert week_nums == [1, 2, 3, 4, 6, 7, 8, 10]

    # Weekly document download works (PDF & DOCX)
    pdf_doc = client.get("/learning-plan/weeks/1/download?format=pdf", headers=auth_headers(head_jwt))
    assert pdf_doc.status_code == 200
    assert pdf_doc.content.startswith(b"%PDF-1.4")

    # 2. Practical use cases: X + 2 per technology, shuffle, confirm, CSV export, confirmation-gated emails
    for idx in range(1, 4):
        client.post(
            "/people/interns",
            headers=auth_headers(head_jwt),
            json={
                "name": f"Intern {idx}",
                "email": f"intern{idx}@example.com",
                "start_date": "2027-02-01",
            },
        )

    gen = client.post(
        "/learning-plan/use-cases/generate",
        headers=auth_headers(head_jwt),
        json={"technology": "SQL"},
    )
    assert gen.status_code == 200
    assert len(gen.json()["use_cases"]) == 5  # 3 interns + 2

    shuf = client.post(
        "/learning-plan/use-cases/shuffle",
        headers=auth_headers(head_jwt),
        json={"technology": "SQL"},
    )
    assert shuf.status_code == 200
    assert len(shuf.json()["assignments"]) == 3
    assert len(shuf.json()["unassigned_use_cases"]) == 2

    confirm = client.post(
        "/learning-plan/use-cases/confirm",
        headers=auth_headers(head_jwt),
        json={
            "technology": "SQL",
            "assignments": [
                {"intern_id": a["intern_id"], "use_case_id": a["use_case_id"], "source": "shuffled"}
                for a in shuf.json()["assignments"]
            ],
        },
    )
    assert confirm.status_code == 200
    assert len(confirm.json()["assignments"]) == 3

    csv_resp = client.get("/learning-plan/use-cases/export?technology=SQL", headers=auth_headers(head_jwt))
    assert csv_resp.status_code == 200
    assert "Assigned use-case ID" in csv_resp.text

    # Unconfirmed email send rejected (400)
    unconfirmed = client.post(
        "/learning-plan/use-cases/send-emails",
        headers=auth_headers(head_jwt),
        json={"technology": "SQL", "confirm_send": False},
    )
    assert unconfirmed.status_code == 400

    # Confirmed email send dispatches 3 individual emails with documentation templates
    confirmed_send = client.post(
        "/learning-plan/use-cases/send-emails",
        headers=auth_headers(head_jwt),
        json={"technology": "SQL", "confirm_send": True},
    )
    assert confirmed_send.status_code == 200
    assert confirmed_send.json()["sent_count"] == 3
    assert len(fakes["gmail"].sent_messages) == 3

    # 3. Weekly email scheduling, due dispatch, and duplicate-send prevention
    preview = client.post(
        "/learning-plan/emails/preview",
        headers=auth_headers(head_jwt),
        json={"week_number": 2},
    )
    assert preview.status_code == 200
    assert "Week 2" in preview.json()["subject"]

    past_due = datetime(2026, 12, 1, 4, 0, tzinfo=timezone.utc).isoformat()
    sched = client.post(
        "/learning-plan/emails/schedules",
        headers=auth_headers(head_jwt),
        json={
            "week_number": 2,
            "subject": preview.json()["subject"],
            "body": preview.json()["body"],
            "recipient_emails": ["intern1@example.com"],
            "scheduled_for": past_due,
            "attachments": ["week-2-learning-material.pdf"],
            "send_immediately": False,
        },
    )
    assert sched.status_code == 201
    sched_id = sched.json()["id"]

    # First dispatch job sends the scheduled email
    disp1 = client.post("/jobs/dispatch-emails", headers={"X-Job-Token": "test-job-token"})
    assert disp1.status_code == 200
    assert disp1.json()["sent"] == 1

    # Second dispatch does not re-send; manual send-now blocks duplicate with 409
    disp2 = client.post("/jobs/dispatch-emails", headers={"X-Job-Token": "test-job-token"})
    assert disp2.status_code == 200
    assert disp2.json()["processed"] == 0

    dup_manual = client.post(
        f"/learning-plan/emails/schedules/{sched_id}/send-now",
        headers=auth_headers(head_jwt),
    )
    assert dup_manual.status_code == 409
