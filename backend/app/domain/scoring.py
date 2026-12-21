from collections import defaultdict
from statistics import mean

SUBJECTS: tuple[str, ...] = ("Excel", "SQL", "Python", "Data Fundamentals")

# Single source of truth: which mentor slot owns which subjects for an intern.
MENTOR_SLOT_SUBJECTS: dict[str, tuple[str, ...]] = {
    "primary": ("Excel", "SQL"),
    "secondary": ("Python", "Data Fundamentals"),
}

DEFAULT_SCORE_WEIGHTS: dict[str, float] = {
    "Excel": 0.20,
    "SQL": 0.30,
    "Python": 0.30,
    "Data Fundamentals": 0.20,
}


def get_subject_slot(subject: str) -> str | None:
    """Return 'primary' or 'secondary' for a subject, or None if unmapped."""
    for slot, subjects in MENTOR_SLOT_SUBJECTS.items():
        if subject in subjects:
            return slot
    return None


def get_editable_subjects_for_user(
    user_role: str,
    user_id: int,
    intern_mentor_id: int | None,
    intern_second_mentor_id: int | None,
) -> tuple[str, ...]:
    """Return the subjects a given user may edit for a specific intern."""
    if user_role in ("head", "manager"):
        return SUBJECTS
    if user_role == "mentor":
        editable: list[str] = []
        if intern_mentor_id == user_id:
            editable.extend(MENTOR_SLOT_SUBJECTS["primary"])
        if intern_second_mentor_id == user_id:
            editable.extend(MENTOR_SLOT_SUBJECTS["secondary"])
        return tuple(editable)
    return ()


def validate_score_value(score: int, max_score: int = 5) -> int:
    """Ensure every score is an integer from 0 to max_score inclusive."""
    if not isinstance(score, int) or isinstance(score, bool) or score < 0 or score > max_score:
        raise ValueError(
            f"Score must be an integer between 0 and {max_score}, got {score!r}"
        )
    return score


def compute_weighted_total(
    subject_summaries: list[dict],
    subject_weights: dict[str, float] | None = None,
) -> float | None:
    """Compute weighted score total across assessed subjects on the 0..5 scale."""
    weights = subject_weights or DEFAULT_SCORE_WEIGHTS
    weighted_sum = 0.0
    weight_sum = 0.0
    for s in subject_summaries:
        eff = s.get("effective_score")
        w = float(weights.get(s["subject"], 1.0))
        if eff is not None and w > 0:
            weighted_sum += float(eff) * w
            weight_sum += w
    if weight_sum <= 0:
        return None
    return round(weighted_sum / weight_sum, 2)


def compute_intern_score_summary(
    intern_id: int,
    intern_name: str,
    subtopics: list[dict],
    latest_subtopic_scores: dict[int, dict],
    latest_subject_scores: dict[str, dict],
) -> dict:
    """Compute topic-wise, subject-wise, and overall performance averages for one intern.

    IMPORTANT: Missing assessments are excluded from averages and are NEVER treated as zero.
    """
    active_subtopics = [s for s in subtopics if s.get("is_active", True)]

    topic_buckets: dict[tuple[str, str], list[float]] = defaultdict(list)
    subject_buckets: dict[str, list[float]] = defaultdict(list)
    all_scored_subtopic_values: list[float] = []

    subtopic_rows: list[dict] = []
    for st in active_subtopics:
        entry = latest_subtopic_scores.get(st["id"])
        score_val = entry["score"] if entry else None
        max_val = entry.get("max_score", 5) if entry else 5
        normalized_5 = (score_val / max_val) * 5.0 if (score_val is not None and max_val > 0) else None
        if normalized_5 is not None:
            topic_buckets[(st["subject"], st["topic"])].append(normalized_5)
            subject_buckets[st["subject"]].append(normalized_5)
            all_scored_subtopic_values.append(normalized_5)
        subtopic_rows.append(
            {
                "subtopic_id": st["id"],
                "subject": st["subject"],
                "topic": st["topic"],
                "name": st["name"],
                "score": score_val,
                "max_score": max_val,
                "assessment_date": entry.get("assessment_date") if entry else None,
                "comment": entry["comment"] if entry else "",
                "mentor_id": entry["mentor_id"] if entry else None,
                "saved_by": entry.get("saved_by") if entry else None,
                "saved_by_name": entry.get("saved_by_name") if entry else None,
                "scored_at": entry["scored_at"] if entry else None,
                "updated_at": entry.get("updated_at") if entry else None,
            }
        )

    topic_averages = [
        {
            "subject": subject,
            "topic": topic,
            "average": round(mean(scores), 2),
            "scored_count": len(scores),
        }
        for (subject, topic), scores in topic_buckets.items()
    ]

    subject_summaries = []
    assessed_subject_scores: list[float] = []
    for subject in SUBJECTS:
        subtopic_vals = subject_buckets.get(subject, [])
        subtopic_avg = round(mean(subtopic_vals), 2) if subtopic_vals else None
        overall_entry = latest_subject_scores.get(subject)
        overall_val = overall_entry["score"] if overall_entry else None
        # Subject score = average of scored subtopics for that subject; fallback to explicit rating if no subtopics scored
        effective_subj_score = (
            subtopic_avg
            if subtopic_avg is not None
            else (round(float(overall_val), 2) if overall_val is not None else None)
        )
        if effective_subj_score is not None:
            assessed_subject_scores.append(effective_subj_score)

        subject_summaries.append(
            {
                "subject": subject,
                "subtopic_average": subtopic_avg,
                "scored_subtopics": len(subtopic_vals),
                "overall_rating": overall_val,
                "effective_score": effective_subj_score,
                "comment": overall_entry["comment"] if overall_entry else "",
                "mentor_id": overall_entry["mentor_id"] if overall_entry else None,
                "saved_by": overall_entry.get("saved_by") if overall_entry else None,
                "saved_by_name": overall_entry.get("saved_by_name") if overall_entry else None,
                "scored_at": overall_entry["scored_at"] if overall_entry else None,
                "updated_at": overall_entry.get("updated_at") if overall_entry else None,
            }
        )

    # Average ONLY over assessed subjects so missing subjects NEVER become zero!
    overall_average = (
        round(mean(assessed_subject_scores), 2) if assessed_subject_scores else None
    )
    subtopic_average = (
        round(mean(all_scored_subtopic_values), 2) if all_scored_subtopic_values else None
    )

    improvement_areas = [
        f"{r['subject']} · {r['name']} ({r['score']}/{r['max_score']})"
        for r in subtopic_rows
        if r["score"] is not None and (r["score"] / max(1, r["max_score"])) <= 0.5
    ]

    return {
        "intern_id": intern_id,
        "intern_name": intern_name,
        "overall_average": overall_average,
        "subtopic_average": subtopic_average,
        "rated_subjects_count": len(assessed_subject_scores),
        "scored_subtopics_count": len(all_scored_subtopic_values),
        "subject_summaries": subject_summaries,
        "topic_averages": topic_averages,
        "subtopic_scores": subtopic_rows,
        "improvement_areas": improvement_areas,
    }


def rank_interns(summaries: list[dict]) -> list[dict]:
    """Rank interns by overall_average (desc), breaking ties with subtopic_average (desc)."""
    sorted_items = sorted(
        summaries,
        key=lambda s: (
            s["overall_average"] is not None,
            s["overall_average"] if s["overall_average"] is not None else -1.0,
            s["subtopic_average"] if s["subtopic_average"] is not None else -1.0,
            s["intern_name"].lower(),
        ),
        reverse=True,
    )

    ranked: list[dict] = []
    prev_key: tuple[float, float] | None = None
    current_rank = 0
    for idx, item in enumerate(sorted_items, start=1):
        if item["overall_average"] is None and item["subtopic_average"] is None:
            ranked.append({**item, "rank": None})
            continue
        score_key = (
            item["overall_average"] if item["overall_average"] is not None else -1.0,
            item["subtopic_average"] if item["subtopic_average"] is not None else -1.0,
        )
        if score_key != prev_key:
            current_rank = idx
            prev_key = score_key
        ranked.append({**item, "rank": current_rank})

    return ranked


DEFAULT_ROLE_FIT_WEIGHTS: dict[str, dict[str, float]] = {
    "Data Engineering": {"Excel": 0.05, "SQL": 0.45, "Python": 0.30, "Data Fundamentals": 0.20},
    "Power BI": {"Excel": 0.45, "SQL": 0.30, "Python": 0.05, "Data Fundamentals": 0.20},
    "Data Science": {"Excel": 0.10, "SQL": 0.25, "Python": 0.45, "Data Fundamentals": 0.20},
}


def recommend_role_suitability(
    summary: dict,
    history_entries: list[dict] | None = None,
    role_weights: dict[str, dict[str, float]] | None = None,
) -> dict:
    """Provide explainable department suitability recommendation from verified subject/topic scores.

    Candidate roles default to Data Engineering, Power BI, Data Science and are configurable via app_settings.
    """
    subj_map = {s["subject"]: s for s in summary.get("subject_summaries", [])}
    excel = subj_map.get("Excel", {}).get("effective_score")
    sql = subj_map.get("SQL", {}).get("effective_score")
    python = subj_map.get("Python", {}).get("effective_score")
    fundamentals = subj_map.get("Data Fundamentals", {}).get("effective_score")

    assessed_count = sum(1 for v in (excel, sql, python, fundamentals) if v is not None)
    if assessed_count < 2:
        return {
            "intern_id": summary["intern_id"],
            "intern_name": summary["intern_name"],
            "suggested_role": None,
            "confidence": "insufficient_data",
            "evidence": {
                "Excel": excel,
                "SQL": sql,
                "Python": python,
                "Data Fundamentals": fundamentals,
                "overall_average": summary.get("overall_average"),
            },
            "strengths": [],
            "improvement_areas": summary.get("improvement_areas", []),
            "explanation": (
                "Insufficient assessment data to make a reliable department recommendation "
                "(at least two assessed subjects among Excel, SQL, Python, and Data Fundamentals are required)."
            ),
        }

    vals = {
        "Excel": excel or 0.0,
        "SQL": sql or 0.0,
        "Python": python or 0.0,
        "Data Fundamentals": fundamentals or 0.0,
    }

    mapping = role_weights or DEFAULT_ROLE_FIT_WEIGHTS
    role_scores: dict[str, float] = {}
    for role_name, rw in mapping.items():
        w_sum = 0.0
        weighted = 0.0
        for subj_name in SUBJECTS:
            w = float(rw.get(subj_name, 0.0))
            if w > 0:
                weighted += w * vals[subj_name]
                w_sum += w
        if w_sum > 0:
            role_scores[role_name] = round(weighted / w_sum, 2)
    if not role_scores:
        role_scores = {
            "Data Engineering": round((0.45 * vals["SQL"]) + (0.30 * vals["Python"]) + (0.20 * vals["Data Fundamentals"]) + (0.05 * vals["Excel"]), 2),
        }
    best_role = max(role_scores.items(), key=lambda x: x[1])[0]

    strengths = [
        f"{subj} ({score}/5)"
        for subj, score in (
            ("Excel", excel),
            ("SQL", sql),
            ("Python", python),
            ("Data Fundamentals", fundamentals),
        )
        if score is not None and score >= 3.5
    ]

    confidence = "high" if assessed_count >= 3 and summary.get("scored_subtopics_count", 0) >= 3 else "moderate"

    return {
        "intern_id": summary["intern_id"],
        "intern_name": summary["intern_name"],
        "suggested_role": best_role,
        "role_fit_scores": role_scores,
        "confidence": confidence,
        "evidence": {
            "Excel": excel,
            "SQL": sql,
            "Python": python,
            "Data Fundamentals": fundamentals,
            "overall_average": summary.get("overall_average"),
        },
        "strengths": strengths,
        "improvement_areas": summary.get("improvement_areas", []),
        "explanation": (
            f"Recommended for {best_role} based on Excel {excel}, SQL {sql}, Python {python}, "
            f"Data Fundamentals {fundamentals}. Advisory only. The Manager decides."
        ),
    }


def detect_early_warnings(
    interns: list[dict],
    subject_score_history: dict[int, dict[str, list[dict]]],
    latest_subtopic_scores_by_intern: dict[int, list[dict]],
    leave_days_by_intern: dict[int, float],
) -> list[dict]:
    """Identify early-warning flags across scores, weak topics, and high leave."""
    leave_values = [v for v in leave_days_by_intern.values() if v > 0]
    avg_leave = mean(leave_values) if leave_values else 0.0
    high_leave_threshold = max(4.0, round(avg_leave * 1.75, 1)) if avg_leave > 0 else 4.0

    flags: list[dict] = []
    for intern in interns:
        iid = intern["id"]
        name = intern["name"]
        reasons: list[str] = []

        subj_hist = subject_score_history.get(iid, {})
        for subject, entries in subj_hist.items():
            if len(entries) >= 2:
                prev_score = entries[-2]["score"]
                last_score = entries[-1]["score"]
                if last_score < prev_score:
                    reasons.append(
                        f"{subject} overall score dropped from {prev_score} to {last_score}"
                    )
                elif last_score == prev_score and last_score <= 2:
                    reasons.append(
                        f"{subject} overall score remained flat and low at {last_score}/5"
                    )
            elif len(entries) == 1 and entries[0]["score"] <= 2:
                reasons.append(f"{subject} overall score is low ({entries[0]['score']}/5)")

        weak_subtopics: list[str] = []
        mentors_flagging: set[int] = set()
        for entry in latest_subtopic_scores_by_intern.get(iid, []):
            if entry["score"] is not None and entry["score"] <= 2:
                weak_subtopics.append(
                    f"{entry['subject']} - {entry['name']} ({entry['score']}/5)"
                )
                if entry.get("mentor_id") is not None:
                    mentors_flagging.add(entry["mentor_id"])
        if weak_subtopics:
            sample = ", ".join(weak_subtopics[:4])
            extra = f" (+{len(weak_subtopics) - 4} more)" if len(weak_subtopics) > 4 else ""
            reasons.append(f"Weak subtopics: {sample}{extra}")

        total_leave = leave_days_by_intern.get(iid, 0.0)
        if total_leave >= high_leave_threshold:
            reasons.append(
                f"High leave total ({total_leave} days; alert threshold {high_leave_threshold})"
            )

        if reasons:
            severity = "high" if len(reasons) >= 2 or len(mentors_flagging) >= 2 else "medium"
            flags.append(
                {
                    "intern_id": iid,
                    "intern_name": name,
                    "severity": severity,
                    "reasons": reasons,
                    "leave_days": total_leave,
                }
            )

    return sorted(flags, key=lambda f: (f["severity"] != "high", f["intern_name"].lower()))
