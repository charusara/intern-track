from collections import Counter, defaultdict
from datetime import datetime, timezone
from statistics import mean

from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import today_in_tz
from app.domain.leave import (
    VALID_LEAVE_TYPES,
    compute_intern_attendance_stats,
    normalize_leave_type,
)
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.leave_repo import LeaveRepository, WfhRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.repositories.rotation_repo import RotationRepository
from app.repositories.scoring_repo import ScoringRepository
from app.repositories.user_repo import UserRepository
from app.services.access_control import (
    get_assigned_intern_ids_for_mentor,
    get_permitted_intern_ids,
    is_head_or_manager,
)
from app.services.scoring_service import compute_cohort_score_aggregates


def get_dashboard_summary(db: Session, *, user: User) -> dict:
    intern_repo = InternRepository(db)
    user_repo = UserRepository(db)
    lc_repo = LifecycleRepository(db)
    scoring_repo = ScoringRepository(db)
    leave_repo = LeaveRepository(db)
    wfh_repo = WfhRepository(db)

    all_interns = intern_repo.list_interns(include_inactive=True)
    permitted_ids = get_permitted_intern_ids(db, user)
    scoped_interns = (
        [i for i in all_interns if i.id in permitted_ids]
        if permitted_ids is not None
        else all_interns
    )

    status_counts = Counter(i.status for i in scoped_interns)

    users = user_repo.list_users(include_inactive=True)
    active_mentors = [u for u in users if u.role == "mentor" and u.is_active]
    active_mentor_ids = {m.id for m in active_mentors}

    assigned_mentor_set: set[int] = set()
    for i in all_interns:
        if i.mentor_id in active_mentor_ids:
            assigned_mentor_set.add(i.mentor_id)
        if i.second_mentor_id in active_mentor_ids:
            assigned_mentor_set.add(i.second_mentor_id)

    # ONE shared aggregation pipeline for dashboard, ranking, intern detail & mentor insights
    scoreable_interns = [i for i in scoped_interns if i.status != "upcoming"]
    agg = compute_cohort_score_aggregates(
        db, interns=scoreable_interns, requesting_user=user
    )
    summaries_by_intern = agg["summaries_by_intern"]
    overall_performance_score = agg["overall_performance_score"]
    subject_highlights = agg["subject_highlights"]
    mentor_filter = agg["mentor_filter"]

    intern_code_map = {i.id: i.intern_code for i in scoped_interns}

    top_performers: list[dict] = []
    if user.role != "intern":
        for r in agg["ranked"][:5]:
            if r["overall_average"] is None and r["subtopic_average"] is None:
                continue
            top_performers.append(
                {
                    "rank": r["rank"],
                    "intern_id": r["intern_id"],
                    "intern_code": intern_code_map.get(r["intern_id"]),
                    "intern_name": r["intern_name"],
                    "overall_average": r["overall_average"],
                    "subtopic_average": r["subtopic_average"],
                }
            )

    # Score Distribution histogram (<2, 2-3, 3-4, 4-5)
    bands = {"<2": 0, "2-3": 0, "3-4": 0, "4-5": 0}
    for s in summaries_by_intern.values():
        avg = s["overall_average"]
        if avg is None:
            continue
        if avg < 2:
            bands["<2"] += 1
        elif avg < 3:
            bands["2-3"] += 1
        elif avg < 4:
            bands["3-4"] += 1
        else:
            bands["4-5"] += 1
    score_distribution = [{"band": k, "count": v} for k, v in bands.items()]

    # Performance trends grouped by MONTH (YYYY-MM -> e.g. "Dec 2026")
    scoped_id_set = {i.id for i in scoped_interns}
    trend_buckets: dict[str, list[float]] = defaultdict(list)
    for row in scoring_repo.list_subject_scores(mentor_id=mentor_filter):
        if row.intern_id not in scoped_id_set:
            continue
        max_s = row.max_score or 5
        if max_s <= 0:
            continue
        dt = row.assessment_date if row.assessment_date else row.scored_at.date()
        month_key = dt.strftime("%Y-%m")
        trend_buckets[month_key].append((row.score / max_s) * 5.0)
    for row in scoring_repo.list_subtopic_scores(mentor_id=mentor_filter):
        if row.intern_id not in scoped_id_set:
            continue
        max_s = row.max_score or 5
        if max_s <= 0:
            continue
        dt = row.assessment_date if row.assessment_date else row.scored_at.date()
        month_key = dt.strftime("%Y-%m")
        trend_buckets[month_key].append((row.score / max_s) * 5.0)

    performance_trends = []
    for month_key, vals in sorted(trend_buckets.items())[-12:]:
        dt_label = datetime.strptime(month_key + "-01", "%Y-%m-%d").strftime("%b %Y")
        performance_trends.append(
            {
                "label": dt_label,
                "average_score": round(mean(vals), 2),
                "entries_count": len(vals),
            }
        )

    score_change_vs_last_month = None
    if len(performance_trends) >= 2:
        score_change_vs_last_month = round(
            performance_trends[-1]["average_score"] - performance_trends[-2]["average_score"],
            2,
        )

    # Attendance rate %, Lowest-10 attendance, Leave days by type, At-Risk count
    all_att = intern_repo.list_attendance()
    all_leave = leave_repo.list_records()
    all_wfh = wfh_repo.list_records()

    att_by_intern = defaultdict(list)
    for r in all_att:
        att_by_intern[r.intern_id].append(r)
    leave_by_intern = defaultdict(list)
    for r in all_leave:
        leave_by_intern[r.intern_id].append(r)
    wfh_by_intern = defaultdict(list)
    for r in all_wfh:
        wfh_by_intern[r.intern_id].append(r)

    att_rows: list[dict] = []
    att_pcts: list[float] = []
    att_by_id: dict[int, float | None] = {}
    for intern in scoped_interns:
        stats = compute_intern_attendance_stats(
            att_by_intern[intern.id],
            leave_by_intern[intern.id],
            wfh_by_intern[intern.id],
        )
        pct = stats["attendance_percentage"]
        att_by_id[intern.id] = pct
        if pct is not None:
            att_pcts.append(pct)
            att_rows.append(
                {
                    "intern_id": intern.id,
                    "intern_name": intern.name,
                    "attendance_percentage": pct,
                }
            )

    attendance_rate = round(mean(att_pcts), 1) if att_pcts else None
    att_rows.sort(key=lambda x: (x["attendance_percentage"], x["intern_name"].lower()))
    lowest_attendance = att_rows[:10]

    leave_type_totals: dict[str, float] = {
        lt: 0.0 for lt in ("sick", "casual", "planned", "college", "other")
    }
    for lr in all_leave:
        if lr.intern_id not in scoped_id_set:
            continue
        lt = lr.leave_type if lr.leave_type in VALID_LEAVE_TYPES else normalize_leave_type(lr.category)
        leave_type_totals[lt] = round(leave_type_totals[lt] + float(lr.days), 2)
    leave_by_type = [
        {"type": k.title(), "key": k, "days": v}
        for k, v in leave_type_totals.items()
        if v > 0
    ]

    at_risk_count = 0
    for intern in scoped_interns:
        if intern.status in {"withdrawn", "terminated", "completed"}:
            continue
        is_on_hold = intern.status == "on_hold"
        avg_score = summaries_by_intern.get(intern.id, {}).get("overall_average")
        low_score = avg_score is not None and avg_score < 2.5
        att_pct = att_by_id.get(intern.id)
        low_att = att_pct is not None and att_pct < 75.0
        if is_on_hold or low_score or low_att:
            at_risk_count += 1

    # Department split (after 3 months)
    dept_counts = Counter(
        i.department_allocation for i in scoped_interns if i.department_allocation
    )
    department_split = [
        {"department": dept, "count": cnt}
        for dept, cnt in dept_counts.items()
    ]

    # Upcoming completions
    today = today_in_tz(settings.app_timezone)
    upcoming_completions = []
    for intern in scoped_interns:
        if intern.status != "active" or intern.end_date is None:
            continue
        days_left = (intern.end_date - today).days
        if days_left >= -7:
            upcoming_completions.append(
                {
                    "intern_id": intern.id,
                    "intern_code": intern.intern_code,
                    "intern_name": intern.name,
                    "end_date": intern.end_date.isoformat(),
                    "days_left": days_left,
                }
            )
    upcoming_completions.sort(key=lambda x: (x["days_left"], x["intern_name"].lower()))
    upcoming_completions = upcoming_completions[:6]

    # Mentor insights using the exact same summaries_by_intern
    mentor_insights: list[dict] = []
    if is_head_or_manager(user):
        target_mentors = active_mentors
    elif user.role == "mentor":
        target_mentors = [m for m in active_mentors if m.id == user.id]
    else:
        target_mentors = []

    for m in target_mentors:
        m_intern_ids = get_assigned_intern_ids_for_mentor(db, m.id)
        if permitted_ids is not None:
            m_intern_ids = m_intern_ids & permitted_ids
        m_scores = [
            summaries_by_intern[iid]["overall_average"]
            for iid in m_intern_ids
            if iid in summaries_by_intern
            and summaries_by_intern[iid]["overall_average"] is not None
        ]
        mentor_insights.append(
            {
                "mentor_id": m.id,
                "mentor_name": m.name,
                "assigned_interns_count": len(m_intern_ids),
                "assessed_interns_count": len(m_scores),
                "average_intern_score": round(mean(m_scores), 2) if m_scores else None,
            }
        )
    mentor_insights.sort(
        key=lambda x: (x["average_intern_score"] is not None, x["average_intern_score"] or -1.0),
        reverse=True,
    )

    unread_notifications = len(
        lc_repo.list_notifications(user_id=user.id, unread_only=True, limit=100)
    )

    return {
        "total_interns": len(scoped_interns),
        "active_interns": status_counts.get("active", 0),
        "upcoming_interns": status_counts.get("upcoming", 0),
        "completed_interns": status_counts.get("completed", 0),
        "on_hold_interns": status_counts.get("on_hold", 0),
        "withdrawn_interns": status_counts.get("withdrawn", 0),
        "terminated_interns": status_counts.get("terminated", 0),
        "assigned_mentors": len(assigned_mentor_set),
        "total_mentors": len(active_mentors),
        "overall_performance_score": overall_performance_score,
        "score_change_vs_last_month": score_change_vs_last_month,
        "attendance_rate": attendance_rate,
        "at_risk_count": at_risk_count,
        "top_performers": top_performers,
        "subject_highlights": subject_highlights,
        "performance_trends": performance_trends,
        "mentor_insights": mentor_insights,
        "score_distribution": score_distribution,
        "lowest_attendance": lowest_attendance,
        "leave_by_type": leave_by_type,
        "department_split": department_split,
        "upcoming_completions": upcoming_completions,
        "unread_notifications_count": unread_notifications,
        "generated_at": datetime.now(timezone.utc),
    }


def get_programme_structure(db: Session, *, user: User, phase: int = 1) -> dict:
    """Return RBAC-scoped hierarchy (Heads/Managers -> Mentors -> Interns) for the given phase."""
    user_repo = UserRepository(db)
    intern_repo = InternRepository(db)
    rot_repo = RotationRepository(db)

    all_users = user_repo.list_users(include_inactive=False)
    leaders = [
        {"id": u.id, "name": u.name, "role": u.role}
        for u in all_users
        if u.role in {"head", "manager"}
    ]
    mentors = [u for u in all_users if u.role == "mentor"]

    all_interns = intern_repo.list_interns(include_inactive=False)
    permitted = get_permitted_intern_ids(db, user)
    if permitted is not None:
        all_interns = [i for i in all_interns if i.id in permitted]

    # Resolve phase assignments from latest confirmed rotation batch per cohort for that phase
    phase_batches = [b for b in rot_repo.list_batches() if b.phase == phase]
    phase_assign_by_intern: dict[int, int] = {}
    for b in reversed(phase_batches):  # oldest -> newest so latest wins
        for a in b.assignments:
            phase_assign_by_intern[a.intern_id] = a.mentor_id

    if user.role == "mentor":
        visible_mentors = [m for m in mentors if m.id == user.id]
    elif user.role == "intern":
        own_mids = set()
        for i in all_interns:
            m_id = phase_assign_by_intern.get(i.id) or (i.mentor_id if phase == 1 else i.second_mentor_id or i.mentor_id)
            if m_id:
                own_mids.add(m_id)
        visible_mentors = [m for m in mentors if m.id in own_mids]
    else:
        visible_mentors = mentors

    mentor_nodes = []
    assigned_interns_seen = set()
    for m in visible_mentors:
        m_interns = []
        for i in all_interns:
            if i.id in phase_assign_by_intern:
                is_match = phase_assign_by_intern[i.id] == m.id
            elif phase == 1:
                is_match = i.mentor_id == m.id
            else:
                is_match = i.second_mentor_id == m.id
            if is_match:
                assigned_interns_seen.add(i.id)
                m_interns.append(
                    {
                        "id": i.id,
                        "intern_code": i.intern_code,
                        "name": i.name,
                        "status": i.status,
                    }
                )
        mentor_nodes.append(
            {
                "id": m.id,
                "name": m.name,
                "interns": m_interns,
            }
        )

    unassigned = [
        {"id": i.id, "intern_code": i.intern_code, "name": i.name, "status": i.status}
        for i in all_interns
        if i.id not in assigned_interns_seen
    ] if is_head_or_manager(user) else []

    return {
        "phase": phase,
        "leaders": leaders if user.role != "mentor" else [],
        "mentors": mentor_nodes,
        "unassigned": unassigned,
    }
