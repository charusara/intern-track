import csv
from datetime import datetime, timezone
import html
from io import StringIO
import json
import random

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.adapters.gmail import GmailAdapter
from app.config import settings
from app.domain.dates import today_in_tz
from app.models.email_schedule import EmailDeliveryLog, EmailSchedule
from app.models.intern import Intern
from app.models.use_case import UseCase, UseCaseAssignment
from app.models.user import User
from app.repositories.intern_repo import InternRepository
from app.repositories.lifecycle_repo import LifecycleRepository
from app.domain.lifecycle import is_exited_status
from app.services.exceptions import (
    ConflictError,
    NotFoundError,
    assert_intern_not_exited,
)

VALID_TECHNOLOGIES = ("Excel", "SQL", "Python")

DEFAULT_DOC_TEMPLATE = """# Practical Use Case Documentation

## 1. Intern Information
- **Intern Name:** {{INTERN_NAME}}
- **Intern ID:** {{INTERN_CODE}}
- **Batch:** {{BATCH_NAME}}
- **Technology:** {{TECHNOLOGY}}
- **Assignment Date:** {{ASSIGNMENT_DATE}}

## 2. Use-Case Title
{{USE_CASE_TITLE}}

## 3. Problem Statement
{{PROBLEM_STATEMENT}}

## 4. Business Understanding
Describe the business context, stakeholders, key KPIs, and operational decisions supported by this solution.

## 5. Requirements
{{REQUIREMENTS}}

## 6. Approach
Outline data sources, cleaning/transformation steps, validation checks, and architecture/formulas used.

## 7. Implementation
Document key formulas, SQL Server scripts, or Python notebooks/modules with screenshots or reproducible code snippets.

## 8. Results
Summarize key outputs, metrics, charts, accuracy checks, and edge cases verified.

## 9. Conclusion
Summarize findings, limitations, and recommended next steps.
"""

USE_CASE_BANK: dict[str, list[tuple[str, str, str]]] = {
    "Excel": [
        (
            "Retail Sales & Margin Reconciliation Dashboard",
            "Analyze multi-store retail transaction logs to reconcile gross revenue, discounts, returns, and net margin across regions.",
            "Use XLOOKUP/INDEX-MATCH, SUMIFS, Pivot Tables with Slicers, Conditional Formatting, and data validation.",
        ),
        (
            "Supply Chain Inventory Aging & Reorder Tracker",
            "Track warehouse SKU stock levels, supplier lead times, and aging buckets to flag reorder risks before stockouts.",
            "Apply IF/nested logical functions, DATE functions, Subtotal/Aggregate summaries, and automated reorder alerts.",
        ),
        (
            "HR Attrition & Leave Utilization Workbook",
            "Consolidate employee attendance, leave balances, and attrition trends across departments into an executive summary.",
            "Use Pivot Charts, COUNTIFS/AVERAGEIFS, error-handled lookups (IFERROR), and dynamic summary tables.",
        ),
        (
            "E-Commerce Marketing Funnel & ROAS Analyzer",
            "Evaluate paid campaign spend, click-through conversion, and customer acquisition cost across channels.",
            "Build structured Power Query / Get Data imports, Transpose/Index summaries, and comparative KPI charts.",
        ),
        (
            "Banking Loan Portfolio Delinquency Monitor",
            "Segment loan disbursements by tenure, credit tier, and overdue bucket to compute portfolio-at-risk metrics.",
            "Use statistical functions, logical risk flags, conditional formatting heatmaps, and Pivot summaries.",
        ),
        (
            "Healthcare Clinic Appointment & Utilization Report",
            "Measure doctor utilization, no-show rates, and average wait times across outpatient clinics.",
            "Implement time/date calculations, Pivot Tables with timelines/slicers, and exception highlighting.",
        ),
    ],
    "SQL": [
        (
            "E-Commerce Order Fulfillment & Cohort Retention",
            "Query orders, shipments, and customer signups in SQL Server to measure monthly cohort retention and SLA breaches.",
            "Use CTEs, Window Functions (RANK/ROW_NUMBER/LAG), LEFT JOINs, CASE statements, and NULL handling.",
        ),
        (
            "FinTech Ledger Reconciliation & Anomaly Audit",
            "Reconcile payment gateway settlements against internal ledger entries to detect duplicate or unmatched transactions.",
            "Use Set Operators (EXCEPT/INTERSECT), Aggregate window functions, MERGE/Upsert, and Views.",
        ),
        (
            "SaaS Subscription Churn & MRR Movement Analysis",
            "Compute Monthly Recurring Revenue expansion, contraction, and churn across subscription tiers.",
            "Use Correlated/Nested subqueries, Window Functions, Temp Tables, and Date/String functions.",
        ),
        (
            "Hospital Readmission & Department Throughput Mart",
            "Build analytical SQL views tracking 30-day readmissions, bed occupancy, and procedure turnaround times.",
            "Use Primary/Foreign keys, Constraints, Views vs Materialized Views, and GROUP BY/HAVING.",
        ),
        (
            "Logistics Fleet Delivery & Route Efficiency Queries",
            "Identify delayed carrier routes, fuel cost per km outliers, and hub bottleneck patterns.",
            "Use Multi-table Joins, Self Joins, CTE vs Temp table comparisons, and Window rankings.",
        ),
        (
            "EdTech Course Completion & Assessment Funnel",
            "Measure learner drop-off across modules and correlate quiz scores with certification completion.",
            "Use Aggregate functions, CASE logic, Window running totals, and DDL/DML validation scripts.",
        ),
    ],
    "Python": [
        (
            "Automated PDF/CSV Financial Statement ETL Pipeline",
            "Parse multi-table raw extracts, normalize schemas, handle missing values, and load clean records into SQL/CSV outputs.",
            "Use Pandas, Regex, Exception handling, File Operations, and modular User-Defined Functions.",
        ),
        (
            "Customer Segmentation & RFM Behavioral Analysis",
            "Compute Recency, Frequency, and Monetary scores from transaction logs and visualize customer segments.",
            "Use Pandas groupby/merge, NumPy array scoring, Lambda functions, and Matplotlib/Seaborn/Plotly charts.",
        ),
        (
            "Retail Demand Forecasting & Seasonality Explorer",
            "Clean historical POS data, detect outliers, compute rolling averages, and visualize seasonal demand spikes.",
            "Use Pandas time-series indexing/slicing, NumPy statistics, List Comprehensions, and interactive Plotly visuals.",
        ),
        (
            "Data Quality Profiler & Schema Validation Utility",
            "Build a reusable Python script that audits CSV datasets for nulls, type mismatches, duplicates, and regex violations.",
            "Use Regex, Exceptions, Dictionaries/Sets, Built-in functions, and structured summary reporting.",
        ),
        (
            "Telemetry & API Latency Monitoring Analyzer",
            "Ingest service log files, compute p50/p95 latency by endpoint, and plot error-rate trends.",
            "Use File handling, Pandas aggregations, NumPy percentiles, and Matplotlib/Seaborn visualizations.",
        ),
        (
            "Healthcare Claims Outlier & Cost Driver Report",
            "Identify anomalous claim amounts, duplicate claims, and top procedure cost drivers across providers.",
            "Use Pandas filtering/slicing, Set/Dictionary lookups, Exception handling, and multi-chart dashboards.",
        ),
    ],
}


def _scope_interns(db: Session, batch_id: int | None) -> list[Intern]:
    interns = InternRepository(db).list_interns(include_inactive=False)
    eligible = [i for i in interns if i.status in {"active", "selected"}]
    if batch_id is not None:
        eligible = [i for i in eligible if i.batch_id == batch_id]
    return sorted(eligible, key=lambda x: (x.intern_code or "", x.name.lower()))


def _next_use_case_code(existing_codes: list[str], prefix: str) -> str:
    max_num = 0
    for code in existing_codes:
        parts = code.rsplit("-", 1)
        if len(parts) == 2 and parts[1].isdigit():
            max_num = max(max_num, int(parts[1]))
    return f"{prefix}-{max_num + 1:03d}"


def _build_use_case_spec(tech: str, index: int) -> tuple[str, str, str]:
    bank = USE_CASE_BANK[tech]
    base_title, problem, reqs = bank[(index - 1) % len(bank)]
    suffix = f" (Variant {((index - 1) // len(bank)) + 1})" if index > len(bank) else ""
    return f"{base_title}{suffix}", problem, reqs


def seed_default_use_case_bank(
    db: Session,
    *,
    batch_id: int | None = None,
    count_per_tech: int = 15,
) -> int:
    """Ensure the Use Case Library has seeded bank items for Excel, SQL, and Python."""
    created = 0
    for tech in VALID_TECHNOLOGIES:
        stmt = select(UseCase).where(UseCase.technology == tech)
        if batch_id is not None:
            stmt = stmt.where(UseCase.batch_id == batch_id)
        else:
            stmt = stmt.where(UseCase.batch_id.is_(None))
        existing = list(db.scalars(stmt).all())
        if len(existing) >= count_per_tech:
            continue
        prefix = {"Excel": "UC-XLS", "SQL": "UC-SQL", "Python": "UC-PY"}[tech]
        existing_codes = [u.code for u in existing]
        for idx in range(len(existing) + 1, count_per_tech + 1):
            title, problem, reqs = _build_use_case_spec(tech, idx)
            code = _next_use_case_code(existing_codes, prefix)
            existing_codes.append(code)
            db.add(
                UseCase(
                    batch_id=batch_id,
                    technology=tech,
                    code=code,
                    title=title,
                    problem_statement=problem,
                    requirements=reqs,
                    template_markdown="",
                    is_active=True,
                )
            )
            created += 1
    if created:
        db.commit()
    return created


def list_use_cases_and_assignments(
    db: Session,
    *,
    batch_id: int | None = None,
    technology: str | None = None,
) -> dict:
    uc_stmt = select(UseCase).order_by(UseCase.technology.asc(), UseCase.id.asc())
    if batch_id is not None:
        uc_stmt = uc_stmt.where(UseCase.batch_id == batch_id)
    else:
        uc_stmt = uc_stmt.where(UseCase.batch_id.is_(None))
    if technology:
        uc_stmt = uc_stmt.where(UseCase.technology == technology)
    use_cases = list(db.scalars(uc_stmt).all())

    assign_stmt = select(UseCaseAssignment).order_by(UseCaseAssignment.id.asc())
    if batch_id is not None:
        assign_stmt = assign_stmt.where(UseCaseAssignment.batch_id == batch_id)
    else:
        assign_stmt = assign_stmt.where(UseCaseAssignment.batch_id.is_(None))
    if technology:
        assign_stmt = assign_stmt.where(UseCaseAssignment.technology == technology)
    assignments = list(db.scalars(assign_stmt).all())

    interns = {i.id: i for i in InternRepository(db).list_interns(include_inactive=True)}
    uc_map = {u.id: u for u in use_cases}
    batches = {b.id: b.name for b in InternRepository(db).list_batches(include_inactive=True)}
    scoped_interns = _scope_interns(db, batch_id)

    included_count = sum(1 for u in use_cases if getattr(u, "is_active", True))
    needed_count = len(scoped_interns) + 2 if scoped_interns else 0

    seq_by_id = {u.id: idx for idx, u in enumerate(use_cases, start=1)}
    return {
        "batch_id": batch_id,
        "batch_name": batches.get(batch_id, "All Active Interns") if batch_id else "All Active Interns",
        "eligible_interns_count": len(scoped_interns),
        "required_use_cases_count": needed_count,
        "included_use_cases_count": included_count,
        "use_cases": [
            {
                "id": u.id,
                "seq": seq_by_id.get(u.id, idx),
                "batch_id": u.batch_id,
                "technology": u.technology,
                "code": u.code,
                "title": u.title,
                "problem_statement": u.problem_statement,
                "requirements": u.requirements,
                "is_active": getattr(u, "is_active", True),
            }
            for idx, u in enumerate(use_cases, start=1)
        ],
        "assignments": [
            {
                "id": a.id,
                "batch_id": a.batch_id,
                "technology": a.technology,
                "intern_id": a.intern_id,
                "intern_code": interns[a.intern_id].intern_code if a.intern_id in interns else None,
                "intern_name": interns[a.intern_id].name if a.intern_id in interns else f"Intern #{a.intern_id}",
                "intern_email": interns[a.intern_id].email if a.intern_id in interns else "",
                "use_case_id": a.use_case_id,
                "use_case_seq": seq_by_id.get(a.use_case_id),
                "use_case_code": uc_map[a.use_case_id].code if a.use_case_id in uc_map else "",
                "use_case_title": uc_map[a.use_case_id].title if a.use_case_id in uc_map else "",
                "assignment_date": a.assignment_date.isoformat(),
                "source": a.source,
                "confirmed_at": a.confirmed_at.isoformat(),
            }
            for a in assignments
        ],
    }


def generate_use_cases_for_technology(
    db: Session,
    *,
    batch_id: int | None,
    technology: str,
    actor: User | None = None,
) -> dict:
    """Prepare X + 2 use cases for the given technology where X = interns in scope."""
    if technology not in VALID_TECHNOLOGIES:
        raise ValueError(f"Unsupported technology: {technology}")
    interns = _scope_interns(db, batch_id)
    if not interns:
        raise ValueError("No active/selected interns found in the selected scope.")

    target_count = len(interns) + 2
    stmt = select(UseCase).where(UseCase.technology == technology)
    if batch_id is not None:
        stmt = stmt.where(UseCase.batch_id == batch_id)
    else:
        stmt = stmt.where(UseCase.batch_id.is_(None))
    stmt = stmt.order_by(UseCase.id.asc())
    existing = list(db.scalars(stmt).all())

    prefix = {"Excel": "UC-XLS", "SQL": "UC-SQL", "Python": "UC-PY"}[technology]
    existing_codes = [u.code for u in existing]

    for idx in range(len(existing) + 1, target_count + 1):
        title, problem, reqs = _build_use_case_spec(technology, idx)
        code = _next_use_case_code(existing_codes, prefix)
        existing_codes.append(code)
        db.add(
            UseCase(
                batch_id=batch_id,
                technology=technology,
                code=code,
                title=title,
                problem_statement=problem,
                requirements=reqs,
                template_markdown="",
                is_active=True,
            )
        )
    db.commit()

    if actor:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="use_case",
            entity_id=f"{batch_id or 'all'}:{technology}",
            action="generated",
            details=f"Prepared {target_count} {technology} use cases for {len(interns)} interns (X + 2)",
        )
    return list_use_cases_and_assignments(db, batch_id=batch_id, technology=technology)


def create_use_case(
    db: Session,
    *,
    batch_id: int | None,
    technology: str,
    title: str,
    problem_statement: str = "",
    requirements: str = "",
    is_active: bool = True,
    actor: User | None = None,
) -> dict:
    if technology not in VALID_TECHNOLOGIES:
        raise ValueError(f"Unsupported technology: {technology}")
    stmt = select(UseCase.code).where(UseCase.technology == technology)
    if batch_id is not None:
        stmt = stmt.where(UseCase.batch_id == batch_id)
    else:
        stmt = stmt.where(UseCase.batch_id.is_(None))
    existing_codes = list(db.scalars(stmt).all())
    prefix = {"Excel": "UC-XLS", "SQL": "UC-SQL", "Python": "UC-PY"}[technology]
    code = _next_use_case_code(existing_codes, prefix)

    uc = UseCase(
        batch_id=batch_id,
        technology=technology,
        code=code,
        title=title.strip(),
        problem_statement=problem_statement.strip(),
        requirements=requirements.strip(),
        template_markdown="",
        is_active=is_active,
    )
    db.add(uc)
    db.commit()
    db.refresh(uc)
    if actor:
        LifecycleRepository(db).add_audit_log(
            actor_id=actor.id,
            actor_email=actor.email,
            entity_type="use_case",
            entity_id=str(uc.id),
            action="created",
            details=f"Added {technology} use case {uc.code}: {uc.title}",
        )
    return {
        "id": uc.id,
        "batch_id": uc.batch_id,
        "technology": uc.technology,
        "code": uc.code,
        "title": uc.title,
        "problem_statement": uc.problem_statement,
        "requirements": uc.requirements,
        "is_active": uc.is_active,
    }


def update_use_case(
    db: Session,
    *,
    use_case_id: int,
    title: str | None = None,
    problem_statement: str | None = None,
    requirements: str | None = None,
    is_active: bool | None = None,
) -> dict:
    uc = db.get(UseCase, use_case_id)
    if uc is None:
        raise NotFoundError(f"Use case {use_case_id} not found.")
    if title is not None:
        uc.title = title.strip()
    if problem_statement is not None:
        uc.problem_statement = problem_statement.strip()
    if requirements is not None:
        uc.requirements = requirements.strip()
    if is_active is not None:
        uc.is_active = is_active
    db.commit()
    db.refresh(uc)
    return {
        "id": uc.id,
        "batch_id": uc.batch_id,
        "technology": uc.technology,
        "code": uc.code,
        "title": uc.title,
        "problem_statement": uc.problem_statement,
        "requirements": uc.requirements,
        "is_active": getattr(uc, "is_active", True),
    }


def shuffle_use_cases_preview(
    db: Session,
    *,
    batch_id: int | None,
    technology: str,
) -> dict:
    """Randomly pair eligible interns with included (is_active) use cases without saving."""
    if technology not in VALID_TECHNOLOGIES:
        raise ValueError(f"Unsupported technology: {technology}")
    interns = _scope_interns(db, batch_id)
    if not interns:
        raise ValueError("No eligible active/selected interns found in the selected batch.")

    stmt = select(UseCase).where(UseCase.technology == technology)
    if batch_id is not None:
        stmt = stmt.where(UseCase.batch_id == batch_id)
    else:
        stmt = stmt.where(UseCase.batch_id.is_(None))
    stmt = stmt.order_by(UseCase.id.asc())
    existing_all = list(db.scalars(stmt).all())
    if not existing_all:
        generate_use_cases_for_technology(db, batch_id=batch_id, technology=technology)
        existing_all = list(db.scalars(stmt).all())

    included = [u for u in existing_all if getattr(u, "is_active", True)]
    needed_with_buffer = len(interns) + 2
    if len(included) < len(interns):
        raise ValueError(
            f"{len(included)} included, {len(interns)} interns need unique assignments. "
            f"Include or add at least {len(interns) - len(included)} more use case(s)."
        )

    pool = list(included)
    random.shuffle(pool)
    chosen = pool[: len(interns)]
    spare = pool[len(interns) :]

    warning: str | None = None
    if len(included) < needed_with_buffer:
        warning = (
            f"{len(included)} included, {needed_with_buffer} recommended ({len(interns)} + 2 buffer)."
        )

    preview_rows = [
        {
            "intern_id": intern.id,
            "intern_code": intern.intern_code,
            "intern_name": intern.name,
            "intern_email": intern.email,
            "use_case_id": uc.id,
            "use_case_code": uc.code,
            "use_case_title": uc.title,
            "source": "shuffled",
        }
        for intern, uc in zip(interns, chosen)
    ]

    return {
        "batch_id": batch_id,
        "technology": technology,
        "included_count": len(included),
        "needed_count": needed_with_buffer,
        "warning": warning,
        "assignments": preview_rows,
        "unassigned_use_cases": [
            {"id": u.id, "code": u.code, "title": u.title} for u in spare
        ],
    }


def confirm_use_case_assignments(
    db: Session,
    *,
    batch_id: int | None,
    technology: str,
    assignments: list[dict],
    actor: User,
) -> dict:
    if technology not in VALID_TECHNOLOGIES:
        raise ValueError(f"Unsupported technology: {technology}")
    interns = _scope_interns(db, batch_id)
    eligible_ids = {i.id for i in interns}
    if not assignments:
        raise ValueError("At least one assignment is required to confirm.")

    seen_interns: set[int] = set()
    seen_ucs: set[int] = set()
    for item in assignments:
        iid = item["intern_id"]
        uc_id = item["use_case_id"]
        target_intern = InternRepository(db).get_by_id(iid)
        assert_intern_not_exited(target_intern)
        if iid not in eligible_ids:
            raise ValueError(f"Intern {iid} is not eligible in this batch.")
        if iid in seen_interns:
            raise ConflictError(f"Intern {iid} appears more than once.")
        if uc_id in seen_ucs:
            raise ConflictError(f"Use case {uc_id} is assigned to more than one intern.")
        uc = db.get(UseCase, uc_id)
        if uc is None or uc.technology != technology:
            raise NotFoundError(f"Use case {uc_id} for {technology} not found.")
        seen_interns.add(iid)
        seen_ucs.add(uc_id)

    today = today_in_tz(settings.app_timezone)
    now = datetime.now(timezone.utc)

    # Transactional replace of confirmed assignments for (batch_id, technology)
    del_stmt = delete(UseCaseAssignment).where(UseCaseAssignment.technology == technology)
    if batch_id is not None:
        del_stmt = del_stmt.where(UseCaseAssignment.batch_id == batch_id)
    else:
        del_stmt = del_stmt.where(UseCaseAssignment.batch_id.is_(None))
    db.execute(del_stmt)

    for item in assignments:
        db.add(
            UseCaseAssignment(
                batch_id=batch_id,
                technology=technology,
                intern_id=item["intern_id"],
                use_case_id=item["use_case_id"],
                assignment_date=today,
                source=item.get("source", "shuffled"),
                confirmed_by=actor.id,
                confirmed_at=now,
            )
        )
    db.commit()

    LifecycleRepository(db).add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="use_case_assignment",
        entity_id=f"{batch_id or 'all'}:{technology}",
        action="confirmed",
        details=f"Confirmed {len(assignments)} {technology} use-case assignments",
    )
    return list_use_cases_and_assignments(db, batch_id=batch_id, technology=technology)


def export_use_cases_csv(
    db: Session,
    *,
    batch_id: int | None,
    technology: str,
    include_exited: bool = False,
) -> bytes:
    tech_filter = None if technology.upper() == "ALL" else technology
    data = list_use_cases_and_assignments(db, batch_id=batch_id, technology=tech_filter)
    buf = StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Intern ID",
            "Intern name",
            "Email",
            "Batch",
            "Technology",
            "Assigned use-case ID",
            "Use-case title",
            "Assignment date",
        ]
    )
    interns = {i.id: i for i in InternRepository(db).list_interns(include_inactive=True)}
    batches = {b.id: b.name for b in InternRepository(db).list_batches(include_inactive=True)}
    for a in data["assignments"]:
        intern = interns.get(a["intern_id"])
        if intern is not None and not include_exited and is_exited_status(intern.status):
            continue
        b_name = batches.get(intern.batch_id, "") if intern and intern.batch_id else ""
        writer.writerow(
            [
                a["intern_code"] or "",
                a["intern_name"],
                a["intern_email"],
                b_name,
                a["technology"],
                a["use_case_code"],
                a["use_case_title"],
                a["assignment_date"],
            ]
        )
    return buf.getvalue().encode("utf-8")


def _render_use_case_doc(intern: Intern, batch_name: str, uc: UseCase, assign_date: str) -> str:
    tpl = uc.template_markdown or DEFAULT_DOC_TEMPLATE
    return (
        tpl.replace("{{INTERN_NAME}}", intern.name)
        .replace("{{INTERN_CODE}}", intern.intern_code or "")
        .replace("{{BATCH_NAME}}", batch_name)
        .replace("{{TECHNOLOGY}}", uc.technology)
        .replace("{{ASSIGNMENT_DATE}}", assign_date)
        .replace("{{USE_CASE_TITLE}}", f"{uc.code}: {uc.title}")
        .replace("{{PROBLEM_STATEMENT}}", uc.problem_statement)
        .replace("{{REQUIREMENTS}}", uc.requirements)
    )


def preview_use_case_emails(
    db: Session,
    *,
    batch_id: int | None,
    technology: str,
) -> list[dict]:
    data = list_use_cases_and_assignments(db, batch_id=batch_id, technology=technology)
    if not data["assignments"]:
        raise ValueError(f"No confirmed {technology} use-case assignments found to preview.")
    uc_map = {u["id"]: u for u in data["use_cases"]}
    interns = {i.id: i for i in InternRepository(db).list_interns(include_inactive=True)}

    previews: list[dict] = []
    for a in data["assignments"]:
        uc_dict = uc_map.get(a["use_case_id"])
        intern = interns.get(a["intern_id"])
        if not uc_dict or not intern:
            continue
        subject = f"{technology} Use Case Assignment: {uc_dict['code']} – {uc_dict['title']}"
        body = (
            f"Hi {intern.name},\n\n"
            f"Your practical {technology} use-case assignment has been confirmed.\n\n"
            f"Use Case ID: {uc_dict['code']}\n"
            f"Title: {uc_dict['title']}\n\n"
            + (
                f"Problem Statement:\n{uc_dict['problem_statement']}\n\n"
                if uc_dict.get("problem_statement")
                else ""
            )
            + (
                f"Requirements:\n{uc_dict['requirements']}\n\n"
                if uc_dict.get("requirements")
                else ""
            )
            + "Please submit your completed work before the weekly review.\n\n"
            "Best regards,\nInternTrack Team"
        )
        previews.append(
            {
                "intern_id": intern.id,
                "intern_name": intern.name,
                "intern_email": intern.email,
                "technology": technology,
                "use_case_code": uc_dict["code"],
                "use_case_title": uc_dict["title"],
                "subject": subject,
                "body": body,
            }
        )
    return previews


def send_use_case_assignment_emails(
    db: Session,
    *,
    batch_id: int | None,
    technology: str,
    confirm_send: bool,
    actor: User,
    gmail_adapter: GmailAdapter,
) -> dict:
    if not confirm_send:
        raise ValueError("Explicit confirmation (confirm_send=true) is required before sending use-case emails.")
    previews = preview_use_case_emails(db, batch_id=batch_id, technology=technology)

    now = datetime.now(timezone.utc)
    schedule = EmailSchedule(
        schedule_type="use_case",
        week_id=None,
        batch_id=batch_id,
        technology=technology,
        subject=f"InternTrack – {technology} Practical Use Case Assignments",
        body="Individualized practical use-case assignment emails.",
        attachments_json=json.dumps([]),
        recipient_emails_json=json.dumps([p["intern_email"] for p in previews]),
        scheduled_for=now,
        status="processing",
        created_by=actor.id,
    )
    db.add(schedule)
    db.commit()
    db.refresh(schedule)

    sent_count = 0
    failed_count = 0
    errors: list[str] = []
    delivery_logs: list[dict[str, str]] = []

    for item in previews:
        body_html = (
            "<div style=\"font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"
            "max-width:600px;line-height:1.6;color:#0F2A33\">"
            + html.escape(item["body"]).replace("\n", "<br>")
            + "</div>"
        )
        try:
            res = gmail_adapter.send_email(
                to_emails=[item["intern_email"]],
                subject=item["subject"],
                body_text=item["body"],
                body_html=body_html,
                use_bcc=False,
            )
            msg_id = str(res.get("message_id") or "")
            if not msg_id:
                raise RuntimeError("Email provider did not return a confirmation message ID.")
            db.add(
                EmailDeliveryLog(
                    schedule_id=schedule.id,
                    recipient_email=item["intern_email"],
                    status="sent",
                    provider_message_id=msg_id,
                )
            )
            delivery_logs.append(
                {
                    "recipient_email": item["intern_email"],
                    "status": "sent",
                    "error_detail": "",
                }
            )
            sent_count += 1
        except Exception as exc:
            failed_count += 1
            err_msg = str(exc)
            errors.append(f"{item['intern_email']}: {err_msg}")
            db.add(
                EmailDeliveryLog(
                    schedule_id=schedule.id,
                    recipient_email=item["intern_email"],
                    status="failed",
                    error_detail=err_msg,
                )
            )
            delivery_logs.append(
                {
                    "recipient_email": item["intern_email"],
                    "status": "failed",
                    "error_detail": err_msg,
                }
            )

    schedule.status = "sent" if failed_count == 0 else "failed"
    schedule.sent_at = datetime.now(timezone.utc) if sent_count > 0 else None
    schedule.last_error = "; ".join(errors[:5])
    if failed_count > 0:
        schedule.retry_count += 1
    db.commit()

    lc = LifecycleRepository(db)
    lc.create_notification(
        category="email_delivery",
        title=f"{technology} Use-Case Emails: {sent_count} sent, {failed_count} failed",
        message=f"Dispatched {technology} practical use-case assignments ({len(previews)} total).",
    )
    lc.add_audit_log(
        actor_id=actor.id,
        actor_email=actor.email,
        entity_type="use_case_email",
        entity_id=str(schedule.id),
        action="sent" if failed_count == 0 else "failed",
        details=f"tech={technology}, sent={sent_count}, failed={failed_count}",
    )
    return {
        "schedule_id": schedule.id,
        "status": schedule.status,
        "sent_count": sent_count,
        "failed_count": failed_count,
        "errors": errors,
        "delivery_logs": delivery_logs,
    }
