from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.domain.dates import first_working_day_of_february
from app.models.batch import Batch
from app.models.intern import Intern
from app.models.scoring import Subtopic
from app.models.user import User

DEFAULT_SUBTOPIC_CATALOG: list[tuple[str, str, list[str]]] = [
    ("Excel", "Spreadsheet basics", ["Cells and ranges", "Formatting", "Sorting", "Filtering", "Freeze panes"]),
    (
        "Excel",
        "Formulas and functions",
        [
            "SUM, AVERAGE, COUNT, MIN, MAX",
            "IF",
            "ROUND",
            "Text functions (LEFT, RIGHT, LEN, TRIM, CONCAT)",
            "Date functions",
        ],
    ),
    ("Excel", "Lookups", ["VLOOKUP", "XLOOKUP", "INDEX with MATCH"]),
    (
        "Excel",
        "Conditional summaries",
        ["SUMIF", "COUNTIF", "AVERAGEIF", "Conditional formatting"],
    ),
    (
        "Excel",
        "Data cleaning",
        ["Remove duplicates", "Text to columns", "Find and replace", "Data validation"],
    ),
    (
        "Excel",
        "Pivot tables and charts",
        ["Create a pivot table", "Group and filter", "Basic charts"],
    ),
    ("SQL", "Query basics", ["SELECT", "WHERE", "ORDER BY", "LIMIT", "DISTINCT"]),
    ("SQL", "Filtering", ["AND and OR", "IN", "BETWEEN", "LIKE", "NULL handling"]),
    ("SQL", "Aggregation", ["COUNT, SUM, AVG, MIN, MAX", "GROUP BY", "HAVING"]),
    ("SQL", "Joins", ["INNER JOIN", "LEFT JOIN", "Joining on keys"]),
    (
        "SQL",
        "Changing data",
        ["INSERT", "UPDATE", "DELETE", "CREATE TABLE", "Data types", "Primary and foreign keys"],
    ),
    (
        "SQL",
        "Next steps",
        ["CASE WHEN", "Simple subqueries", "Basic date and string functions"],
    ),
    ("Python", "Basics", ["Variables", "Data types", "Input and output", "Operators"]),
    ("Python", "Control flow", ["if and else", "for loops", "while loops"]),
    ("Python", "Data structures", ["Lists", "Tuples", "Dictionaries", "Sets"]),
    (
        "Python",
        "Functions",
        ["Defining functions", "Arguments and return values", "try and except", "Importing modules"],
    ),
    ("Python", "Files", ["Reading and writing text files", "Reading and writing CSV files"]),
    ("Python", "Pandas", ["Read a CSV", "DataFrames", "Select and filter", "groupby", "Missing values"]),
    ("Python", "Charts", ["Line, bar and scatter charts with matplotlib"]),
]


def seed_default_subtopics(db: Session) -> int:
    """Idempotently ensure the default Excel/SQL/Python subtopic catalog exists."""
    existing = {
        (s.subject, s.topic, s.name)
        for s in db.scalars(select(Subtopic)).all()
    }
    created = 0
    order = 1
    for subject, topic, names in DEFAULT_SUBTOPIC_CATALOG:
        for name in names:
            if (subject, topic, name) not in existing:
                db.add(
                    Subtopic(
                        subject=subject,
                        topic=topic,
                        name=name,
                        display_order=order,
                        is_active=True,
                    )
                )
                created += 1
            order += 1
    if created:
        db.commit()
    return created


def ensure_default_batch(db: Session) -> Batch:
    """Idempotently ensure the default 2026 Batch exists (without hardcoded end date)."""
    batch = db.scalar(select(Batch).where(func.lower(Batch.name) == "2026 batch"))
    if batch is None:
        batch = db.scalar(select(Batch).order_by(Batch.id.asc()))
    if batch is None:
        batch = Batch(
            name="2026 Batch",
            programme_year=2026,
            start_date=first_working_day_of_february(2027),
            end_date=None,
            is_active=True,
        )
        db.add(batch)
        db.commit()
        db.refresh(batch)
    return batch


def bootstrap_users_from_config(db: Session) -> int:
    """Bootstrap allow-listed users from BOOTSTRAP_USERS env config and link intern records."""
    entries = settings.parsed_bootstrap_users
    if not entries and settings.initial_head_email.strip():
        head_email = settings.initial_head_email.strip().lower()
        entries = [{"email": head_email, "role": "head", "name": "Intern Head"}]

    if not entries:
        return 0

    default_batch = ensure_default_batch(db)
    touched = 0
    for item in entries:
        email = item["email"].strip().lower()
        role = item["role"]
        name = item["name"]

        user = db.scalar(select(User).where(func.lower(User.email) == email))
        if user is None:
            user = User(email=email, name=name, role=role, is_active=True)
            db.add(user)
            db.commit()
            db.refresh(user)
            touched += 1
        elif user.role != role:
            user.role = role
            user.is_active = True
            db.commit()
            touched += 1

        # Link or create an intern record in the 2026 Batch for intern-role bootstrap users
        if role == "intern":
            intern = db.scalar(select(Intern).where(func.lower(Intern.email) == email))
            if intern is None:
                existing_codes = list(db.scalars(select(Intern.intern_code)).all())
                max_num = 0
                for c in existing_codes:
                    if c and c.startswith("INT-2026-"):
                        try:
                            max_num = max(max_num, int(c.rsplit("-", 1)[-1]))
                        except ValueError:
                            pass
                intern = Intern(
                    intern_code=f"INT-2026-{max_num + 1:03d}",
                    name=user.name,
                    email=email,
                    internship_title="Data & Analytics Intern",
                    status="active",
                    batch_id=default_batch.id,
                    start_date=default_batch.start_date or date(2027, 2, 1),
                    is_active=True,
                )
                db.add(intern)
                db.commit()
            elif intern.batch_id is None:
                intern.batch_id = default_batch.id
                db.commit()

    return touched
