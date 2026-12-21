from datetime import date

from fastapi.testclient import TestClient

from app.adapters.sheets import LeaveSheetRow, SheetsAdapter, WfhSheetRow


class _PostExitSheetsStub(SheetsAdapter):
    def __init__(self, intern_name: str, post_date: date, pre_date: date) -> None:
        self.intern_name = intern_name
        self.post_date = post_date
        self.pre_date = pre_date

    def fetch_leave_rows(self) -> list[LeaveSheetRow]:
        return [
            LeaveSheetRow(
                intern_name=self.intern_name,
                leave_date=self.pre_date,
                requested_date=self.pre_date,
                leave_type="full",
                leave_category="sick",
                approver_name="Head",
                reason="Before exit",
                comments="",
            ),
            LeaveSheetRow(
                intern_name=self.intern_name,
                leave_date=self.post_date,
                requested_date=self.post_date,
                leave_type="full",
                leave_category="casual",
                approver_name="Head",
                reason="After exit",
                comments="",
            ),
        ]

    def fetch_wfh_rows(self) -> list[WfhSheetRow]:
        return [
            WfhSheetRow(intern_name=self.intern_name, wfh_date=self.pre_date, notes="Before exit"),
            WfhSheetRow(intern_name=self.intern_name, wfh_date=self.post_date, notes="After exit"),
        ]


def test_exited_intern_write_lock_and_default_filtering(
    client: TestClient, db_session
) -> None:
    token = client.post("/auth/google", json={"token": "head-token"}).json()["access_token"]
    h = {"Authorization": f"Bearer {token}"}
    # 1. Create active intern
    create_res = client.post(
        "/people/interns",
        headers=h,
        json={
            "name": "Samira Rao",
            "email": "samira.rao@example.com",
            "internship_title": "Data Analyst Intern",
            "start_date": "2026-10-01",
            "end_date": "2027-03-31",
            "status": "active",
        },
    )
    assert create_res.status_code == 201
    intern_id = create_res.json()["id"]

    # 2. Transition intern to resigned on 2026-11-10
    exit_res = client.post(
        f"/people/interns/{intern_id}/status",
        headers=h,
        json={
            "status": "resigned",
            "exit_date": "2026-11-10",
            "exit_note": "Joined another offer",
        },
    )
    assert exit_res.status_code == 200

    # 3. Default list/search/attendance/scoring/export exclude exited; exited_only=true returns them
    search_default = client.get("/people/interns/search", headers=h).json()
    assert all(row["id"] != intern_id for row in search_default["items"])

    search_exited = client.get("/people/interns/search?exited_only=true", headers=h).json()
    assert any(row["id"] == intern_id for row in search_exited["items"])

    att_default = client.get("/attendance/summary", headers=h).json()
    assert all(row["intern_id"] != intern_id for row in att_default["rows"])
    att_exited = client.get("/attendance/summary?exited_only=true", headers=h).json()
    assert any(row["intern_id"] == intern_id for row in att_exited["rows"])

    sc_default = client.get("/scoring/interns", headers=h).json()
    assert all(row["intern_id"] != intern_id for row in sc_default["items"])
    sc_exited = client.get("/scoring/interns?exited_only=true", headers=h).json()
    assert any(row["intern_id"] == intern_id for row in sc_exited["items"])

    csv_default = client.get("/people/interns/export", headers=h).text
    assert "samira.rao@example.com" not in csv_default
    csv_incl = client.get("/people/interns/export?include_exited=true", headers=h).text
    assert "samira.rao@example.com" in csv_incl

    # 4. ALL writes on exited intern return 409 with code="intern_exited"
    score_res = client.post(
        "/scoring/subject-scores",
        headers=h,
        json={"intern_id": intern_id, "scores": [{"subject": "Excel", "score": 4, "comment": ""}]},
    )
    assert score_res.status_code == 409
    assert score_res.json()["code"] == "intern_exited"

    leave_res = client.post(
        "/attendance/leave",
        headers=h,
        json={"intern_id": intern_id, "date": "2026-10-12", "leave_type": "casual"},
    )
    assert leave_res.status_code == 409
    assert leave_res.json()["code"] == "intern_exited"

    wfh_res = client.post(
        "/attendance/wfh",
        headers=h,
        json={"intern_id": intern_id, "date": "2026-10-13", "notes": "remote"},
    )
    assert wfh_res.status_code == 409
    assert wfh_res.json()["code"] == "intern_exited"

    note_res = client.post(
        f"/people/interns/{intern_id}/notes",
        headers=h,
        json={"content": "Follow up"},
    )
    assert note_res.status_code == 409
    assert note_res.json()["code"] == "intern_exited"

    edit_res = client.patch(
        f"/people/interns/{intern_id}",
        headers=h,
        json={"notes": "Attempted edit"},
    )
    assert edit_res.status_code == 409
    assert edit_res.json()["code"] == "intern_exited"

    # 5. Sheet sync ignores post-exit dates without deleting/inserting after exit_date
    from app.services.attendance_service import sync_wfh_from_sheet
    from app.services.leave_service import sync_leave_from_sheet

    stub = _PostExitSheetsStub("Samira Rao", date(2026, 11, 20), date(2026, 10, 15))
    l_sync = sync_leave_from_sheet(db_session, sheets_adapter=stub)
    w_sync = sync_wfh_from_sheet(db_session, sheets_adapter=stub)
    assert l_sync["created"] == 1
    assert w_sync["created"] == 1
