from datetime import date
from app.config import settings
from app.domain.leave import compute_intern_period_leave_wfh_summary, count_working_days_elapsed
from app.models.lifecycle import AuditLog
from app.services.curriculum_extractor import (
    check_external_workbook_status,
    seed_workbook_curriculum,
)
from tests.conftest import auth_headers, login_head


def test_domain_working_days_and_leave_wfh_summary():
    # Mon Dec 7 to Fri Dec 18, 2026 = 10 weekdays; Dec 11 is a fixed holiday => 9 working days
    holidays = {date(2026, 12, 11)}
    elapsed = count_working_days_elapsed(date(2026, 12, 7), date(2026, 12, 18), holidays)
    assert elapsed == 9

    summary = compute_intern_period_leave_wfh_summary(
        start_date=date(2026, 12, 7),
        as_of_date=date(2026, 12, 18),
        fixed_holidays=holidays,
        leave_records=[
            {"date": date(2026, 12, 8), "leave_type": "sick", "days": 1.0},
            {"date": date(2026, 12, 9), "leave_type": "optional", "days": 1.0},
        ],
        wfh_records=[
            {"date": date(2026, 12, 10)},
        ],
    )
    assert summary["working_days_elapsed"] == 9
    assert summary["leave_days"] == 2.0
    assert summary["wfh_days"] == 1.0
    assert summary["leave_pct"] == 22.2
    assert summary["wfh_pct"] == 11.1
    assert summary["summary_text"] == "1 Sick · 1 Optional · 1 WFH"


def test_change5_external_workbook_missing_degrades_gracefully(db_session, monkeypatch):
    monkeypatch.setattr(settings, "training_material_path", "")
    status_info = check_external_workbook_status()
    assert status_info["configured"] is False
    assert "TRAINING_MATERIAL_PATH" not in status_info["status_message"]
    assert seed_workbook_curriculum(db_session) == 0


def test_v2_people_safeguards_bulk_import_and_manager_parity(client, db_session):
    head_jwt = login_head(client)

    batch = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={
            "name": "2026 Batch",
            "programme_year": 2026,
            "start_date": "2026-10-05",
            "end_date": "2027-04-05",
            "is_current": True,
        },
    ).json()

    # Add a Manager using unified /people/persons -> verify parity with Head
    mgr_res = client.post(
        "/people/persons",
        headers=auth_headers(head_jwt),
        json={
            "role": "manager",
            "name": "Cohort Manager",
            "email": "manager@example.com",
        },
    )
    assert mgr_res.status_code == 201
    mgr_id = mgr_res.json()["record"]["id"]
    mgr_jwt = client.post("/auth/dev-login", json={"email": "manager@example.com"}).json()["access_token"]

    # Manager cannot deactivate or demote themselves
    assert (
        client.patch(
            f"/people/users/{mgr_id}",
            headers=auth_headers(mgr_jwt),
            json={"is_active": False, "note": "Self exit"},
        ).status_code
        == 409
    )
    assert (
        client.patch(
            f"/people/users/{mgr_id}",
            headers=auth_headers(mgr_jwt),
            json={"role": "mentor"},
        ).status_code
        == 409
    )

    # Manager adds a mentor via /people/persons with batch multi-select
    mentor_res = client.post(
        "/people/persons",
        headers=auth_headers(mgr_jwt),
        json={
            "role": "mentor",
            "name": "Batch Mentor",
            "email": "mentor1@example.com",
            "batch_ids": [batch["id"]],
        },
    )
    assert mentor_res.status_code == 201
    assert mentor_res.json()["record"]["batch_ids"] == [batch["id"]]
    mentor_id = mentor_res.json()["record"]["id"]

    # Deactivation requires mandatory note on backend; with note saves deactivation_note
    assert (
        client.patch(
            f"/people/users/{mentor_id}",
            headers=auth_headers(mgr_jwt),
            json={"is_active": False, "note": "  "},
        ).status_code
        == 400
    )
    ok_deact = client.patch(
        f"/people/users/{mentor_id}",
        headers=auth_headers(mgr_jwt),
        json={"is_active": False, "note": "Stepped down"},
    )
    assert ok_deact.status_code == 200
    assert ok_deact.json()["deactivation_note"] == "Stepped down"

    # Reactivate mentor cleanly
    react = client.patch(
        f"/people/users/{mentor_id}",
        headers=auth_headers(mgr_jwt),
        json={"is_active": True},
    )
    assert react.status_code == 200
    assert react.json()["is_active"] is True

    # Bulk paste preview catches invalid role + duplicate email, imports valid rows cleanly
    preview = client.post(
        "/people/import/preview",
        headers=auth_headers(mgr_jwt),
        json={
            "raw_text": (
                "name\temail\trole\tbatch\n"
                "Alice Nair\talice@example.com\tintern\t2026 Batch\n"
                "Bad User\tMENTOR1@example.com\tintern\t2026 Batch\n"
                "Wrong Role\tbadrole@example.com\tviewer\t2026 Batch\n"
                "Bob Singh\tbob@example.com\tintern\t2026 Batch"
            ),
            "default_batch_id": batch["id"],
        },
    ).json()
    assert len(preview["valid_rows"]) == 2
    assert len(preview["error_rows"]) == 2

    imp = client.post(
        "/people/import",
        headers=auth_headers(mgr_jwt),
        json={"rows": preview["valid_rows"], "default_batch_id": batch["id"]},
    ).json()
    assert imp["imported_count"] == 2

    # Transition imported intern to active, run shuffle, then add one more intern -> banner shows 1 unassigned
    interns = client.get("/people/interns", headers=auth_headers(mgr_jwt)).json()
    alice = next(i for i in interns if i["email"] == "alice@example.com")
    assert alice["status"] == "selected"

    shuf_prev = client.post(
        "/rotation/preview",
        headers=auth_headers(mgr_jwt),
        json={"phase": 1, "cohort_batch_id": batch["id"]},
    ).json()
    assert shuf_prev["shuffle_seed"] is not None
    assert (
        client.post(
            "/rotation/approve",
            headers=auth_headers(mgr_jwt),
            json={
                "phase": 1,
                "cohort_batch_id": batch["id"],
                "shuffle_seed": shuf_prev["shuffle_seed"],
                "assignments": [
                    {"intern_id": a["intern_id"], "mentor_id": a["mentor_id"], "source": "shuffled"}
                    for a in shuf_prev["assignments"]
                ],
            },
        ).status_code
        == 201
    )

    # Add 3rd intern after shuffle -> unassigned-status reports count = 1
    client.post(
        "/people/persons",
        headers=auth_headers(mgr_jwt),
        json={
            "role": "intern",
            "name": "Charlie Late",
            "email": "charlie@example.com",
            "batch_id": batch["id"],
            "status": "active",
        },
    )
    unassigned = client.get(
        f"/rotation/unassigned-status?batch_id={batch['id']}", headers=auth_headers(mgr_jwt)
    ).json()
    assert unassigned["has_existing_shuffle"] is True
    assert unassigned["unassigned_count"] == 1

    # Intern status change to resigned requires exit_date and exit_note (allows exit_date before start_date)
    assert (
        client.post(
            f"/people/interns/{alice['id']}/status",
            headers=auth_headers(mgr_jwt),
            json={"status": "resigned", "exit_date": "2026-09-01"},
        ).status_code
        == 400
    )
    resigned = client.post(
        f"/people/interns/{alice['id']}/status",
        headers=auth_headers(mgr_jwt),
        json={"status": "Left on their own", "exit_date": "2026-09-01", "exit_note": "Joined college"},
    )
    assert resigned.status_code == 200
    assert resigned.json()["status"] == "resigned"
    assert resigned.json()["exit_date"] == "2026-09-01"

    # Verify audit logs recorded actions
    audits = db_session.query(AuditLog).all()
    assert len(audits) >= 5


def test_v2_scoring_weights_append_only_and_dashboard_visibility(client):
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
    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Deepa",
            "email": "deepa@example.com",
            "batch_id": batch["id"],
            "mentor_id": m1["id"],
            "status": "active",
            "start_date": "2026-10-05",
        },
    ).json()
    m1_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]

    # Score outside 0..5 is rejected
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m1_jwt),
            json={"intern_id": intern["id"], "scores": [{"subject": "SQL", "score": -1}]},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m1_jwt),
            json={"intern_id": intern["id"], "scores": [{"subject": "SQL", "score": 6}]},
        ).status_code
        == 422
    )

    # First score (3) then edit (5) updates single current row (no version history)
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m1_jwt),
            json={"intern_id": intern["id"], "scores": [{"subject": "SQL", "score": 3, "comment": "Initial"}]},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(m1_jwt),
            json={
                "intern_id": intern["id"],
                "scores": [
                    {"subject": "Excel", "score": 4},
                    {"subject": "SQL", "score": 5, "comment": "Improved"},
                ],
            },
        ).status_code
        == 201
    )
    # Head can score Python & Data Fundamentals
    assert (
        client.post(
            "/scoring/subject-scores",
            headers=auth_headers(head_jwt),
            json={
                "intern_id": intern["id"],
                "scores": [
                    {"subject": "Python", "score": 5},
                    {"subject": "Data Fundamentals", "score": 4},
                ],
            },
        ).status_code
        == 201
    )
    summary = client.get(f"/scoring/interns/{intern['id']}", headers=auth_headers(m1_jwt)).json()
    assert "history" not in summary
    assert summary["overall_average"] == 4.5

    # Weights update & scorecard visible to Head, forbidden (403) to Mentor
    assert client.get("/scoring/scorecard", headers=auth_headers(m1_jwt)).status_code == 403
    assert (
        client.put(
            "/scoring/weights",
            headers=auth_headers(head_jwt),
            json={"Excel": 0.2, "SQL": 0.4, "Python": 0.2, "Data Fundamentals": 0.2},
        ).status_code
        == 200
    )
    sc = client.get(f"/scoring/scorecard?batch_id={batch['id']}", headers=auth_headers(head_jwt)).json()
    assert sc["rows"][0]["weighted_total"] == 4.6
    assert "Advisory only. The Manager decides." in sc["rows"][0]["role_fit"]["explanation"]

    # Intern suitability and role-fit weights endpoints are Head/Manager-only and dynamic
    assert client.get(f"/scoring/interns/{intern['id']}/suitability", headers=auth_headers(m1_jwt)).status_code == 403
    assert client.get("/scoring/role-fit-weights", headers=auth_headers(m1_jwt)).status_code == 403
    suit = client.get(f"/scoring/interns/{intern['id']}/suitability", headers=auth_headers(head_jwt))
    assert suit.status_code == 200
    assert "Advisory only. The Manager decides." in suit.json()["explanation"]

    default_rw = client.get("/scoring/role-fit-weights", headers=auth_headers(head_jwt))
    assert default_rw.status_code == 200
    assert "Data Engineering" in default_rw.json()

    custom_rw = {
        "Platform Data Track": {"Excel": 0.2, "SQL": 0.5, "Python": 0.3},
        "BI Reporting Track": {"Excel": 0.7, "SQL": 0.2, "Python": 0.1},
    }
    assert (
        client.put("/scoring/role-fit-weights", headers=auth_headers(m1_jwt), json=custom_rw).status_code == 403
    )
    assert (
        client.put("/scoring/role-fit-weights", headers=auth_headers(head_jwt), json=custom_rw).status_code == 200
    )
    updated_suit = client.get(f"/scoring/interns/{intern['id']}/suitability", headers=auth_headers(head_jwt)).json()
    assert updated_suit["suggested_role"] in ("Platform Data Track", "BI Reporting Track")
    sc2 = client.get(f"/scoring/scorecard?batch_id={batch['id']}", headers=auth_headers(head_jwt)).json()
    assert sc2["rows"][0]["role_fit"]["suggested_role"] == updated_suit["suggested_role"]

    # Dashboard hides Top 3 scores from Mentor, exposes to Head
    dash_mentor = client.get(f"/dashboard/summary?batch_id={batch['id']}", headers=auth_headers(m1_jwt)).json()
    assert dash_mentor["top_performers"] == []
    dash_head = client.get(f"/dashboard/summary?batch_id={batch['id']}", headers=auth_headers(head_jwt)).json()
    assert len(dash_head["top_performers"]) == 1
    assert len(dash_head["program_progress"]["weeks_schedule"]) == 26


def test_task1_intern_attendance_wfh_counts_present_and_end_date_cap(client):
    head_jwt = login_head(client)
    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Task One Intern",
            "email": "task1@example.com",
            "start_date": "2026-10-05",
            "end_date": "2026-10-16",
            "status": "completed",
        },
    ).json()

    # 1 full day leave + 1 WFH within working window (Oct 5..Oct 16 = 10 Mon-Fri working days)
    assert (
        client.post(
            "/attendance/leave",
            headers=auth_headers(head_jwt),
            json={
                "intern_id": intern["id"],
                "date": "2026-10-07",
                "leave_type": "casual",
                "half_day": False,
                "reason": "Family work",
            },
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/attendance/wfh",
            headers=auth_headers(head_jwt),
            json={"intern_id": intern["id"], "date": "2026-10-08", "notes": "Power outage"},
        ).status_code
        == 201
    )

    detail = client.get(f"/people/interns/{intern['id']}", headers=auth_headers(head_jwt)).json()
    att = detail["attendance"]
    assert att["joining_date"] == "2026-10-05"
    assert att["as_of_date"] == "2026-10-16"
    assert att["working_days_elapsed"] == 10
    assert att["present_days_in_duration"] == 9.0
    assert att["duration_attendance_percentage"] == 90.0
    assert att["leave_days_taken"] == 1.0
    assert att["wfh_days_taken"] == 1.0


def test_task4_mentor_change_preserves_history_dates_and_updates_counts_and_shuffle(client):
    head_jwt = login_head(client)
    batch = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={
            "name": "Mentor History Batch",
            "programme_year": 2026,
            "start_date": "2026-10-05",
            "end_date": "2027-04-05",
            "is_current": True,
        },
    ).json()

    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "hm1@example.com", "name": "Mentor Alpha", "role": "mentor", "batch_ids": [batch["id"]]},
    ).json()
    m2 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "hm2@example.com", "name": "Mentor Beta", "role": "mentor", "batch_ids": [batch["id"]]},
    ).json()
    m3 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "hm3@example.com", "name": "Mentor Gamma", "role": "mentor", "batch_ids": [batch["id"]]},
    ).json()

    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Ria Patel",
            "email": "ria@example.com",
            "batch_id": batch["id"],
            "mentor_id": m1["id"],
            "status": "active",
            "start_date": "2026-10-05",
            "end_date": "2027-04-05",
        },
    ).json()

    # Change mentor via Mentors History slot endpoint: M1 -> M2
    res = client.patch(
        f"/people/interns/{intern['id']}/mentors",
        headers=auth_headers(head_jwt),
        json={"slot": "primary", "mentor_id": m2["id"], "note": "Workload balance"},
    )
    assert res.status_code == 200
    assert res.json()["mentor_id"] == m2["id"]
    assert res.json()["mentor_name"] == "Mentor Beta"

    detail = client.get(f"/people/interns/{intern['id']}", headers=auth_headers(head_jwt)).json()
    assert detail["intern"]["mentor_name"] == "Mentor Beta"
    hist = detail["mentor_history"]
    assert len(hist) == 2
    assert hist[0]["mentor_id"] == m2["id"]
    assert hist[0]["period_start"]
    assert hist[0]["period_end"] == "2027-04-05"
    assert hist[1]["mentor_id"] == m1["id"]
    assert hist[1]["period_start"] == "2026-10-05"
    assert hist[1]["period_end"]  # closed date recorded on old mentor

    # Mentor counts & Scoring visibility update everywhere
    dash = client.get(f"/dashboard/summary?batch_id={batch['id']}", headers=auth_headers(head_jwt)).json()
    by_mid = {row["mentor_id"]: row["current_interns_count"] for row in dash["mentors_summary"]}
    assert by_mid[m1["id"]] == 0
    assert by_mid[m2["id"]] == 1

    m1_jwt = client.post("/auth/dev-login", json={"email": "hm1@example.com"}).json()["access_token"]
    m2_jwt = client.post("/auth/dev-login", json={"email": "hm2@example.com"}).json()["access_token"]
    assert client.get(f"/scoring/interns?batch_id={batch['id']}", headers=auth_headers(m1_jwt)).json()["items"] == []
    assert [x["intern_id"] for x in client.get(f"/scoring/interns?batch_id={batch['id']}", headers=auth_headers(m2_jwt)).json()["items"]] == [intern["id"]]

    # Phase 2 shuffle excludes both historical mentor M1 and current mentor M2 -> assigns M3
    p2 = client.post(
        "/rotation/preview",
        headers=auth_headers(head_jwt),
        json={"phase": 2, "cohort_batch_id": batch["id"]},
    ).json()
    assert p2["assignments"][0]["mentor_id"] == m3["id"]


def test_task5_phase2_shuffle_never_repeats_and_rejects_when_infeasible(client):
    head_jwt = login_head(client)
    batch = client.post(
        "/people/batches",
        headers=auth_headers(head_jwt),
        json={
            "name": "No Repeat Batch",
            "programme_year": 2026,
            "start_date": "2026-10-05",
            "end_date": "2027-04-05",
            "is_current": True,
        },
    ).json()

    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "s1@example.com", "name": "S Mentor 1", "role": "mentor", "batch_ids": [batch["id"]]},
    ).json()
    m2 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "s2@example.com", "name": "S Mentor 2", "role": "mentor", "batch_ids": [batch["id"]]},
    ).json()
    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Zoya Khan",
            "email": "zoya@example.com",
            "batch_id": batch["id"],
            "mentor_id": m1["id"],
            "status": "active",
            "start_date": "2026-10-05",
            "end_date": "2027-04-05",
        },
    ).json()

    # Phase 1 preview hides previous mentor metadata
    p1 = client.post(
        "/rotation/preview",
        headers=auth_headers(head_jwt),
        json={"phase": 1, "cohort_batch_id": batch["id"]},
    )
    assert p1.status_code == 200
    assert p1.json()["assignments"][0]["previous_mentor_id"] is None
    assert p1.json()["assignments"][0]["prior_mentor_ids"] == []

    # Intern has had M1, now swapped to M2 -> zero eligible non-repeated mentors remain
    client.patch(
        f"/people/interns/{intern['id']}/mentors",
        headers=auth_headers(head_jwt),
        json={"slot": "primary", "mentor_id": m2["id"]},
    )
    p2_fail = client.post(
        "/rotation/preview",
        headers=auth_headers(head_jwt),
        json={"phase": 2, "cohort_batch_id": batch["id"]},
    )
    assert p2_fail.status_code == 400
    assert p2_fail.json()["code"] == "rotation_infeasible"
    assert "Zoya Khan" in p2_fail.json()["message"]

    # Adding M3 unlocks Phase 2 and strictly selects M3
    m3 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "s3@example.com", "name": "S Mentor 3", "role": "mentor", "batch_ids": [batch["id"]]},
    ).json()
    p2_ok = client.post(
        "/rotation/preview",
        headers=auth_headers(head_jwt),
        json={"phase": 2, "cohort_batch_id": batch["id"]},
    )
    assert p2_ok.status_code == 200
    assert p2_ok.json()["assignments"][0]["mentor_id"] == m3["id"]
