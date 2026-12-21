from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import settings
from app.domain.dates import compute_week_working_dates, get_public_holidays, today_in_tz
from app.domain.leave import compute_intern_period_leave_wfh_summary
from app.domain.lifecycle import is_exited_status, validate_status
from app.models.curriculum import LearningWeek
from app.models.email_schedule import EmailSchedule
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.leave_repo import LeaveRepository, WfhRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.repositories.rotation_repo import RotationRepository
from app.repositories.scoring_repo import ScoringRepository
from app.repositories.user_repo import UserRepository
from app.services.access_control import (
    get_permitted_intern_ids,
    is_head_or_manager,
)
from app.services.scoring_service import compute_cohort_score_aggregates


def _format_range(start_d, end_d) -> str:
    if start_d.month == end_d.month:
        return f"{start_d.strftime('%d')}–{end_d.strftime('%d %b')}"
    return f"{start_d.strftime('%d %b')}–{end_d.strftime('%d %b')}"


def _top_n_attendance_with_ties(rows: list[dict], limit: int = 5) -> list[dict]:
    """Return top N active interns ranked by highest attendance percentage, ties by name."""
    if not rows:
        return []
    ordered = sorted(rows, key=lambda r: (-r["attendance_pct"], r["intern_name"].lower()))
    cutoff = ordered[min(limit - 1, len(ordered) - 1)]["attendance_pct"]
    return [r for r in ordered if r["attendance_pct"] >= cutoff]


def _top_n_with_ties(rows: list[dict], limit: int = 5) -> list[dict]:
    """Return top N interns by non-zero days, including anyone tied at the Nth-place value."""
    non_zero = [r for r in rows if r["days"] > 0]
    if not non_zero:
        return []
    non_zero.sort(key=lambda r: (-r["days"], r["intern_name"].lower()))
    cutoff = non_zero[min(limit - 1, len(non_zero) - 1)]["days"]
    return [r for r in non_zero if r["days"] >= cutoff]


def get_dashboard_summary(
    db: Session,
    *,
    user: User,
    batch_id: int | None = None,
) -> dict:
    intern_repo = InternRepository(db)
    user_repo = UserRepository(db)
    lc_repo = LifecycleRepository(db)
    scoring_repo = ScoringRepository(db)
    leave_repo = LeaveRepository(db)
    wfh_repo = WfhRepository(db)

    today = today_in_tz(settings.app_timezone)
    batches = intern_repo.list_batches(include_inactive=True)
    selected_batch = None
    if batch_id is not None and batch_id > 0:
        selected_batch = intern_repo.get_batch_by_id(batch_id)
    elif batch_id is None and batches:
        selected_batch = next((b for b in batches if getattr(b, "is_current", False)), None) or next(
            (b for b in batches if b.is_active), batches[-1]
        )

    all_interns = intern_repo.list_interns(include_inactive=True)
    permitted_ids = get_permitted_intern_ids(db, user)
    scoped_interns = (
        [i for i in all_interns if i.id in permitted_ids]
        if permitted_ids is not None
        else all_interns
    )
    if selected_batch is not None:
        scoped_interns = [i for i in scoped_interns if i.batch_id == selected_batch.id]

    status_counts: Counter[str] = Counter()
    for i in scoped_interns:
        try:
            canon = validate_status(i.status)
        except ValueError:
            canon = i.status
        status_counts[canon] += 1

    users = user_repo.list_users(include_inactive=True)
    active_mentors = [u for u in users if u.role == "mentor" and u.is_active]

    if selected_batch is not None:
        batch_mentor_ids = set(intern_repo.get_batch_mentor_ids(selected_batch.id))
        if batch_mentor_ids:
            batch_mentors = [m for m in active_mentors if m.id in batch_mentor_ids]
        else:
            assigned_ids = {
                mid
                for i in scoped_interns
                for mid in (i.mentor_id, i.second_mentor_id)
                if mid is not None
            }
            batch_mentors = (
                [m for m in active_mentors if m.id in assigned_ids]
                if assigned_ids
                else active_mentors
            )
    else:
        batch_mentors = active_mentors

    active_programme_interns = [i for i in scoped_interns if not is_exited_status(i.status)]

    # Top 5 by average score: strictly visible to Head & Manager only (exited interns excluded)
    top_performers: list[dict] = []
    intern_code_map = {i.id: i.intern_code for i in active_programme_interns}
    if is_head_or_manager(user):
        agg = compute_cohort_score_aggregates(
            db, interns=active_programme_interns, requesting_user=user
        )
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

    # Mentors summary table: mentor name, current interns, scores pending
    all_subj_scores = scoring_repo.list_subject_scores()
    all_subtopic_scores = scoring_repo.list_subtopic_scores()
    scored_pairs: set[tuple[int, int]] = {
        (r.mentor_id, r.intern_id) for r in all_subj_scores
    } | {(r.mentor_id, r.intern_id) for r in all_subtopic_scores}

    target_mentors = (
        [m for m in batch_mentors if m.id == user.id]
        if user.role == "mentor"
        else batch_mentors
    )
    mentors_summary: list[dict] = []
    for m in target_mentors:
        current_mentees = [
            i
            for i in scoped_interns
            if i.status in {"selected", "active"}
            and (i.mentor_id == m.id or i.second_mentor_id == m.id)
        ]
        pending = sum(1 for i in current_mentees if (m.id, i.id) not in scored_pairs)
        mentors_summary.append(
            {
                "mentor_id": m.id,
                "mentor_name": m.name,
                "current_interns_count": len(current_mentees),
                "scores_pending": pending,
            }
        )
    mentors_summary.sort(key=lambda r: r["mentor_name"].lower())

    # Attendance counts today & Top 5 Leave / Top 5 WFH (exited interns excluded; handles ties)
    scoped_ids = {i.id for i in active_programme_interns}
    all_leave = [r for r in leave_repo.list_records() if r.intern_id in scoped_ids]
    all_wfh = [r for r in wfh_repo.list_records() if r.intern_id in scoped_ids]

    today_leave_interns = {r.intern_id for r in all_leave if r.date == today}
    today_wfh_interns = {r.intern_id for r in all_wfh if r.date == today}

    leave_by_intern: dict[int, list] = defaultdict(list)
    for lr in all_leave:
        leave_by_intern[lr.intern_id].append(lr)

    wfh_days_by_intern: dict[int, float] = defaultdict(float)
    wfh_by_intern: dict[int, list] = defaultdict(list)
    for wr in all_wfh:
        wfh_days_by_intern[wr.intern_id] = round(wfh_days_by_intern[wr.intern_id] + 1.0, 2)
        wfh_by_intern[wr.intern_id].append(wr)

    holiday_dates = set(get_public_holidays(today.year).keys())
    attendance_rows: list[dict] = []
    for i in active_programme_interns:
        eff_end = min(today, i.end_date) if i.end_date else today
        if eff_end < i.start_date:
            continue
        years_holidays = holiday_dates | set(get_public_holidays(i.start_date.year).keys())
        period_stats = compute_intern_period_leave_wfh_summary(
            start_date=i.start_date,
            as_of_date=eff_end,
            fixed_holidays=years_holidays,
            leave_records=leave_by_intern.get(i.id, []),
            wfh_records=wfh_by_intern.get(i.id, []),
        )
        if period_stats["working_days_elapsed"] <= 0:
            continue
        attendance_pct = round(max(0.0, 100.0 - float(period_stats["leave_pct"])), 1)
        attendance_rows.append(
            {
                "intern_id": i.id,
                "intern_code": i.intern_code,
                "intern_name": i.name,
                "days": period_stats["leave_days"],
                "attendance_pct": attendance_pct,
            }
        )

    wfh_rows = [
        {
            "intern_id": i.id,
            "intern_code": i.intern_code,
            "intern_name": i.name,
            "days": wfh_days_by_intern.get(i.id, 0.0),
        }
        for i in active_programme_interns
    ]

    # Program progress: 26-week schedule anchored on selected batch start date
    learning_weeks = {
        w.week_number: w
        for w in db.scalars(
            select(LearningWeek)
            .options(selectinload(LearningWeek.topics))
            .order_by(LearningWeek.week_number.asc())
        ).all()
    }
    anchor_date = selected_batch.start_date if selected_batch is not None else today
    total_weeks = 26
    weeks_schedule: list[dict] = []
    completed_weeks: list[dict] = []
    current_week_num: int | None = None
    this_week_range = ""
    this_week_topics: list[str] = []

    for wk_no in range(1, total_weeks + 1):
        cal = compute_week_working_dates(anchor_date, wk_no)
        wk_start = cal["week_start_date"]
        wk_end = cal["week_end_date"]
        date_range = _format_range(wk_start, wk_end)
        lw = learning_weeks.get(wk_no)
        has_content = lw is not None and len(lw.topics) > 0
        title = lw.title if lw is not None else "No content"

        if wk_end < today:
            wk_status = "Completed"
        elif wk_start <= today <= wk_end:
            wk_status = "This week"
        else:
            wk_status = "Upcoming"

        item = {
            "week_number": wk_no,
            "title": title,
            "date_range": date_range,
            "start_date": wk_start.isoformat(),
            "end_date": wk_end.isoformat(),
            "status": wk_status,
            "has_content": has_content,
            "topics_count": len(lw.topics) if lw is not None else 0,
        }
        weeks_schedule.append(item)
        if wk_status == "Completed":
            completed_weeks.append(item)
        elif wk_status == "This week":
            current_week_num = wk_no
            this_week_range = date_range
            if lw is not None:
                this_week_topics = [t.topic_name for t in lw.topics]

    if current_week_num is None and weeks_schedule:
        # Before batch start -> point to Week 1; after completion -> point to Week 26
        first_wk = weeks_schedule[0]
        last_wk = weeks_schedule[-1]
        if today < anchor_date:
            current_week_num = 1
            this_week_range = first_wk["date_range"]
            lw1 = learning_weeks.get(1)
            this_week_topics = [t.topic_name for t in lw1.topics] if lw1 else []
        else:
            current_week_num = total_weeks
            this_week_range = last_wk["date_range"]

    now_utc = datetime.now(timezone.utc)
    sched_stmt = (
        select(EmailSchedule)
        .where(EmailSchedule.status == "scheduled", EmailSchedule.scheduled_for >= now_utc)
        .order_by(EmailSchedule.scheduled_for.asc())
    )
    if selected_batch is not None:
        sched_stmt = sched_stmt.where(
            (EmailSchedule.batch_id == selected_batch.id) | (EmailSchedule.batch_id.is_(None))
        )
    next_sched = db.scalar(sched_stmt)
    if next_sched is not None and next_sched.scheduled_for is not None:
        next_email_date = next_sched.scheduled_for.astimezone(timezone(timedelta(hours=5, minutes=30))).strftime(
            "%d %b %Y, %I:%M %p IST"
        )
    else:
        upcoming_wk = next((w for w in weeks_schedule if w["status"] in {"This week", "Upcoming"}), None)
        next_email_date = upcoming_wk["start_date"] if upcoming_wk else None

    unread_notifications = len(
        lc_repo.list_notifications(user_id=user.id, unread_only=True, limit=100)
    )

    return {
        "batch_id": selected_batch.id if selected_batch else None,
        "batch_name": selected_batch.name if selected_batch else "All Batches",
        "total_interns": len(scoped_interns),
        "total_mentors": len(batch_mentors),
        "selected_interns": status_counts.get("selected", 0),
        "active_interns": status_counts.get("active", 0),
        "completed_interns": status_counts.get("completed", 0),
        "resigned_interns": status_counts.get("resigned", 0),
        "terminated_interns": status_counts.get("terminated", 0),
        "program_progress": {
            "current_week_number": current_week_num,
            "total_weeks": total_weeks,
            "this_week_range": this_week_range,
            "this_week_topics": this_week_topics,
            "completed_weeks": completed_weeks,
            "next_email_date": next_email_date,
            "today_on_leave": len(today_leave_interns),
            "today_wfh": len(today_wfh_interns),
            "weeks_schedule": weeks_schedule,
        },
        "top_performers": top_performers,
        "mentors_summary": mentors_summary,
        "top_leave_takers": _top_n_attendance_with_ties(attendance_rows, limit=5),
        "top_wfh_takers": _top_n_with_ties(wfh_rows, limit=5),
        "unread_notifications_count": unread_notifications,
        "generated_at": now_utc,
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

    phase_batches = [b for b in rot_repo.list_batches() if b.phase == phase]
    phase_assign_by_intern: dict[int, int] = {}
    for b in reversed(phase_batches):
        for a in b.assignments:
            phase_assign_by_intern[a.intern_id] = a.mentor_id

    if user.role == "mentor":
        visible_mentors = [m for m in mentors if m.id == user.id]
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
