from datetime import date, datetime, timezone
import base64
import email
from email.message import Message
from io import BytesIO
from pathlib import Path

from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
import pytest

from app.adapters.exceptions import ExternalServiceError
from app.adapters.gmail import GMAIL_MAX_ATTACHMENT_BYTES, GmailAdapter
from app.config import settings
from app.domain.dates import format_ist_date, format_ist_datetime
from app.models.curriculum import LearningWeek
from app.services.curriculum_extractor import import_training_workbook
from app.services.learning_plan_service import (
    _default_week_email_content,
    _render_clean_email_html,
    build_cumulative_attachment_file,
    dispatch_due_email_schedules,
    get_week_detail,
)
from tests.conftest import auth_headers, login_head


def _build_temp_curriculum_xlsx(path: Path) -> Path:
    wb = Workbook()
    ws_pre = wb.active
    ws_pre.title = "Pre-Induction"
    ws_pre.append(["Technology", "Topic", "Sub-Topics", "Comments", "Reference Link 1"])
    ws_pre.append(["Excel", "Pivot Tables", "Grouping & Slicers", "Practice 1", "Click here"])
    ws_pre["E2"].hyperlink = "https://example.org/pivot-tables"

    ws_sql = wb.create_sheet("SQL & Python")
    ws_sql.append(["Timeline", "Technology", "Topic", "Sub-Topics", "Comments", "Reference Link 1"])
    ws_sql.append(["Week 2", "SQL", "Window Functions", "OVER, PARTITION BY", "", "https://example.org/window-fn"])
    ws_sql.append(["Week 4", "Python", "Dict Comprehensions", "Nested maps", "", ""])

    ws_res = wb.create_sheet("Online Resource")
    ws_res.append(["Technology", "Topic", "Sub-Topics", "Reference Link 1"])
    ws_res.append(["Python", "Dict Comprehensions", "", "https://example.org/python-dicts"])

    wb.save(path)
    wb.close()
    return path


def test_import_training_workbook_hyperlinks_idempotent_and_missing(db_session, tmp_path: Path) -> None:
    missing = import_training_workbook(db_session, workbook_path=tmp_path / "does_not_exist.xlsx")
    assert missing["status"] == "missing"

    wb_path = _build_temp_curriculum_xlsx(tmp_path / "Sample_Curriculum.xlsx")
    first = import_training_workbook(db_session, workbook_path=wb_path)
    assert first["status"] == "imported"
    assert first["topics_imported"] == 3
    assert first["links_imported"] >= 3

    # Preserves week gaps (Week 3 absent between Week 2 and Week 4)
    wk_nums = {
        w.week_number
        for w in db_session.query(LearningWeek).all()
        if w.week_number in (1, 2, 3, 4)
    }
    assert 3 not in wk_nums
    assert {1, 2, 4}.issubset(wk_nums)

    # Re-importing the same file is idempotent (creates no duplicate weeks or topics)
    second = import_training_workbook(db_session, workbook_path=wb_path)
    assert second["weeks_created"] == 0
    wk1 = db_session.query(LearningWeek).filter(LearningWeek.week_number == 1).first()
    assert wk1 is not None
    assert len(wk1.topics) == 1
    assert any(r.url == "https://example.org/pivot-tables" for r in wk1.topics[0].resources)


def test_cumulative_xlsx_formatting_hyperlinks_and_empty_week_skip(
    client: TestClient, db_session
) -> None:
    head_jwt = login_head(client)
    h = auth_headers(head_jwt)

    # Create active intern vs upcoming intern (only active defaults into recipient list)
    active_res = client.post(
        "/people/interns",
        headers=h,
        json={
            "name": "Active Learner",
            "email": "active.learner@example.com",
            "start_date": "2026-10-01",
            "status": "active",
        },
    )
    upcoming_res = client.post(
        "/people/interns",
        headers=h,
        json={
            "name": "Upcoming Learner",
            "email": "upcoming.learner@example.com",
            "start_date": "2026-11-01",
            "status": "upcoming",
        },
    )
    assert active_res.status_code == 201 and upcoming_res.status_code == 201

    rec = client.get("/learning-plan/recipients", headers=h).json()
    eligible_emails = [r["email"] for r in rec["eligible_interns"]]
    assert "active.learner@example.com" in eligible_emails
    assert "upcoming.learner@example.com" not in eligible_emails

    # Week 1 attachment uses the exact same filename and includes ONLY Pre-Induction (Week 1)
    f1, b1, m1 = build_cumulative_attachment_file(db_session, week_number=1)
    assert f1 == "Learning_Material.xlsx"
    assert m1 == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    wb1 = load_workbook(BytesIO(b1))
    assert wb1.sheetnames == ["Pre-Induction"]
    ws1 = wb1["Pre-Induction"]
    text1 = "\n".join(str(cell.value) for row in ws1.iter_rows() for cell in row if cell.value)
    assert "Week 1:" in text1
    assert "Week 2:" not in text1
    wb1.close()

    # Cumulative workbook through Week 2 splits Week 1 (Pre-Induction) and SQL (Week 2) into separate tabs
    filename, xlsx_bytes, mime = build_cumulative_attachment_file(db_session, week_number=2)
    assert filename == "Learning_Material.xlsx"
    assert mime == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

    wb = load_workbook(BytesIO(xlsx_bytes))
    assert wb.sheetnames == ["Pre-Induction", "SQL"]
    ws_pre = wb["Pre-Induction"]
    ws_sql = wb["SQL"]
    assert ws_pre.freeze_panes == "A2"
    assert ws_sql.freeze_panes == "A2"
    pre_text = "\n".join(str(cell.value) for row in ws_pre.iter_rows() for cell in row if cell.value)
    sql_text = "\n".join(str(cell.value) for row in ws_sql.iter_rows() for cell in row if cell.value)
    assert "Week 1:" in pre_text
    assert "Week 2:" not in pre_text
    assert "Week 2:" in sql_text
    assert "Week 1:" not in sql_text
    assert "Week 3:" not in sql_text
    assert any(
        cell.hyperlink is not None and cell.hyperlink.target
        for sheet_ws in (ws_pre, ws_sql)
        for row in sheet_ws.iter_rows()
        for cell in row
    )
    wb.close()

    # Week 6 adds Python sheet alongside Pre-Induction & SQL; Week 10 adds Data Fundamentals
    _f6, b6, _m6 = build_cumulative_attachment_file(db_session, week_number=6)
    wb6 = load_workbook(BytesIO(b6))
    assert wb6.sheetnames == ["Pre-Induction", "SQL", "Python"]
    py_text = "\n".join(str(cell.value) for row in wb6["Python"].iter_rows() for cell in row if cell.value)
    assert "Week 6:" in py_text
    assert "Week 7:" not in py_text
    wb6.close()

    prev2 = client.get("/learning-plan/weeks/2/attachment/preview", headers=h).json()
    assert [s["sheet_name"] for s in prev2["sheets"]] == ["Pre-Induction", "SQL"]

    # Empty Week 5: insert week shell without topics -> preview reports skip, dispatch marks skipped
    wk5 = LearningWeek(
        week_number=5,
        title="Buffer / Catch-up Week",
        programme_year=2026,
        technologies="",
        is_published=True,
    )
    db_session.add(wk5)
    db_session.commit()

    prev5 = client.get("/learning-plan/weeks/5/attachment/preview", headers=h).json()
    assert prev5["has_content"] is False
    assert prev5["skip_reason"] == "Skipped: no content"

    sched5 = client.post(
        "/learning-plan/emails/schedules",
        headers=h,
        json={
            "week_number": 5,
            "subject": "Week 5 Plan",
            "body": "Hi [Intern Name], Week 5 overview.",
            "recipient_emails": ["active.learner@example.com"],
            "scheduled_for": "2026-10-05T03:30:00+00:00",
            "attachments": [],
            "send_immediately": True,
        },
    )
    assert sched5.status_code == 201
    assert sched5.json()["status"] == "skipped"
    assert sched5.json()["last_error"] == "Skipped: no content"


def test_gmail_mime_multipart_html_links_25mb_guard_and_unconfigured_failure(
    client: TestClient, db_session, fakes, monkeypatch: pytest.MonkeyPatch
) -> None:
    head_jwt = login_head(client)
    h = auth_headers(head_jwt)

    # 1. Raw MIME multipart parsing + clickable HTML link + openpyxl parse of attachment
    detail = get_week_detail(db_session, week_number=1)
    subject, body_text = _default_week_email_content(detail)
    body_html = _render_clean_email_html(body_text)
    assert '<a href="https://' in body_html

    att_name, att_bytes, att_mime = build_cumulative_attachment_file(db_session, week_number=1)
    captured_raw: list[bytes] = []

    monkeypatch.setattr(settings, "gmail_sender", "head@example.com")
    monkeypatch.setattr(GmailAdapter, "_get_access_token", lambda self: "fake-access-token")

    class _FakeResp:
        status_code = 200
        text = "ok"

        def json(self):
            return {"id": "gmail-real-msg-1"}

    def _fake_post(url, headers=None, json=None, timeout=None):
        raw_b64 = (json or {}).get("raw", "")
        captured_raw.append(base64.urlsafe_b64decode(raw_b64.encode("ascii")))
        return _FakeResp()

    monkeypatch.setattr("app.adapters.gmail.httpx.post", _fake_post)

    adapter = GmailAdapter()
    adapter.send_email(
        to_emails=["intern1@example.com"],
        subject=subject,
        body_text=body_text,
        body_html=body_html,
        use_bcc=False,
        attachments=[(att_name, att_bytes, att_mime)],
    )
    assert len(captured_raw) == 1
    parsed: Message = email.message_from_bytes(captured_raw[0])
    assert parsed.get_content_type() == "multipart/mixed"
    parts = list(parsed.walk())
    assert any(p.get_content_type() == "text/html" and '<a href="' in str(p.get_payload(decode=True)) for p in parts)
    xlsx_parts = [p for p in parts if p.get_filename() == "Learning_Material.xlsx"]
    assert len(xlsx_parts) == 1
    assert xlsx_parts[0].get_content_type() == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    parsed_wb = load_workbook(BytesIO(xlsx_parts[0].get_payload(decode=True)))
    assert "Pre-Induction" in parsed_wb.sheetnames
    parsed_wb.close()

    # 2. Enforce Gmail 25 MB limit cleanly
    with pytest.raises(ExternalServiceError, match="25 MB"):
        adapter.send_email(
            to_emails=["intern1@example.com"],
            subject="Oversized",
            body_text="Too big",
            attachments=[("huge.xlsx", b"x" * (GMAIL_MAX_ATTACHMENT_BYTES + 1), att_mime)],
        )

    # 3. Unconfigured Gmail records failed delivery cleanly and never marks sent
    monkeypatch.undo()
    monkeypatch.setattr(settings, "google_client_id", "")
    monkeypatch.setattr(settings, "gmail_refresh_token", "")
    monkeypatch.setattr(settings, "gmail_sender", "")

    from app.api import deps as api_deps

    real_adapter = GmailAdapter()
    prev_override = client.app.dependency_overrides.get(api_deps.get_gmail_adapter)
    client.app.dependency_overrides[api_deps.get_gmail_adapter] = lambda: real_adapter
    try:
        fail_res = client.post(
            "/learning-plan/emails/schedules",
            headers=h,
            json={
                "week_number": 1,
                "subject": "Week 1 Real Unconfigured Test",
                "body": "Hi [Intern Name], Week 1 body.",
                "recipient_emails": ["intern1@example.com"],
                "scheduled_for": "2026-10-05T03:30:00+00:00",
                "attachments": ["Learning_Material.xlsx"],
                "send_immediately": True,
            },
        )
        assert fail_res.status_code == 201
        data = fail_res.json()
        assert data["status"] == "failed"
        assert "requires" in data["last_error"]
        assert data["has_attachment_blob"] is True
        dl = client.get(f"/learning-plan/emails/schedules/{data['id']}/attachment", headers=h)
        assert dl.status_code == 200
        assert dl.content.startswith(b"PK\x03\x04")
    finally:
        if prev_override is not None:
            client.app.dependency_overrides[api_deps.get_gmail_adapter] = prev_override

    # 4. Duplicate send prevented (409) & controlled clock skips future schedules
    client.post(
        "/learning-plan/emails/schedules",
        headers=h,
        json={
            "week_number": 2,
            "subject": "Future Week 2 Plan",
            "body": "Hi [Intern Name], Week 2 future.",
            "recipient_emails": ["intern1@example.com"],
            "scheduled_for": "2099-01-01T03:30:00+00:00",
            "attachments": ["Learning_Material.xlsx"],
            "send_immediately": False,
        },
    )
    due_res = dispatch_due_email_schedules(db_session, gmail_adapter=fakes["gmail"])
    assert due_res["processed"] == 1  # only the earlier failed schedule (#retry < 3), NOT 2099 one

    sent_sched = client.post(
        "/learning-plan/emails/schedules",
        headers=h,
        json={
            "week_number": 2,
            "subject": "Week 2 Immediate Send",
            "body": "Hi [Intern Name], Week 2 body.",
            "recipient_emails": ["intern1@example.com"],
            "scheduled_for": "2026-10-05T03:30:00+00:00",
            "attachments": ["Learning_Material.xlsx"],
            "send_immediately": True,
        },
    )
    assert sent_sched.status_code == 201
    sid = sent_sched.json()["id"]
    assert sent_sched.json()["status"] == "sent"
    dup = client.post(f"/learning-plan/emails/schedules/{sid}/send-now", headers=h)
    assert dup.status_code == 409


def test_ist_slash_date_formatting() -> None:
    assert format_ist_date(date(2026, 10, 29)) == "29/10/26"
    assert format_ist_date(None) == "—"
    assert format_ist_datetime(datetime(2026, 10, 29, 4, 0, tzinfo=timezone.utc)) == "29/10/26, 9:30 am"
    assert format_ist_datetime(None) == "—"
