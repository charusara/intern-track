from app.domain.scoring import (
    compute_intern_score_summary,
    detect_early_warnings,
    rank_interns,
)


def test_ranking_uses_overall_average_and_breaks_ties_with_subtopic_average():
    subtopics = [
        {"id": 1, "subject": "Excel", "topic": "Basics", "name": "Cells", "is_active": True},
        {"id": 2, "subject": "SQL", "topic": "Basics", "name": "SELECT", "is_active": True},
        {"id": 3, "subject": "Python", "topic": "Basics", "name": "Lists", "is_active": True},
    ]
    overall_same = {
        "Excel": {"score": 4, "comment": "", "mentor_id": 1, "scored_at": None},
        "SQL": {"score": 4, "comment": "", "mentor_id": 1, "scored_at": None},
        "Python": {"score": 4, "comment": "", "mentor_id": 1, "scored_at": None},
    }

    alice = compute_intern_score_summary(
        1,
        "Alice",
        subtopics,
        {
            1: {"score": 5, "comment": "", "mentor_id": 1, "scored_at": None},
            2: {"score": 5, "comment": "", "mentor_id": 1, "scored_at": None},
            3: {"score": 4, "comment": "", "mentor_id": 1, "scored_at": None},
        },
        overall_same,
    )
    bob = compute_intern_score_summary(
        2,
        "Bob",
        subtopics,
        {
            1: {"score": 3, "comment": "", "mentor_id": 1, "scored_at": None},
            2: {"score": 3, "comment": "", "mentor_id": 1, "scored_at": None},
            3: {"score": 3, "comment": "", "mentor_id": 1, "scored_at": None},
        },
        overall_same,
    )
    unrated = compute_intern_score_summary(3, "Charlie", subtopics, {}, {})

    ranked = rank_interns([bob, unrated, alice])
    assert ranked[0]["intern_name"] == "Alice" and ranked[0]["rank"] == 1
    assert ranked[1]["intern_name"] == "Bob" and ranked[1]["rank"] == 2
    assert ranked[2]["intern_name"] == "Charlie" and ranked[2]["rank"] is None


def test_detect_early_warnings_flags_drops_weak_topics_and_high_leave():
    flags = detect_early_warnings(
        interns=[{"id": 1, "name": "Diya"}, {"id": 2, "name": "Eshan"}],
        subject_score_history={
            1: {"SQL": [{"score": 4}, {"score": 2}]},
            2: {"SQL": [{"score": 4}, {"score": 5}]},
        },
        latest_subtopic_scores_by_intern={
            1: [{"subject": "SQL", "name": "LEFT JOIN", "score": 1, "mentor_id": 10}],
            2: [{"subject": "SQL", "name": "LEFT JOIN", "score": 4, "mentor_id": 10}],
        },
        leave_days_by_intern={1: 5.0, 2: 0.5},
    )
    assert len(flags) == 1
    assert flags[0]["intern_name"] == "Diya"
    assert flags[0]["severity"] == "high"
    assert len(flags[0]["reasons"]) == 3
