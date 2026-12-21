from tests.conftest import auth_headers, login_head


def test_phase7_weekly_plan_workbook_storage_and_simple_email(client, fakes):
    head_jwt = login_head(client)

    # 1. Clean sheet names without counts or typos
    sheets = client.get("/learning-plan/sheets", headers=auth_headers(head_jwt)).json()["sheets"]
    assert [s["display_name"] for s in sheets] == [
        "Pre-Induction",
        "SQL & Python",
        "Data Fundamentals",
        "Online Resources",
    ]

    # 2. Batch start_date persisted & first working day skipping holiday/weekend at 09:30 IST
    batch = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={"name": "Jan Batch", "programme_year": 2027, "start_date": "2027-01-25"},
    ).json()
    # Jan 25 2027 -> Week 1 starts Jan 25; Week 2 (Feb 1) is Mon
    # Test Republic Day skip: if batch_start_date is Jan 26 2027 (holiday), Week 1 shifts to Jan 27!
    recalc = client.post(
        "/learning-plan/calendar/recalculate",
        headers=auth_headers(head_jwt),
        json={"batch_id": batch["id"], "batch_start_date": "2027-01-26"},
    )
    assert recalc.status_code == 200
    wk1 = next(w for w in recalc.json() if w["week_number"] == 1)
    assert wk1["week_start_date"] == "2027-01-27"

    # Batch persisted the updated start_date
    batches = client.get("/people/batches", headers=auth_headers(head_jwt)).json()
    updated_batch = next(b for b in batches if b["id"] == batch["id"])
    assert updated_batch["start_date"] == "2027-01-27" or updated_batch["start_date"] == "2027-01-26"

    # 3. Intern in batch becomes default recipient
    client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Batch Learner",
            "email": "blearner@example.com",
            "batch_id": batch["id"],
            "start_date": "2027-01-27",
            "status": "active",
        },
    )

    # 4. Week 1 email preview includes clickable resource links & attaches Learning_Material.xlsx
    prev1 = client.post(
        "/learning-plan/emails/preview",
        headers=auth_headers(head_jwt),
        json={"week_number": 1, "batch_id": batch["id"]},
    ).json()
    assert prev1["subject"].startswith("Week 1:")
    assert "This week's topics:" in prev1["body"]
    assert "Learning_Material.xlsx" in prev1["body"]
    assert prev1["recipient_emails"] == ["blearner@example.com"]
    assert prev1["attachments"] == ["Learning_Material.xlsx"]

    # Week 2 email attaches cumulative Learning_Material.xlsx when Week 2 has content
    prev2 = client.post(
        "/learning-plan/emails/preview",
        headers=auth_headers(head_jwt),
        json={"week_number": 2, "batch_id": batch["id"]},
    ).json()
    assert prev2["subject"].startswith("Week 2:")
    assert prev2["attachments"] == ["Learning_Material.xlsx"]
    assert "Learning_Material.xlsx" in prev2["body"]

    # 5. Stored workbook upload/download continues working; send-test attaches cumulative Learning_Material.xlsx
    import base64

    wb_upload = client.post(
        "/learning-plan/workbook",
        headers=auth_headers(head_jwt),
        json={
            "filename": "Custom Training Workbook.xlsx",
            "content_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "content_base64": base64.b64encode(b"PK\x03\x04custom-xlsx-payload").decode("ascii"),
        },
    )
    assert wb_upload.status_code == 200
    assert wb_upload.json()["filename"] == "Custom Training Workbook.xlsx"
    dl_wb = client.get("/learning-plan/workbook/download", headers=auth_headers(head_jwt))
    assert dl_wb.status_code == 200
    assert dl_wb.content == b"PK\x03\x04custom-xlsx-payload"

    test_send = client.post(
        "/learning-plan/emails/send-test",
        headers=auth_headers(head_jwt),
        json={"week_number": 1, "batch_id": batch["id"]},
    )
    assert test_send.status_code == 200
    assert len(fakes["gmail"].sent_messages) == 1
    sent_msg = fakes["gmail"].sent_messages[0]
    assert sent_msg["subject"].startswith("[TEST] Week 1:")
    assert sent_msg["attachments"][0][0] == "Learning_Material.xlsx"
    assert sent_msg["attachments"][0][1].startswith(b"PK\x03\x04")


def test_phase7_use_case_library_toggle_add_and_shuffle_regression(client):
    head_jwt = login_head(client)
    batch = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={"name": "UC Batch", "programme_year": 2026, "start_date": "2027-02-01"},
    ).json()

    # Create 2 active interns in UC Batch
    for idx in (1, 2):
        client.post(
            "/people/interns",
            headers=auth_headers(head_jwt),
            json={
                "name": f"UC Intern {idx}",
                "email": f"uc{idx}@example.com",
                "batch_id": batch["id"],
                "start_date": "2027-02-01",
                "status": "active",
            },
        )

    # Add 2 custom Python use cases + 1 excluded one (so 2 active, 1 inactive; recommended is 2+2=4)
    u1 = client.post(
        "/learning-plan/use-cases",
        headers=auth_headers(head_jwt),
        json={
            "batch_id": batch["id"],
            "technology": "Python",
            "title": "Pipeline A",
            "requirements": "Use pandas",
            "is_active": True,
        },
    )
    assert u1.status_code == 201
    assert u1.json()["code"] == "UC-PY-001"

    u2 = client.post(
        "/learning-plan/use-cases",
        headers=auth_headers(head_jwt),
        json={
            "batch_id": batch["id"],
            "technology": "Python",
            "title": "Pipeline B",
            "requirements": "Use numpy",
            "is_active": True,
        },
    )
    assert u2.json()["code"] == "UC-PY-002"

    u3 = client.post(
        "/learning-plan/use-cases",
        headers=auth_headers(head_jwt),
        json={
            "batch_id": batch["id"],
            "technology": "Python",
            "title": "Excluded Case C",
            "requirements": "Skip me",
            "is_active": False,
        },
    )
    assert u3.json()["code"] == "UC-PY-003"

    # Shuffle uses ONLY included cases (2 included, 4 recommended -> warning, NOT blocker!)
    shuf = client.post(
        "/learning-plan/use-cases/shuffle",
        headers=auth_headers(head_jwt),
        json={"batch_id": batch["id"], "technology": "Python"},
    )
    assert shuf.status_code == 200
    payload = shuf.json()
    assert payload["included_count"] == 2
    assert payload["needed_count"] == 4
    assert payload["warning"] is not None
    assigned_uc_ids = {a["use_case_id"] for a in payload["assignments"]}
    assert assigned_uc_ids == {u1.json()["id"], u2.json()["id"]}
    assert u3.json()["id"] not in assigned_uc_ids

    # Toggle u2 inactive -> only 1 included for 2 interns -> helpful 400 error
    client.patch(
        f"/learning-plan/use-cases/{u2.json()['id']}",
        headers=auth_headers(head_jwt),
        json={"is_active": False},
    )
    shuf_short = client.post(
        "/learning-plan/use-cases/shuffle",
        headers=auth_headers(head_jwt),
        json={"batch_id": batch["id"], "technology": "Python"},
    )
    assert shuf_short.status_code == 400
    assert "Include or add" in shuf_short.json()["detail"]

    # Re-include u2 and confirm assignments -> send-emails succeeds without template bloat
    client.patch(
        f"/learning-plan/use-cases/{u2.json()['id']}",
        headers=auth_headers(head_jwt),
        json={"is_active": True},
    )
    shuf2 = client.post(
        "/learning-plan/use-cases/shuffle",
        headers=auth_headers(head_jwt),
        json={"batch_id": batch["id"], "technology": "Python"},
    ).json()
    confirm = client.post(
        "/learning-plan/use-cases/confirm",
        headers=auth_headers(head_jwt),
        json={
            "batch_id": batch["id"],
            "technology": "Python",
            "assignments": [
                {"intern_id": a["intern_id"], "use_case_id": a["use_case_id"], "source": "shuffled"}
                for a in shuf2["assignments"]
            ],
        },
    )
    assert confirm.status_code == 200
    assert len(confirm.json()["assignments"]) == 2
