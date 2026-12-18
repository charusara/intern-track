from tests.conftest import auth_headers, login_head


def test_aggregates_exclude_nulls_select_latest_handle_ties_and_match_everywhere(client):
    head_jwt = login_head(client)
    m1 = client.post(
        "/people/users",
        headers=auth_headers(head_jwt),
        json={"email": "mentor1@example.com", "name": "Mentor One", "role": "mentor"},
    ).json()

    i1 = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={"name": "Asha", "email": "asha@example.com", "start_date": "2026-09-01", "mentor_id": m1["id"]},
    ).json()
    i2 = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={"name": "Bala", "email": "bala@example.com", "start_date": "2026-09-01", "mentor_id": m1["id"]},
    ).json()
    i3 = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={"name": "Chitra", "email": "chitra@example.com", "start_date": "2026-09-01", "mentor_id": m1["id"]},
    ).json()

    subtopics = client.get("/scoring/subtopics", headers=auth_headers(head_jwt)).json()
    excel_subs = [s for s in subtopics if s["subject"] == "Excel"]
    sql_subs = [s for s in subtopics if s["subject"] == "SQL"]

    # Asha: older Excel score=2 (Sep), newer Excel score=4 (Oct), SQL score=5 (Nov). Python unscored (null, NEVER 0).
    client.post(
        "/scoring/subtopic-scores",
        headers=auth_headers(head_jwt),
        json={
            "intern_id": i1["id"],
            "phase": 1,
            "scores": [
                {"subtopic_id": excel_subs[0]["id"], "score": 2, "assessment_date": "2026-09-10"},
            ],
        },
    )
    client.post(
        "/scoring/subtopic-scores",
        headers=auth_headers(head_jwt),
        json={
            "intern_id": i1["id"],
            "phase": 1,
            "scores": [
                {"subtopic_id": excel_subs[0]["id"], "score": 4, "assessment_date": "2026-10-15"},
                {"subtopic_id": sql_subs[0]["id"], "score": 5, "assessment_date": "2026-11-20"},
            ],
        },
    )

    # Bala: ties Asha's overall 4.5 (Excel=4, SQL=5), Python unscored -> same rank #1
    client.post(
        "/scoring/subtopic-scores",
        headers=auth_headers(head_jwt),
        json={
            "intern_id": i2["id"],
            "phase": 1,
            "scores": [
                {"subtopic_id": excel_subs[0]["id"], "score": 4, "assessment_date": "2026-10-15"},
                {"subtopic_id": sql_subs[0]["id"], "score": 5, "assessment_date": "2026-11-20"},
            ],
        },
    )

    # Chitra: NO scores at all -> overall_average is None, excluded from average & ranking
    asha_detail = client.get(f"/scoring/interns/{i1['id']}", headers=auth_headers(head_jwt)).json()
    assert asha_detail["overall_average"] == 4.5
    excel_sum = next(s for s in asha_detail["subject_summaries"] if s["subject"] == "Excel")
    py_sum = next(s for s in asha_detail["subject_summaries"] if s["subject"] == "Python")
    assert excel_sum["effective_score"] == 4.0
    assert py_sum["effective_score"] is None

    chitra_detail = client.get(f"/scoring/interns/{i3['id']}", headers=auth_headers(head_jwt)).json()
    assert chitra_detail["overall_average"] is None

    ranking = client.get("/scoring/ranking", headers=auth_headers(head_jwt)).json()
    by_name = {r["intern_name"]: r for r in ranking}
    assert by_name["Asha"]["rank"] == 1
    assert by_name["Bala"]["rank"] == 1
    assert by_name["Chitra"]["rank"] is None

    dash = client.get("/dashboard/summary", headers=auth_headers(head_jwt)).json()
    assert dash["top_performers"][0]["overall_average"] == 4.5

    scorecard = client.get("/scoring/scorecard", headers=auth_headers(head_jwt)).json()
    assert len(scorecard["rows"]) == 3
    excel_avg = next(s for s in scorecard["subject_averages"] if s["subject"] == "Excel")
    assert excel_avg["average_score"] == 4.0


def test_mentor_scoping_and_phase_isolation_in_aggregates(client):
    head_jwt = login_head(client)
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

    intern = client.post(
        "/people/interns",
        headers=auth_headers(head_jwt),
        json={"name": "Kiran", "email": "kiran@example.com", "start_date": "2026-09-01", "mentor_id": m1["id"]},
    ).json()

    m1_jwt = client.post("/auth/google", json={"token": "mentor1-token"}).json()["access_token"]
    subtopics = client.get("/scoring/subtopics", headers=auth_headers(m1_jwt)).json()
    excel_sub = next(s for s in subtopics if s["subject"] == "Excel")

    # Mentor 1 submits Phase 1 score = 5
    client.post(
        "/scoring/subtopic-scores",
        headers=auth_headers(m1_jwt),
        json={
            "intern_id": intern["id"],
            "phase": 1,
            "scores": [{"subtopic_id": excel_sub["id"], "score": 5}],
        },
    )

    # Rotate to Mentor 2 in Phase 2, who submits score = 3
    client.post(
        "/rotation/assign",
        headers=auth_headers(head_jwt),
        json={"intern_id": intern["id"], "mentor_id": m2["id"], "phase": 2},
    )
    m2_jwt = client.post("/auth/google", json={"token": "mentor2-token"}).json()["access_token"]
    client.post(
        "/scoring/subtopic-scores",
        headers=auth_headers(m2_jwt),
        json={
            "intern_id": intern["id"],
            "phase": 2,
            "scores": [{"subtopic_id": excel_sub["id"], "score": 3}],
        },
    )

    # Mentor 2 sees ONLY their own score (3.0), never Mentor 1's (5.0), and never ranking/scorecard/dashboard scores
    m2_intern = client.get(f"/scoring/interns/{intern['id']}", headers=auth_headers(m2_jwt)).json()
    assert m2_intern["overall_average"] == 3.0
    m2_dash = client.get("/dashboard/summary", headers=auth_headers(m2_jwt)).json()
    assert m2_dash["top_performers"] == []
    assert client.get("/scoring/ranking", headers=auth_headers(m2_jwt)).status_code == 403
    assert client.get("/scoring/scorecard", headers=auth_headers(m2_jwt)).status_code == 403

    # Head sees latest overall (3.0) and can isolate Phase 1 (5.0) vs Phase 2 (3.0)
    head_p1 = client.get(f"/scoring/interns/{intern['id']}?phase=1", headers=auth_headers(head_jwt)).json()
    assert head_p1["overall_average"] == 5.0
    head_p2 = client.get(f"/scoring/interns/{intern['id']}?phase=2", headers=auth_headers(head_jwt)).json()
    assert head_p2["overall_average"] == 3.0
