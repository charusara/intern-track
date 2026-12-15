from datetime import date

from app.adapters.sheets import LeaveSheetRow, WfhSheetRow
from tests.conftest import auth_headers, login_head


def test_attendance_leave_college_wfh_present_and_rbac(client, fakes):
    head_jwt = login_head(client)
    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor1@example.com", "name": "Mentor One", "role": "mentor"},
    ).json()
    client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "outsider@example.com", "name": "Intern User", "role": "intern"},
    )

    i1 = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Meera",
            "email": "outsider@example.com",
            "start_date": "2026-12-01",
            "mentor_id": m1["id"],
        },
    ).json()
    i2 = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={
            "name": "Dev",
            "email": "dev@example.com",
            "start_date": "2026-12-01",
        },
    ).json()

    # Add College Leave + Half-Day Sick Leave + WFH (WFH counts as PRESENT)
    r1 = client.post(
        "/attendance/leave",
        headers=auth_headers(head_jwt),
        json={
            "intern_id": i1["id"],
            "date": "2026-12-07",
            "leave_type": "college",
            "half_day": False,
            "reason": "Semester exam",
        },
    )
    assert r1.status_code == 201
    assert r1.json()["leave_type"] == "college"

    r2 = client.post(
        "/attendance/leave",
        headers=auth_headers(head_jwt),
        json={
            "intern_id": i1["id"],
            "date": "2026-12-08",
            "leave_type": "sick",
            "half_day": True,
            "reason": "Doctor visit",
        },
    )
    assert r2.status_code == 201
    assert r2.json()["days"] == 0.5

    # Record 1 present attendance + 1 WFH -> WFH counts as present (2 present, 1 full leave, 1 half = 2.5/4 = 62.5%)
    client.post(
        f"/people/interns/{i1['id']}/attendance",
        headers=auth_headers(head_jwt),
        json={"date": "2026-12-09", "status": "present", "notes": ""},
    )
    w1 = client.post(
        "/attendance/wfh",
        headers=auth_headers(head_jwt),
        json={"intern_id": i1["id"], "date": "2026-12-10", "notes": "Remote"},
    )
    assert w1.status_code == 201

    det = client.get(
        f"/attendance/interns/{i1['id']}?sheet=leave&month=2026-12",
        headers=auth_headers(head_jwt),
    ).json()
    assert det["totals_by_type"]["college"] == 1.0
    assert det["totals_by_type"]["sick"] == 0.5
    assert det["attendance"]["attendance_percentage"] == 62.5

    # Also verify People Detail uses the exact same attendance %
    p_det = client.get(f"/people/interns/{i1['id']}", headers=auth_headers(head_jwt)).json()
    assert p_det["attendance"]["attendance_percentage"] == 62.5

    # Sync Leave and WFH from separate sheet tabs
    fakes["sheets"].rows = [
        LeaveSheetRow(
            intern_name="Dev",
            requested_date=date(2026, 12, 10),
            leave_date=date(2026, 12, 11),
            leave_type="Full Day",
            leave_category="College Leave",
            approver_name="Head",
            reason="Viva",
            comments="",
        )
    ]
    fakes["sheets"].wfh_rows = [
        WfhSheetRow(intern_name="Dev", wfh_date=date(2026, 12, 14), notes="Home"),
    ]
    assert client.post("/attendance/sync-leave", headers=auth_headers(head_jwt)).json()["created"] == 1
    assert client.post("/attendance/sync-wfh", headers=auth_headers(head_jwt)).json()["created"] == 1

    # Mentor sees only mentee Meera, cannot write (403)
    m1_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]
    m1_lb = client.get(
        "/attendance/leaderboard?sheet=leave&period=programme_to_date",
        headers=auth_headers(m1_jwt),
    ).json()
    assert [x["intern_name"] for x in m1_lb["items"]] == ["Meera"]
    assert (
        client.post(
            "/attendance/wfh",
            headers=auth_headers(m1_jwt),
            json={"intern_id": i1["id"], "date": "2026-12-15", "notes": "No"},
        ).status_code
        == 403
    )

    # Intern sees only self
    intern_jwt = client.post("/auth/google", json={"token": "outsider-token"}).json()["access_token"]
    int_sheet = client.get(
        "/attendance/sheet?sheet=wfh&month=2026-12", headers=auth_headers(intern_jwt)
    ).json()
    assert [r["intern_name"] for r in int_sheet["rows"]] == ["Meera"]
    assert int_sheet["rows"][0]["cells"]["2026-12-10"]["code"] == "WFH"
    assert (
        client.get(
            f"/attendance/interns/{i2['id']}", headers=auth_headers(intern_jwt)
        ).status_code
        == 403
    )
