import base64
from io import BytesIO

from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook

from app.domain.email_merge import (
    detect_email_columns,
    extract_contacts_from_sheet,
    render_template_with_context,
)
from tests.conftest import auth_headers, login_head


def _login_mentor1(client: TestClient, head_headers: dict[str, str]) -> str:
    client.post(
        "/people/users",
        headers=head_headers,
        json={"name": "Mentor One", "email": "mentor1@example.com", "role": "mentor"},
    )
    resp = client.post("/auth/google", json={"token": "mentor1-token"})
    assert resp.status_code == 200
    return resp.json()["access_token"]


def _make_workbook_b64() -> str:
    wb = Workbook()
    ws = wb.active
    ws.title = "Cohort Contacts"
    ws.append(["Name", "Email", "Track", "Topic Link"])
    ws.append(["Aarav Sharma", "aarav.sheet@example.com", "Data Engineering", "https://example.org/de"])
    ws.append(["Meera Iyer", "meera.sheet@example.com", "Data Science", "https://example.org/ds"])
    buf = BytesIO()
    wb.save(buf)
    wb.close()
    return base64.b64encode(buf.getvalue()).decode("ascii")


def test_email_merge_domain_rules_and_placeholder_rendering() -> None:
    cols = ["Full Name", "Contact Mail", "Track", "Link"]
    rows = [
        {"Full Name": "Neha", "Contact Mail": "neha@example.com", "Track": "SQL", "Link": "https://x.test/sql"},
        {"Full Name": "Bad", "Contact Mail": "not-an-email", "Track": "Excel", "Link": ""},
    ]
    assert detect_email_columns(cols, rows) == ["Contact Mail"]
    contacts = extract_contacts_from_sheet(cols, rows)
    assert len(contacts) == 1
    assert contacts[0]["email"] == "neha@example.com"
    assert contacts[0]["name"] == "Neha"

    rendered = render_template_with_context(
        "Hello [Intern Name] ({{track}}): see {{Link}} — [{{Unknown}}]",
        recipient_name="Neha",
        recipient_email="neha@example.com",
        row_data=rows[0],
    )
    assert rendered == "Hello Neha (SQL): see https://x.test/sql — [{{Unknown}}]"


def test_unified_workbook_grid_recipients_preview_send_and_rbac(
    client: TestClient, fakes
) -> None:
    head_jwt = login_head(client)
    h = auth_headers(head_jwt)
    mentor_jwt = _login_mentor1(client, h)
    mh = auth_headers(mentor_jwt)

    # Mentor cannot access unified workbook or email routes
    assert client.get("/learning-plan/workbook/grid", headers=mh).status_code == 403
    assert (
        client.post(
            "/learning-plan/emails/unified-preview",
            headers=mh,
            json={"subject": "S", "body": "B"},
        ).status_code
        == 403
    )

    # Upload custom workbook, fetch parsed editable grid, edit cells & add column, save grid
    up = client.post(
        "/learning-plan/workbook",
        headers=h,
        json={
            "filename": "Cohort_Email_List.xlsx",
            "content_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "content_base64": _make_workbook_b64(),
        },
    )
    assert up.status_code == 200

    grid = client.get("/learning-plan/workbook/grid", headers=h)
    assert grid.status_code == 200
    gdata = grid.json()
    assert gdata["filename"] == "Cohort_Email_List.xlsx"
    assert gdata["sheets"][0]["name"] == "Cohort Contacts"
    assert gdata["sheets"][0]["email_columns"] == ["Email"]
    assert len(gdata["sheets"][0]["detected_contacts"]) == 2

    edited_sheet = {
        "name": "Cohort Contacts",
        "columns": ["Name", "Email", "Track", "Topic Link", "BatchNote"],
        "rows": [
            {
                "Name": "Aarav Edited",
                "Email": "aarav.sheet@example.com",
                "Track": "Data Engineering",
                "Topic Link": "https://example.org/de-v2",
                "BatchNote": "Cohort Alpha",
            },
            {
                "Name": "Meera Iyer",
                "Email": "meera.sheet@example.com",
                "Track": "Data Science",
                "Topic Link": "https://example.org/ds",
                "BatchNote": "Cohort Beta",
            },
        ],
    }
    saved_grid = client.put(
        "/learning-plan/workbook/grid",
        headers=h,
        json={"filename": "Cohort_Email_List.xlsx", "sheets": [edited_sheet]},
    )
    assert saved_grid.status_code == 200
    assert "BatchNote" in saved_grid.json()["sheets"][0]["columns"]

    # Downloaded workbook matches edited cells and live hyperlinks
    dl = client.get("/learning-plan/workbook/download", headers=h)
    assert dl.status_code == 200
    wb = load_workbook(BytesIO(dl.content))
    ws = wb["Cohort Contacts"]
    assert ws.cell(row=1, column=5).value == "BatchNote"
    assert ws.cell(row=2, column=1).value == "Aarav Edited"
    assert ws.cell(row=2, column=5).value == "Cohort Alpha"
    assert ws.cell(row=2, column=4).hyperlink.target == "https://example.org/de-v2"
    wb.close()

    # Import sheet contacts into saved recipients (idempotent on duplicates)
    imp1 = client.post(
        "/learning-plan/recipients/import-sheet",
        headers=h,
        json={
            "recipients": [
                {"name": "Aarav Edited", "email": "aarav.sheet@example.com", "recipient_type": "intern"},
                {"name": "Meera Iyer", "email": "meera.sheet@example.com", "recipient_type": "intern"},
                {"name": "Bad", "email": "not-valid", "recipient_type": "custom"},
            ]
        },
    )
    assert imp1.status_code == 200
    assert imp1.json()["created"] == 2
    assert imp1.json()["skipped"] == 1

    imp2 = client.post(
        "/learning-plan/recipients/import-sheet",
        headers=h,
        json={"recipients": [{"name": "Aarav Edited", "email": "aarav.sheet@example.com"}]},
    )
    assert imp2.status_code == 200
    assert imp2.json()["created"] == 0

    # Immediate unified preview uses unsaved live row edits
    unsaved_rows = [
        {
            "Name": "Aarav Instant",
            "Email": "aarav.sheet@example.com",
            "Track": "Lakehouse",
            "Topic Link": "https://example.org/live",
            "BatchNote": "Live Note",
        }
    ]
    prev = client.post(
        "/learning-plan/emails/unified-preview",
        headers=h,
        json={
            "subject": "Welcome {{Name}} ({{Track}})",
            "body": "Hi [Intern Name],\nNote: {{BatchNote}}\nResource: {{Topic Link}}",
            "recipient_emails": ["aarav.sheet@example.com"],
            "preview_recipient_email": "aarav.sheet@example.com",
            "sheet_columns": edited_sheet["columns"],
            "sheet_rows": unsaved_rows,
            "attach_material": True,
            "attachment_source": "workbook",
        },
    )
    assert prev.status_code == 200
    pdata = prev.json()
    assert pdata["resolved_subject"] == "Welcome Aarav Instant (Lakehouse)"
    assert "Note: Live Note" in pdata["resolved_body"]
    assert '<a href="https://example.org/live"' in pdata["resolved_html"]
    assert pdata["attachment_filename"] == "Cohort_Email_List.xlsx"

    # Send unified personalized email to both recipients with edited workbook attached
    send_res = client.post(
        "/learning-plan/emails/unified-send",
        headers=h,
        json={
            "subject": "Track Update: {{Track}}",
            "body": "Hi {{Name}},\nAssigned batch: {{BatchNote}}\nLink: {{Topic Link}}",
            "recipient_emails": ["aarav.sheet@example.com", "meera.sheet@example.com"],
            "send_immediately": True,
            "attach_material": True,
            "attachment_source": "workbook",
            "sheet_columns": edited_sheet["columns"],
            "sheet_rows": edited_sheet["rows"],
        },
    )
    assert send_res.status_code == 201
    sdata = send_res.json()
    assert sdata["status"] == "sent"
    assert len(sdata["delivery_logs"]) == 2
    assert len(fakes["gmail"].sent_messages) == 2

    by_to = {m["to_emails"][0]: m for m in fakes["gmail"].sent_messages}
    assert by_to["aarav.sheet@example.com"]["subject"] == "Track Update: Data Engineering"
    assert "Assigned batch: Cohort Alpha" in by_to["aarav.sheet@example.com"]["body_text"]
    assert by_to["meera.sheet@example.com"]["subject"] == "Track Update: Data Science"
    assert "Assigned batch: Cohort Beta" in by_to["meera.sheet@example.com"]["body_text"]
    assert by_to["aarav.sheet@example.com"]["attachments"][0][0] == "Cohort_Email_List.xlsx"

    # Schedule then cancel endpoint works cleanly
    sched_res = client.post(
        "/learning-plan/emails/unified-send",
        headers=h,
        json={
            "subject": "Upcoming Reminder",
            "body": "Hi {{Name}}, scheduled reminder.",
            "recipient_emails": ["meera.sheet@example.com"],
            "scheduled_for": "2027-03-01T04:00:00+00:00",
            "send_immediately": False,
            "attach_material": False,
        },
    )
    assert sched_res.status_code == 201
    sid = sched_res.json()["id"]
    cancel_res = client.post(f"/learning-plan/emails/schedules/{sid}/cancel", headers=h)
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"
