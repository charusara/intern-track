from fastapi.testclient import TestClient

from app.models.curriculum import LearningTopic, LearningWeek
from app.services.curriculum_extractor import SHEET_SQL_PYTHON
from tests.conftest import auth_headers, login_head


def test_dynamic_weekly_email_updates_per_week_with_descriptions_and_continuity(
    client: TestClient, db_session
) -> None:
    head_jwt = login_head(client)
    h = auth_headers(head_jwt)

    # Preview Week 1 vs Week 2 from seeded curriculum
    p1 = client.post(
        "/learning-plan/emails/preview",
        headers=h,
        json={"week_number": 1},
    )
    assert p1.status_code == 200
    body1 = p1.json()["body"]
    subj1 = p1.json()["subject"]
    assert subj1.startswith("Week 1:")
    assert "Sub-topics:" in body1
    assert "This week's topics:" in body1

    p2 = client.post(
        "/learning-plan/emails/preview",
        headers=h,
        json={"week_number": 2},
    )
    assert p2.status_code == 200
    body2 = p2.json()["body"]
    subj2 = p2.json()["subject"]
    assert subj2.startswith("Week 2:")
    assert body2 != body1
    assert "Builds on prior weeks covered: Week 1" in body2
    assert "Sub-topics:" in body2

    # Add a Week 3 topic with custom description & notes -> preview reflects Week 3 dynamically
    wk3 = db_session.query(LearningWeek).filter(LearningWeek.week_number == 3).first()
    if wk3 is None:
        wk3 = LearningWeek(
            week_number=3,
            title="Advanced Aggregations & Windowing",
            programme_year=2026,
            technologies="SQL",
            learning_objectives="Master analytic window clauses on cohort datasets.",
            study_instructions="Solve all 5 window function drills.",
            is_published=True,
        )
        db_session.add(wk3)
        db_session.flush()
    else:
        wk3.learning_objectives = "Master analytic window clauses on cohort datasets."
        wk3.study_instructions = "Solve all 5 window function drills."
    db_session.add(
        LearningTopic(
            week_id=wk3.id,
            source_sheet=SHEET_SQL_PYTHON,
            technology="SQL",
            topic_name="Partitioning & Ranking",
            subtopics_text="ROW_NUMBER, DENSE_RANK, LAG/LEAD",
            comments="Focus on partition tie-breakers.",
            display_order=1,
        )
    )
    db_session.commit()

    p3 = client.post(
        "/learning-plan/emails/preview",
        headers=h,
        json={"week_number": 3},
    )
    assert p3.status_code == 200
    body3 = p3.json()["body"]
    assert "Master analytic window clauses on cohort datasets." in body3
    assert "Partitioning & Ranking" in body3
    assert "ROW_NUMBER, DENSE_RANK, LAG/LEAD" in body3
    assert "Focus on partition tie-breakers." in body3
    assert "Builds on prior weeks covered: Week 1" in body3
    assert "Week 2" in body3


def test_send_test_weekly_email_supports_custom_recipient_and_rejects_invalid_or_synthetic(
    client: TestClient, db_session, fakes
) -> None:
    import pytest

    from app.adapters.gmail import GmailAdapter
    from app.models.user import User
    from app.services import learning_plan_service

    head_jwt = login_head(client)
    h = auth_headers(head_jwt)

    # 1. Custom recipient email, custom preview merge name, and attachment disabled
    ok = client.post(
        "/learning-plan/emails/send-test",
        headers=h,
        json={
            "week_number": 1,
            "recipient_email": "qa.reviewer@realdomain.org",
            "preview_recipient_name": "Aarav Sharma",
            "subject": "Week 1 Check",
            "body": "Hi [Intern Name], test body.",
            "attach_material": False,
        },
    )
    assert ok.status_code == 200
    assert ok.json()["sent_to"] == "qa.reviewer@realdomain.org"
    assert len(fakes["gmail"].sent_messages) == 1
    sent = fakes["gmail"].sent_messages[0]
    assert sent["to_emails"] == ["qa.reviewer@realdomain.org"]
    assert sent["subject"] == "[TEST] Week 1 Check"
    assert "Hi Aarav Sharma, test body." in sent["body_text"]
    assert sent["attachments"] == []

    # 2. Invalid email format is rejected with HTTP 400
    bad = client.post(
        "/learning-plan/emails/send-test",
        headers=h,
        json={
            "week_number": 1,
            "recipient_email": "not-an-email",
            "subject": "Week 1 Check",
            "body": "Hi [Intern Name], test body.",
        },
    )
    assert bad.status_code == 400

    # 3. Synthetic @example.com address is rejected when using real GmailAdapter
    actor = db_session.query(User).filter(User.email == "head@example.com").first()
    assert actor is not None
    with pytest.raises(ValueError, match="synthetic address"):
        learning_plan_service.send_test_weekly_email(
            db_session,
            week_number=1,
            actor=actor,
            gmail_adapter=GmailAdapter(),
            recipient_email="head@example.com",
            subject="Week 1 Check",
            body="Test body",
        )
