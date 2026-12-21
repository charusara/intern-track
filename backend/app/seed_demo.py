"""Development-only synthetic sample data seeder for InternTrack.

Creates realistic fictional batches, role users (Head, Manager, Mentors, Intern), 25 interns
across selected/active/completed/resigned statuses, status history, attendance, leave/WFH
records, intern notes, mentor allocation batches, synthetic curriculum weeks, sample email
recipients, and assessment scores.
"""

import argparse
from datetime import timedelta

from sqlalchemy import delete, select

from app.config import settings
from app.database import get_session_factory
from app.domain.dates import today_in_tz
from app.models.batch import AttendanceRecord, Batch, InternNote
from app.models.email_schedule import EmailRecipient
from app.models.intern import Intern
from app.models.leave import LeaveRecord, WfhRecord
from app.models.lifecycle import (
    AuditLog,
    InternshipActivity,
    InternshipStatusHistory,
    Notification,
)
from app.models.rotation import MentorAssignment, RotationBatch
from app.models.scoring import SubjectScore, SubtopicScore
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.repositories.user_repo import UserRepository
from app.services import learning_plan_service, rotation_service, scoring_service, use_case_service
from app.services.curriculum_extractor import (
    seed_synthetic_demo_curriculum,
    seed_workbook_curriculum,
)
from app.services.seed_service import bootstrap_users_from_config, seed_default_subtopics

SYNTHETIC_NOTE = "[SYNTHETIC SAMPLE DATA]"

DEV_USERS = [
    ("admin.dev@example.com", "Dev Administrator", "head"),
    ("manager.dev@example.com", "Dev Manager", "manager"),
    ("rohan.mentor@example.com", "Rohan Verma", "mentor"),
    ("priya.mentor@example.com", "Priya Menon", "mentor"),
    ("karthik.mentor@example.com", "Karthik Rao", "mentor"),
    ("sneha.mentor@example.com", "Sneha Pillai", "mentor"),
]

# 25 realistic fictional interns across batches & statuses
SYNTHETIC_INTERNS = [
    # Batch 1 (16 active + 4 completed + 1 on_hold = 21)
    ("INT-2027-001", "Aarav Sharma", "aarav.sharma@example.com", "Data & Analytics Intern", "active", "BATCH-1", "Data Engineering", "rohan.mentor@example.com", -160, 20),
    ("INT-2027-002", "Diya Nair", "diya.nair@example.com", "Data & Analytics Intern", "active", "BATCH-1", "Power BI", "priya.mentor@example.com", -155, 25),
    ("INT-2027-003", "Ishaan Patel", "ishaan.patel@example.com", "Data & Analytics Intern", "active", "BATCH-1", "Data Engineering", "karthik.mentor@example.com", -150, 30),
    ("INT-2027-004", "Kavya Reddy", "kavya.reddy@example.com", "Data & Analytics Intern", "active", "BATCH-1", "Data Science", "sneha.mentor@example.com", -140, 40),
    ("INT-2027-005", "Vivaan Joshi", "vivaan.joshi@example.com", "Data & Analytics Intern", "active", "BATCH-1", "Power BI", "sneha.mentor@example.com", -120, 60),
    ("INT-2027-006", "Sanya Kapoor", "sanya.kapoor@example.com", "Data & Analytics Intern", "active", "BATCH-1", "Data Engineering", "rohan.mentor@example.com", -110, 70),
    ("INT-2027-007", "Aditya Kulkarni", "aditya.kulkarni@example.com", "Data & Analytics Intern", "active", "BATCH-1", None, "karthik.mentor@example.com", -105, 75),
    ("INT-2027-008", "Meera Iyer", "meera.iyer@example.com", "Data & Analytics Intern", "active", "BATCH-1", None, "priya.mentor@example.com", -95, 85),
    ("INT-2027-009", "Ritik Verma", "ritik.verma@example.com", "Data & Analytics Intern", "active", "BATCH-1", None, "karthik.mentor@example.com", -90, 90),
    ("INT-2027-010", "Tanvi Deshmukh", "tanvi.deshmukh@example.com", "Data & Analytics Intern", "active", "BATCH-1", None, "priya.mentor@example.com", -85, 95),
    ("INT-2027-011", "Karan Malhotra", "karan.malhotra@example.com", "Data & Analytics Intern", "active", "BATCH-1", "Data Science", "rohan.mentor@example.com", -75, 105),
    ("INT-2027-012", "Niharika Bose", "niharika.bose@example.com", "Data & Analytics Intern", "active", "BATCH-1", None, "sneha.mentor@example.com", -70, 110),
    ("INT-2027-013", "Pranav Menon", "pranav.menon@example.com", "Data & Analytics Intern", "active", "BATCH-2", None, "rohan.mentor@example.com", -60, 120),
    ("INT-2027-014", "Shreya Chatterjee", "shreya.chatterjee@example.com", "Data & Analytics Intern", "active", "BATCH-2", None, "karthik.mentor@example.com", -45, 135),
    ("INT-2027-015", "Siddhant Bansal", "siddhant.bansal@example.com", "Data & Analytics Intern", "active", "BATCH-2", None, "priya.mentor@example.com", -35, 145),
    ("INT-2027-016", "Anjali Krishnan", "anjali.krishnan@example.com", "Data & Analytics Intern", "active", "BATCH-2", None, "sneha.mentor@example.com", -25, 155),
    # 4 selected interns (Batch 2)
    ("INT-2027-017", "Devansh Gupta", "devansh.gupta@example.com", "Data & Analytics Intern", "selected", "BATCH-2", None, "rohan.mentor@example.com", 14, 194),
    ("INT-2027-018", "Rhea Fernandes", "rhea.fernandes@example.com", "Data & Analytics Intern", "selected", "BATCH-2", None, "priya.mentor@example.com", 21, 201),
    ("INT-2027-019", "Nikhil Sinha", "nikhil.sinha@example.com", "Data & Analytics Intern", "selected", "BATCH-2", None, "karthik.mentor@example.com", 28, 208),
    ("INT-2027-020", "Pooja Hegde", "pooja.hegde@example.com", "Data & Analytics Intern", "selected", "BATCH-2", None, "sneha.mentor@example.com", 35, 215),
    # 4 completed interns
    ("INT-2027-021", "Harshvardhan Roy", "harsh.roy@example.com", "Data & Analytics Intern", "completed", "BATCH-1", "Data Engineering", "karthik.mentor@example.com", -210, -30),
    ("INT-2027-022", "Nandita Sen", "nandita.sen@example.com", "Data & Analytics Intern", "completed", "BATCH-1", "Power BI", "sneha.mentor@example.com", -200, -20),
    ("INT-2027-023", "Yashwant Rao", "yashwant.rao@example.com", "Data & Analytics Intern", "completed", "BATCH-1", "Data Science", "rohan.mentor@example.com", -195, -15),
    ("INT-2027-024", "Aishwarya Pillai", "aishwarya.pillai@example.com", "Data & Analytics Intern", "completed", "BATCH-1", "Power BI", "priya.mentor@example.com", -190, -10),
    # 1 resigned + 1 terminated intern (Exited view samples)
    ("INT-2027-025", "Gaurav Tiwari", "gaurav.tiwari@example.com", "Data & Analytics Intern", "resigned", "BATCH-1", None, "rohan.mentor@example.com", -80, -12),
    ("INT-2027-026", "Kabir Mehta", "kabir.mehta@example.com", "Data & Analytics Intern", "terminated", "BATCH-1", None, "karthik.mentor@example.com", -65, -18),
]


def _ensure_dev_environment() -> None:
    if settings.app_env == "production":
        raise RuntimeError(
            "Refusing to run synthetic sample data seeder when APP_ENV=production."
        )


def reset_synthetic_data() -> None:
    """Safely remove ONLY synthetic '@example.com' records without touching real records."""
    _ensure_dev_environment()
    db = get_session_factory()()
    try:
        synth_intern_ids = list(
            db.scalars(select(Intern.id).where(Intern.email.like("%@example.com"))).all()
        )
        synth_user_ids = list(
            db.scalars(select(User.id).where(User.email.like("%@example.com"))).all()
        )
        if synth_intern_ids:
            db.execute(delete(AttendanceRecord).where(AttendanceRecord.intern_id.in_(synth_intern_ids)))
            db.execute(delete(InternNote).where(InternNote.intern_id.in_(synth_intern_ids)))
            db.execute(delete(SubtopicScore).where(SubtopicScore.intern_id.in_(synth_intern_ids)))
            db.execute(delete(SubjectScore).where(SubjectScore.intern_id.in_(synth_intern_ids)))
            db.execute(delete(LeaveRecord).where(LeaveRecord.intern_id.in_(synth_intern_ids)))
            db.execute(
                delete(MentorAssignment).where(MentorAssignment.intern_id.in_(synth_intern_ids))
            )
            db.execute(
                delete(InternshipStatusHistory).where(
                    InternshipStatusHistory.intern_id.in_(synth_intern_ids)
                )
            )
            db.execute(
                delete(InternshipActivity).where(
                    InternshipActivity.intern_id.in_(synth_intern_ids)
                )
            )
            db.execute(delete(Intern).where(Intern.id.in_(synth_intern_ids)))

        if synth_user_ids:
            db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(synth_user_ids)))
            db.execute(
                delete(Notification).where(Notification.message.like(f"%{SYNTHETIC_NOTE}%"))
            )
            db.execute(delete(RotationBatch).where(RotationBatch.created_by.in_(synth_user_ids)))
            db.execute(delete(User).where(User.id.in_(synth_user_ids)))

        db.commit()
        print("Synthetic @example.com sample data removed safely; real records preserved.")
    finally:
        db.close()


def run_demo_seed() -> None:
    _ensure_dev_environment()
    today = today_in_tz(settings.app_timezone)
    db = get_session_factory()()
    try:
        user_repo = UserRepository(db)
        intern_repo = InternRepository(db)
        lc_repo = LifecycleRepository(db)

        # 1. Batches (no batch code; default current 2026 Batch)
        b1_start = today - timedelta(days=56)
        b2_start = today + timedelta(days=14)
        batch_specs = [
            ("BATCH-1", "2026 Batch", 2026, b1_start, b1_start + timedelta(days=180), True),
            ("BATCH-2", "Batch 2 (2027)", 2027, b2_start, b2_start + timedelta(days=180), False),
        ]
        batch_by_code: dict[str, Batch] = {}
        for bcode, bname, byear, bs, be, is_curr in batch_specs:
            b = intern_repo.get_batch_by_name(bname)
            if b is None:
                b = intern_repo.create_batch(
                    name=bname,
                    programme_year=byear,
                    start_date=bs,
                    end_date=be,
                    is_current=is_curr,
                )
            batch_by_code[bcode] = b

        seed_default_subtopics(db)
        if seed_workbook_curriculum(db) == 0:
            seed_synthetic_demo_curriculum(
                db, batch_start_date=b1_start, programme_year=2026
            )

        # 2. Bootstrap BOOTSTRAP_USERS / INITIAL_HEAD_EMAIL + Dev Role Users
        bootstrap_users_from_config(db)
        user_by_email = {}
        init_head = settings.initial_head_email.strip().lower()
        if init_head:
            head_user = user_repo.get_by_email(init_head)
            if head_user is None:
                head_user = user_repo.create(
                    email=init_head,
                    name="Primary Intern Head",
                    role="head",
                )
            user_by_email[init_head] = head_user

        for email, name, role in DEV_USERS:
            u = user_repo.get_by_email(email)
            if u is None:
                u = user_repo.create(
                    email=email,
                    name=name,
                    role=role,
                )
            user_by_email[email] = u

        # Link batch_mentors for all batches cleanly
        dev_mentor_ids = [
            user_by_email[m_em].id
            for m_em in (
                "rohan.mentor@example.com",
                "priya.mentor@example.com",
                "karthik.mentor@example.com",
                "sneha.mentor@example.com",
            )
            if m_em in user_by_email
        ]
        for batch_obj in batch_by_code.values():
            if not intern_repo.get_batch_mentor_ids(batch_obj.id):
                intern_repo.set_batch_mentors(batch_obj.id, dev_mentor_ids)

        admin_actor = user_by_email.get(init_head) or user_by_email["admin.dev@example.com"]

        # 4. Initial Sample Email Recipients derived from bootstrapped users (no hardcoded real emails)
        for item in settings.parsed_bootstrap_users:
            r_email = item["email"]
            r_name = item["name"]
            r_type = "head" if item["role"] in {"head", "manager"} else "intern"
            if db.scalar(select(EmailRecipient).where(EmailRecipient.email == r_email)) is None:
                db.add(
                    EmailRecipient(
                        name=r_name,
                        email=r_email,
                        recipient_type=r_type,
                        is_active=True,
                    )
                )
        db.commit()

        # 5. 25 Synthetic Interns + Attendance + Notes + Status History
        created_interns: list[Intern] = []
        for idx, (
            code,
            name,
            email,
            title,
            status_val,
            batch_code,
            dept_alloc,
            mentor_email,
            start_offset,
            end_offset,
        ) in enumerate(SYNTHETIC_INTERNS):
            existing = intern_repo.get_by_email(email)
            if existing is None:
                s_date = today + timedelta(days=start_offset)
                e_date = today + timedelta(days=end_offset)
                is_exit = status_val in {"completed", "resigned", "terminated"}
                intern = intern_repo.create(
                    intern_code=code,
                    name=name,
                    email=email,
                    internship_title=title,
                    status=status_val,
                    batch_id=batch_by_code[batch_code].id,
                    department_allocation=dept_alloc,
                    mentor_id=user_by_email[mentor_email].id,
                    start_date=s_date,
                    end_date=e_date,
                    notes=f"{SYNTHETIC_NOTE} Fictional cohort record for demonstration.",
                    is_active=status_val in {"selected", "active"},
                    exit_date=e_date if is_exit else None,
                    exit_note=(
                        "Completed 6-month evaluation"
                        if status_val == "completed"
                        else (
                            "Accepted external offer"
                            if status_val == "resigned"
                            else ("Insufficient milestone attendance" if status_val == "terminated" else "")
                        )
                    ),
                )
                lc_repo.add_status_history(
                    intern_id=intern.id,
                    from_status=None,
                    to_status="selected",
                    reason="Initial cohort onboarding",
                    changed_by=admin_actor.id,
                )
                if status_val != "selected":
                    lc_repo.add_status_history(
                        intern_id=intern.id,
                        from_status="selected",
                        to_status="active",
                        reason="Started internship cohort",
                        changed_by=admin_actor.id,
                    )
                if is_exit:
                    lc_repo.add_status_history(
                        intern_id=intern.id,
                        from_status="active",
                        to_status=status_val,
                        reason=(
                            "Completed 6-month evaluation"
                            if status_val == "completed"
                            else (
                                "Accepted external offer"
                                if status_val == "resigned"
                                else "Insufficient milestone attendance"
                            )
                        ),
                        changed_by=admin_actor.id,
                    )
                # Sample attendance (5 working days)
                if status_val != "selected":
                    for d_off in range(1, 6):
                        att_day = today - timedelta(days=d_off)
                        att_st = "absent" if (idx % 7 == 0 and d_off == 3) else "present"
                        intern_repo.upsert_attendance(
                            intern_id=intern.id,
                            attendance_date=att_day,
                            status=att_st,
                            notes="" if att_st == "present" else "Sick leave",
                            recorded_by=admin_actor.id,
                        )
                    if idx % 4 == 0:
                        intern_repo.add_note(
                            intern_id=intern.id,
                            author_id=user_by_email[mentor_email].id,
                            content="Demonstrates strong analytical curiosity during weekly check-ins.",
                        )
                created_interns.append(intern)
            else:
                if existing.batch_id is None:
                    existing.batch_id = batch_by_code[batch_code].id
                    db.commit()
                created_interns.append(existing)

        # 6. Batch-wise Rotation Batches (match active overlapping interns cleanly for any date)
        if not rotation_service.list_batches(db):
            for _bcode, batch_obj in batch_by_code.items():
                candidate_interns = [
                    i
                    for i in created_interns
                    if i.batch_id == batch_obj.id and i.status in {"active", "selected"}
                ]
                if not candidate_interns:
                    continue
                rot_start = min(i.start_date for i in candidate_interns)
                rot_end = max((i.end_date or (i.start_date + timedelta(days=180))) for i in candidate_interns)
                eligible = intern_repo.list_active_in_period(
                    rot_start, rot_end, batch_id=batch_obj.id
                )
                if eligible:
                    rotation_service.approve_rotation(
                        db,
                        created_by=admin_actor.id,
                        phase=1,
                        cohort_batch_id=batch_obj.id,
                        period_start=rot_start,
                        period_end=rot_end,
                        assignments=[
                            {
                                "intern_id": i.id,
                                "mentor_id": i.mentor_id or user_by_email["rohan.mentor@example.com"].id,
                                "source": "shuffled",
                            }
                            for i in eligible
                        ],
                    )

        # 7. Scores (spread across several months & covering Excel, SQL, Python subtopics)
        subtopics = scoring_service.list_subtopics(db)
        if not db.query(SubjectScore).count() and subtopics:
            excel_subs = [s for s in subtopics if s.subject == "Excel"][:3]
            sql_subs = [s for s in subtopics if s.subject == "SQL"][:3]
            py_subs = [s for s in subtopics if s.subject == "Python"][:3]
            df_subs = [s for s in subtopics if s.subject == "Data Fundamentals"][:3]
            sample_subtopics = excel_subs + sql_subs + py_subs + df_subs
            for idx, intern in enumerate(created_interns):
                if intern.status == "selected":
                    continue
                primary_mid = intern.mentor_id or admin_actor.id
                secondary_mid = intern.second_mentor_id or admin_actor.id
                base = 2 + (idx % 4)
                excel_score = min(5, base)
                sql_score = max(0, base - (1 if idx % 5 == 0 else 0))
                py_score = min(5, base + (1 if idx % 3 == 0 else 0))
                df_score = min(5, max(1, base))
                score_map = {
                    "Excel": (excel_score, primary_mid, "Good grasp of formulas and pivot summaries."),
                    "SQL": (
                        sql_score,
                        primary_mid,
                        "Needs extra practice on LEFT JOIN and NULL filtering."
                        if sql_score <= 2
                        else "Writes clean aggregations and joins.",
                    ),
                    "Python": (py_score, secondary_mid, "Comfortable with functions and Pandas filtering."),
                    "Data Fundamentals": (df_score, secondary_mid, "Understands schema design and data quality checks."),
                }
                for subj_name, (val, saver_id, comment) in score_map.items():
                    db.add(
                        SubjectScore(
                            intern_id=intern.id,
                            mentor_id=saver_id,
                            saved_by=saver_id,
                            subject=subj_name,
                            score=val,
                            assessment_date=today - timedelta(days=7 + (idx % 10)),
                            comment=comment,
                        )
                    )

                for st_idx, st in enumerate(sample_subtopics):
                    subj_target, saver_id, _ = score_map[st.subject]
                    db.add(
                        SubtopicScore(
                            intern_id=intern.id,
                            mentor_id=saver_id,
                            saved_by=saver_id,
                            subtopic_id=st.id,
                            score=max(0, min(5, subj_target + ((st_idx + idx) % 2) - 1)),
                            max_score=5,
                            assessment_date=today - timedelta(days=7 + (st_idx % 10)),
                            comment="Assessed during mentor check-in.",
                        )
                    )
            db.commit()

        # 7b. Sample Leave (sick, casual, planned, college, other) & WFH records for Attendance page
        if not db.query(LeaveRecord).count() and created_interns:
            leave_samples = [
                (0, 2, "sick", False, "Fever and rest"),
                (0, 6, "college", False, "University semester exam"),
                (1, 3, "casual", True, "Personal errand (half day)"),
                (1, 9, "planned", False, "Family trip"),
                (2, 4, "college", False, "College viva"),
                (2, 11, "sick", False, "Viral cold"),
                (3, 1, "planned", False, "Pre-planned leave"),
                (4, 5, "other", True, "Bank verification"),
                (5, 7, "college", False, "Final project defense"),
                (6, 8, "casual", False, "Personal day"),
            ]
            for idx_i, d_off, l_type, is_half, reason_txt in leave_samples:
                if idx_i >= len(created_interns):
                    continue
                target_intern = created_interns[idx_i]
                l_dt = today - timedelta(days=d_off)
                if l_dt.weekday() >= 5:
                    l_dt = l_dt - timedelta(days=2)
                if not db.scalar(
                    select(LeaveRecord).where(
                        LeaveRecord.intern_id == target_intern.id, LeaveRecord.date == l_dt
                    )
                ):
                    db.add(
                        LeaveRecord(
                            intern_id=target_intern.id,
                            date=l_dt,
                            requested_date=l_dt - timedelta(days=1),
                            day_type="half" if is_half else "full",
                            category=l_type,
                            leave_type=l_type,
                            half_day=is_half,
                            days=0.5 if is_half else 1.0,
                            approver=admin_actor.name,
                            reason=reason_txt,
                            comments="",
                        )
                    )
            db.commit()

        if not db.query(WfhRecord).count() and created_interns:
            wfh_samples = [
                (0, 1, "Remote sprint work"),
                (0, 5, "Home setup"),
                (1, 2, "Travelling — working remotely"),
                (2, 1, "WFH approved"),
                (2, 6, "Remote SQL module"),
                (2, 10, "WFH day"),
                (3, 4, "Working from home"),
                (4, 3, "Remote work"),
                (7, 2, "Home office"),
            ]
            for idx_i, d_off, notes_txt in wfh_samples:
                if idx_i >= len(created_interns):
                    continue
                target_intern = created_interns[idx_i]
                w_dt = today - timedelta(days=d_off)
                if w_dt.weekday() >= 5:
                    w_dt = w_dt - timedelta(days=2)
                if not db.scalar(
                    select(WfhRecord).where(
                        WfhRecord.intern_id == target_intern.id, WfhRecord.date == w_dt
                    )
                ) and not db.scalar(
                    select(LeaveRecord).where(
                        LeaveRecord.intern_id == target_intern.id, LeaveRecord.date == w_dt
                    )
                ):
                    db.add(
                        WfhRecord(
                            intern_id=target_intern.id,
                            date=w_dt,
                            notes=notes_txt,
                            recorded_by=admin_actor.id,
                        )
                    )
            db.commit()

        # 7b. Stored Workbook (.xlsx) & Use Case Library
        learning_plan_service.ensure_workbook_stored(db)
        use_case_service.seed_default_use_case_bank(db, batch_id=None, count_per_tech=15)
        for _bcode, batch_obj in batch_by_code.items():
            use_case_service.seed_default_use_case_bank(
                db, batch_id=batch_obj.id, count_per_tech=15
            )

        # 8. Notifications & Audit Log
        if not db.query(Notification).count():
            lc_repo.create_notification(
                category="system",
                title="Curriculum & Sample Data Ready",
                message=f"{SYNTHETIC_NOTE} Loaded synthetic curriculum and 25 interns across 2026 Batch and Batch 2.",
            )
        if not db.query(AuditLog).count():
            lc_repo.add_audit_log(
                actor_id=admin_actor.id,
                actor_email=admin_actor.email,
                entity_type="system",
                entity_id="seed_demo",
                action="seeded",
                details=f"{SYNTHETIC_NOTE} Populated Batch 1, Batch 2, 25 interns, and curriculum.",
            )

        print("Synthetic sample data seeding completed cleanly.")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="InternTrack synthetic sample data tool")
    parser.add_argument(
        "--reset-dev",
        action="store_true",
        help="Remove synthetic @example.com records first (dev only, preserves real records).",
    )
    args = parser.parse_args()
    if args.reset_dev:
        reset_synthetic_data()
    run_demo_seed()
