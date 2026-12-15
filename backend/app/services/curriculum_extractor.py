"""Exact curriculum extractor sourced from Training Material(1).xlsx.

Preserves all 4 worksheet names, topic descriptions, comments, resource URLs,
and explicit gaps in week numbering (Weeks 5 and 9 are intentionally unpopulated
until practical use-case weeks or Head customization).
"""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain.dates import compute_week_working_dates, first_working_day_of_february
from app.models.curriculum import LearningResource, LearningTopic, LearningWeek

SHEET_PRE_INDUCTION = "Pre-Induction (Soft Skills, Exc"
SHEET_SQL_PYTHON = "SQL & Python"
SHEET_DATA_FUND = "Data Fundamentals"
SHEET_ONLINE_RES = "Online Resource"

# Exact rows extracted from:
# 1) Pre-Induction (Soft Skills, Exc -> mapped as Week 1
# 2) SQL & Python -> Weeks 2, 3, 4, 6, 7, 8
# 3) Data Fundamentatls -> Week 10
WORKBOOK_CURRICULUM: list[dict] = [
    {
        "week_number": 1,
        "source_sheet": SHEET_PRE_INDUCTION,
        "title": "Pre-Induction (Soft Skills, Excel & SQL/Python Fundamentals)",
        "technologies": "Soft Skills, Excel(Data Warm-Up), SQL, Python",
        "learning_objectives": "Build workplace communication habits, warm up Excel data manipulation, learn foundational SQL commands, and practice tabular PDF extraction with Python.",
        "study_instructions": "Complete the NPTEL Soft Skills course modules, practice Excel functions and Pivot Tables, review SQL Server data types and DDL/DML syntax, and complete the Python PDF-to-SQL Server case study.",
        "topics": [
            ("Soft Skill - NPTEL Course", "Email, Presentation, Communication, etc", "", "Soft Skill Course", ["https://nptel.ac.in/courses/109104107"]),
            ("Excel(Data Warm-Up)", "Functions", "Agg functions, Numeric functions, Statistical functions, String functions, Date functions, Error handling, Vlookup, Hlookup, Xlookup, Logical functions, Index, Transpose, Subtotal", "", []),
            ("Excel(Data Warm-Up)", "Features", "Chart and Slicers, Pivot Tables, Data Formatting(Types), Conditional Formatting, Get Data, Data Validation", "", []),
            ("SQL", "Tables and Database", "", "", []),
            ("SQL", "Data types in SQL", "", "Focus more on SQL Server since it will be used during internship", []),
            ("SQL", "SQL Operators", "", "", []),
            ("SQL", "Types of SQL Commands", "DQL, DDL, DML, TCL, DCL", "", []),
            ("SQL", "SQL DDL Commands", "Create, Drop, Alter, Truncate, Rename", "Focus on DDL comments only for Database and Table.", []),
            ("SQL", "SQL DML Commands", "Insert, Update, Delete", "", []),
            (
                "Python",
                "Case Study",
                "1. Extract data from the 3 tables present in the given PDF.\n2. Save the extracted tables locally as CSV files.\n3. Create corresponding tables in Microsoft SQL Server and insert the data.\n4. Use appropriate column names and data types in SQL Server.\n5. Convert comma-separated lists in examples 1 and 3 into tables.\n6. Repeat steps 2 to 4 for the table extracted from examples 1 and 3.",
                "",
                ["https://drive.google.com/file/d/13D5UJIdRwIoL68PL3uyA9aq61mys7lNs/view?usp=sharing"],
            ),
        ],
    },
    {
        "week_number": 2,
        "source_sheet": SHEET_SQL_PYTHON,
        "title": "SQL Core Querying, Keys, Constraints & Joins",
        "technologies": "SQL",
        "learning_objectives": "Write filtered, grouped, and multi-table SQL Server queries using keys, constraints, set operators, and joins.",
        "study_instructions": "Practice every SQL topic using the Online Resource links and test queries in SQL Server.",
        "topics": [
            ("SQL", "Null handling", "", "", []),
            ("SQL", "String Functions", "", "", []),
            ("SQL", "Set Operators", "Union, Union All, Except, Minus, Intersect", "", []),
            ("SQL", "Where Clause", "", "", []),
            ("SQL", "Aliases", "", "", []),
            ("SQL", "Aggregate Functions", "Count, Sum, Avg, Max, Min", "", []),
            ("SQL", "Order by, Group by", "", "", []),
            ("SQL", "Having vs Where", "", "", []),
            ("SQL", "Keys", "Primary, Candidate, Super, Foreign, Alternate, Composite, Artificial, and Surrogate", "", []),
            ("SQL", "Constraints", "Not null, Unique, Primary Key, Foreign Key, Check, Default", "", []),
            ("SQL", "Cross Join", "", "", []),
            ("SQL", "Joins", "Left, Right, Inner, and Self", "", []),
        ],
    },
    {
        "week_number": 3,
        "source_sheet": SHEET_SQL_PYTHON,
        "title": "SQL Window Functions, Views & Merge",
        "technologies": "SQL",
        "learning_objectives": "Master analytical window functions, conditional CASE logic, database views, temporary tables, and MERGE/Upsert operations.",
        "study_instructions": "Compare Views vs Materialized Views and practice ranking/value window functions on sample datasets.",
        "topics": [
            ("SQL", "Window Functions", "Aggregate window function, Rank window function, Value window function", "", []),
            ("SQL", "Case Statement", "", "", []),
            ("SQL", "Synonyms", "", "", []),
            ("SQL", "Views", "", "", []),
            ("SQL", "Materilized Views", "", "", []),
            ("SQL", "Temp Table", "", "", []),
            ("SQL", "Upsert/Merge", "", "", []),
        ],
    },
    {
        "week_number": 4,
        "source_sheet": SHEET_SQL_PYTHON,
        "title": "SQL CTEs, Subqueries & Transaction/Control Commands",
        "technologies": "SQL",
        "learning_objectives": "Structure complex SQL logic cleanly using CTEs and subqueries, and understand TCL and DCL commands.",
        "study_instructions": "Review when to choose CTE vs Subqueries vs Temp Tables and complete Week 4 assessment prep.",
        "topics": [
            ("SQL", "CTE", "", "", []),
            ("SQL", "Sub Queries", "", "", []),
            ("SQL", "Types of Sub Queries", "Single row, Multiple row, Multiple column, Correlated, Nested", "", []),
            ("SQL", "CTE vs Sub queries vs Temp table", "", "", []),
            ("SQL", "SQL TCL and DCL Commands", "", "", []),
        ],
    },
    # Week 5 intentionally absent in Training Material(1).xlsx
    {
        "week_number": 6,
        "source_sheet": SHEET_SQL_PYTHON,
        "title": "Python Core Syntax, Regex, Control Flow & Collections",
        "technologies": "Python",
        "learning_objectives": "Build solid Python fundamentals covering data types, strings, regex, control structures, and built-in collections.",
        "study_instructions": "Write small scripts exercising lists, tuples, sets, dictionaries, regex matching, and loop controls.",
        "topics": [
            ("Python", "Basic Data Types", "", "", []),
            ("Python", "Variables", "", "", []),
            ("Python", "Literals", "", "", []),
            ("Python", "Comments", "", "", []),
            ("Python", "Operators", "", "", []),
            ("Python", "String", "String Formatting, String Operations, String Functions", "", []),
            ("Python", "Regex", "", "", []),
            ("Python", "Control Structures", "Decision control statements and Loops", "", []),
            ("Python", "Control Structures", "Break, Continue, and Pass", "", []),
            ("Python", "Lists", "", "", []),
            ("Python", "Tuples", "", "", []),
            ("Python", "Sets", "", "", []),
            ("Python", "Dictionary", "", "", []),
        ],
    },
    {
        "week_number": 7,
        "source_sheet": SHEET_SQL_PYTHON,
        "title": "Python Functions, File Operations & NumPy",
        "technologies": "Python",
        "learning_objectives": "Write modular Python functions, handle exceptions and files safely, and perform array computing with NumPy.",
        "study_instructions": "Practice list comprehensions, custom/lambda functions, file read/write, and NumPy array transformations.",
        "topics": [
            ("Python", "List Comprehension", "", "", []),
            ("Python", "Exceptions", "", "", []),
            ("Python", "Built-In Functions", "", "", []),
            ("Python", "User Defined Functions", "", "", []),
            ("Python", "Lambda Functions", "", "", []),
            ("Python", "File Operations", "", "", []),
            ("Python", "Numpy", "Creation, Indexing, Slicing, Data Types, Shape, Reshape, Iteration, Join, Split, Search, Sort, and Filter", "", []),
        ],
    },
    {
        "week_number": 8,
        "source_sheet": SHEET_SQL_PYTHON,
        "title": "Python Pandas & Data Visualization Libraries",
        "technologies": "Python",
        "learning_objectives": "Analyze tabular data with Pandas and create exploratory charts using Matplotlib, Seaborn, and Plotly.",
        "study_instructions": "Complete DataFrame slicing/operations exercises and plot comparable charts across all three libraries.",
        "topics": [
            ("Python", "Pandas", "Creation, Indexing, Slicing, Functions, and Operations", "", []),
            ("Python", "Matplotlib", "All the available charts", "", []),
            ("Python", "Seaborn", "All the available charts", "", []),
            ("Python", "Plotly", "All the available charts", "", []),
        ],
    },
    # Week 9 intentionally absent in Training Material(1).xlsx
    {
        "week_number": 10,
        "source_sheet": SHEET_DATA_FUND,
        "title": "Data Fundamentals & Data Warehousing Architecture",
        "technologies": "Data Fundamentals",
        "learning_objectives": "Understand OLTP vs OLAP, dimensional modeling, data lakes/warehouses, Medallion architecture, CDC, SCD, and query execution plans.",
        "study_instructions": "Study all 24 Data Fundamentals concepts and map each concept to real-world warehouse pipelines.",
        "topics": [
            ("Data Fundamentals", "Overview of data analysis", "Descriptive, Diagnostic, Predictive, Prescriptive, and Cognitive", "", []),
            ("Data Fundamentals", "ACID Transactions", "", "", []),
            ("Data Fundamentals", "OLAP and OLTP", "", "", []),
            ("Data Fundamentals", "OLAP Operations and Types of OLAP", "", "", []),
            ("Data Fundamentals", "Incremental Refresh and Full Load", "", "", []),
            ("Data Fundamentals", "Facts & Dimension", "", "", []),
            ("Data Fundamentals", "Types of Facts", "", "", []),
            ("Data Fundamentals", "Types of Dimensions", "", "", []),
            ("Data Fundamentals", "Star & Snowflake Schema", "", "", []),
            ("Data Fundamentals", "Fact Constellation Schema", "", "", []),
            ("Data Fundamentals", "What is a Datawarehouse?", "", "", []),
            ("Data Fundamentals", "Difference b/w Data Base and Datawarehouse", "", "", []),
            ("Data Fundamentals", "What is Data Mart", "", "", []),
            ("Data Fundamentals", "What is Data Lake", "", "", []),
            ("Data Fundamentals", "ETL Pipeline", "", "", []),
            ("Data Fundamentals", "ETL vs ELT", "", "", []),
            ("Data Fundamentals", "What is Data Modeling", "", "", []),
            ("Data Fundamentals", "Medallion Architecture", "", "", []),
            ("Data Fundamentals", "Change Data Capture(CDC)", "", "", []),
            ("Data Fundamentals", "Slowly Changing Dimension (SCD)", "What is SCD, Types of SCD", "", []),
            ("Data Fundamentals", "Normalization & De-Normalization", "", "", []),
            ("Data Fundamentals", "NoSQL Databases", "", "", []),
            ("Data Fundamentals", "Data Quality and Governance", "", "", []),
            ("Data Fundamentals", "Query Execution Plan", "", "", []),
        ],
    },
]

# Exact rows (rows 2-55) from the "Online Resource" worksheet: (Technology, Topic, Sub Topics, Links)
ONLINE_RESOURCES: list[tuple[str, str, str, list[str]]] = [
    ("SQL", "Tables and Database", "", []),
    ("SQL", "Data types in SQL", "", ["https://www.tpointtech.com/sql-data-types"]),
    ("SQL", "SQL Operators", "", ["https://www.tpointtech.com/sql-operators"]),
    ("SQL", "Types of SQL Commands", "DQL, DDL, DML, TCL, DCL", ["https://www.youtube.com/watch?v=6eiGB5f_4EQ&list=PLrL_PSQ6q063x8ssXJKYNNQ68k8jxbqF0&index=2"]),
    ("SQL", "SQL DDL Commands", "Create, Drop, Alter, Truncate, Rename", ["https://www.tpointtech.com/ddl-commands-in-sql"]),
    ("SQL", "SQL DML Commands", "Insert, Update, Delete", ["https://www.tpointtech.com/dml-commands-in-sql"]),
    ("SQL", "Null handling", "", ["https://www.youtube.com/watch?v=vWkfGv7dJzE"]),
    ("SQL", "String Functions", "", ["https://www.tpointtech.com/sql-string-functions"]),
    ("SQL", "Set Operators", "Union, Union All, Except, Minus, Intersect", [
        "https://learnsql.com/blog/introducing-sql-set-operators-union-union-minus-intersect/",
        "https://docs.exasol.com/db/latest/sql/table_operators.htm#:~:text=Purpose,without%20duplicates%20from%20two%20subqueries.",
        "https://www.tpointtech.com/set-operators-in-sql",
    ]),
    ("SQL", "Where Clause", "", ["https://www.tpointtech.com/sql-where", "https://www.youtube.com/watch?v=FIsTyMX3SnU"]),
    ("SQL", "Aliases", "", ["https://www.w3schools.com/sql/sql_alias.asp"]),
    ("SQL", "Aggregate Functions", "", ["https://www.tpointtech.com/dbms-sql-aggregate-function"]),
    ("SQL", "Order by, Group by", "", ["https://www.tpointtech.com/group-by-vs-order-by"]),
    ("SQL", "Having and where vs having", "", ["https://www.tpointtech.com/having-clause-in-sql", "https://www.tpointtech.com/where-vs-having"]),
    ("SQL", "Keys", "Primary, Candidate, Super, Foreign, Alternate, Composite, Artificial, and Surrogate", ["https://www.tpointtech.com/dbms-keys"]),
    ("SQL", "Constraints", "Not null, Unique, Primary Key, Foreign Key, Check, Default, and Create Index", ["https://www.tpointtech.com/constraints-in-sql"]),
    ("SQL", "Cross Join", "", ["https://www.tpointtech.com/sql-cross-join"]),
    ("SQL", "Joins", "Left, Right, Inner, and Self", ["https://www.geeksforgeeks.org/sql-join-set-1-inner-left-right-and-full-joins/"]),
    ("SQL", "Window Functions", "Aggregate window function, Rank window function, Value window function", [
        "https://www.tpointtech.com/sql-server-window-functions",
        "https://www.geeksforgeeks.org/sql/window-functions-in-sql/",
        "https://www.stratascratch.com/blog/the-ultimate-guide-to-sql-window-functions",
    ]),
    ("SQL", "CASE Statement", "", [
        "https://www.tpointtech.com/sql-server-case",
        "https://www.geeksforgeeks.org/sql/sql-case-statement/",
        "https://www.tutorialspoint.com/sql/sql-case.htm",
    ]),
    ("SQL", "Synonyms", "", [
        "https://www.tpointtech.com/synonyms-in-sql",
        "https://www.geeksforgeeks.org/sql-server/synonyms-in-sql-server/",
        "https://codingsight.com/synonyms-in-sql-server-an-overview/",
    ]),
    ("SQL", "Views", "", [
        "https://www.tpointtech.com/sql-view",
        "https://www.tutorialtpoint.net/2023/04/sql-views-and-types-of-views.html",
        "https://www.tutorialspoint.com/sql/sql-using-views.htm",
    ]),
    ("SQL", "Materialized Views", "", [
        "https://www.tpointtech.com/materialized-view-vs-view",
        "https://www.tutorialspoint.com/difference-between-views-and-materialized-views-in-sql",
        "https://www.geeksforgeeks.org/difference-between-view-and-materialized-view/",
    ]),
    ("SQL", "Temp Table", "", [
        "https://www.tpointtech.com/sql-temporary-tables",
        "https://www.scaler.com/topics/temporary-table-in-sql/",
        "https://learn.microsoft.com/en-us/sql/t-sql/statements/create-table-transact-sql?view=sql-server-ver16#local-temporary-tables",
    ]),
    ("SQL", "Upsert/Merge", "", [
        "https://www.tpointtech.com/merge-statement-in-sql",
        "https://www.geeksforgeeks.org/sql/merge-statement-sql-explained/",
        "https://learn.microsoft.com/en-us/sql/t-sql/statements/merge-transact-sql?view=sql-server-ver16",
    ]),
    ("SQL", "CTE", "", ["https://www.tpointtech.com/common-table-expression-in-sql-server"]),
    ("SQL", "Sub Queries", "", ["https://www.tpointtech.com/sql-subquery"]),
    ("SQL", "Types of Sub Queries", "Single row, Multiple row, Multiple column, Correlated, Nested", ["https://www.scaler.com/topics/sql/types-of-subqueries-in-sql/"]),
    ("SQL", "CTE vs Sub queries vs Temp table", "", ["https://favtutor.com/blogs/cte-vs-subquery-sql"]),
    ("SQL", "SQL TCL and DCL Commands", "", ["https://www.tpointtech.com/dbms-sql-command"]),
    ("Python", "Basic Data Types", "", [
        "https://www.tpointtech.com/python-data-types",
        "https://www.digitalocean.com/community/tutorials/python-data-types",
    ]),
    ("Python", "Variables", "", [
        "https://www.tpointtech.com/python-variables",
        "https://www.geeksforgeeks.org/python-variables/",
    ]),
    ("Python", "Literals", "", [
        "https://www.tpointtech.com/python-literals",
        "https://www.geeksforgeeks.org/literals-in-python/",
        "https://www.scaler.com/topics/python/literals-in-python/",
    ]),
    ("Python", "Comments", "", [
        "https://www.tpointtech.com/python-comments",
        "https://www.w3schools.com/python/python_comments.asp",
    ]),
    ("Python", "Operators", "", [
        "https://www.tpointtech.com/python-operators",
        "https://www.geeksforgeeks.org/python-operators/",
    ]),
    ("Python", "String", "String Formatting, String Operations, String Functions", [
        "https://www.tpointtech.com/python-strings",
        "https://www.w3schools.com/python/python_strings.asp",
        "https://developers.google.com/edu/python/strings",
    ]),
    ("Python", "Regex", "", [
        "https://www.w3schools.com/python/python_regex.asp",
        "https://www.geeksforgeeks.org/regular-expression-python-examples/",
        "https://docs.python.org/3/howto/regex.html",
    ]),
    ("Python", "Control Structures", "Decision control statements and Loops", [
        "https://www.tpointtech.com/control-structures-in-python",
        "https://www.educative.io/answers/what-are-control-flow-statements-in-python",
    ]),
    ("Python", "Control Structures", "Break, Continue, and Pass", [
        "https://www.tpointtech.com/python-break",
        "https://www.tpointtech.com/python-continue",
        "https://www.tpointtech.com/python-pass",
        "https://www.geeksforgeeks.org/break-continue-and-pass-in-python/",
        "https://www.digitalocean.com/community/tutorials/how-to-use-break-continue-and-pass-statements-when-working-with-loops-in-python-3",
    ]),
    ("Python", "Lists", "", [
        "https://www.tpointtech.com/python-lists",
        "https://www.digitalocean.com/community/tutorials/understanding-lists-in-python-3",
    ]),
    ("Python", "Tuples", "", [
        "https://www.tpointtech.com/python-tuples",
        "https://www.tpointtech.com/python-list-vs-tuple",
        "https://www.geeksforgeeks.org/python-tuples/",
        "https://realpython.com/python-tuple/",
    ]),
    ("Python", "Sets", "", [
        "https://www.tpointtech.com/python-set",
        "https://www.geeksforgeeks.org/python-sets/",
    ]),
    ("Python", "Dictionary", "", [
        "https://www.tpointtech.com/python-dictionary",
        "https://www.geeksforgeeks.org/python-dictionary/",
        "https://realpython.com/python-dicts/",
    ]),
    ("Python", "Exceptions", "", [
        "https://www.tpointtech.com/python-exception-handling",
        "https://www.geeksforgeeks.org/python-exception-handling/",
    ]),
    ("Python", "List Comprehension", "", [
        "https://www.tpointtech.com/python-list-comprehension",
        "https://www.digitalocean.com/community/tutorials/understanding-list-comprehensions-in-python-3",
        "https://www.datacamp.com/tutorial/python-list-comprehension",
    ]),
    ("Python", "Built-In Functions", "", [
        "https://www.tpointtech.com/python-built-in-functions",
        "https://www.wscubetech.com/resources/python/built-in-function",
    ]),
    ("Python", "User Defined Functions", "", [
        "https://www.tpointtech.com/python-functions",
        "https://www.geeksforgeeks.org/python-user-defined-functions/",
    ]),
    ("Python", "Lambda Functions", "", [
        "https://www.tpointtech.com/python-lambda-functions",
        "https://www.w3schools.com/python/python_lambda.asp",
        "https://www.geeksforgeeks.org/python-lambda/",
    ]),
    ("Python", "Numpy", "Creation, Indexing, Slicing, Data Types, Shape, Reshape, Iteration, Join, Split, Search, Sort, and Filter", [
        "https://www.w3schools.com/python/numpy/numpy_intro.asp",
        "https://realpython.com/numpy-tutorial/",
    ]),
    ("Python", "Pandas", "Creation, Indexing, Slicing, Functions, and Operations", [
        "https://www.geeksforgeeks.org/pandas-tutorial/?ref=lbp",
        "https://www.tpointtech.com/python-pandas",
        "https://www.tpointtech.com/pandas-vs-numpy",
        "https://pandas.pydata.org/docs/user_guide/10min.html",
        "https://www.geeksforgeeks.org/pandas-tutorial/",
    ]),
    ("Python", "Matplotlib", "All the available charts", [
        "https://www.tpointtech.com/matplotlib",
        "https://www.geeksforgeeks.org/matplotlib-tutorial/",
        "https://www.w3schools.com/python/matplotlib_intro.asp",
    ]),
    ("Python", "Seaborn", "All the available charts", ["https://www.geeksforgeeks.org/python-seaborn-tutorial/"]),
    ("Python", "Plotly", "", ["https://www.geeksforgeeks.org/python-plotly-tutorial/"]),
    ("Python", "File Handling", "", [
        "https://www.geeksforgeeks.org/file-handling-python/",
        "https://www.digitalocean.com/community/tutorials/python-read-file-open-write-delete-copy",
    ]),
]

_TOPIC_ALIAS_MAP = {
    "materilized views": "materialized views",
    "having vs where": "having and where vs having",
    "file operations": "file handling",
}


def _normalize_topic(tech: str, topic: str) -> tuple[str, str]:
    t_norm = topic.strip().lower()
    t_norm = _TOPIC_ALIAS_MAP.get(t_norm, t_norm)
    return tech.strip().lower(), t_norm


def render_weekly_material_markdown(
    *,
    week_number: int,
    title: str,
    week_start_date: date,
    technologies: str,
    objectives: str,
    instructions: str,
    topics: list[tuple[str, str, str, str, list[str]]],
) -> str:
    lines = [
        f"# Week {week_number}: {title}",
        f"**Week Start Date (Working Day):** {week_start_date.isoformat()}",
        f"**Technologies:** {technologies}",
        "",
        "## Learning Objectives",
        objectives,
        "",
        "## Weekly Study Instructions",
        instructions,
        "",
        "## Topics & Subtopics",
    ]
    for tech, topic_name, subtopics_text, comments, urls in topics:
        lines.append(f"### {tech} — {topic_name}")
        if subtopics_text:
            lines.append(f"- **Subtopics:** {subtopics_text}")
        if comments:
            lines.append(f"- **Notes:** {comments}")
        for idx, url in enumerate(urls, start=1):
            lines.append(f"- **Reference {idx}:** {url}")
        lines.append("")
    return "\n".join(lines).strip()


def seed_workbook_curriculum(
    db: Session,
    *,
    batch_start_date: date | None = None,
    programme_year: int = 2027,
) -> int:
    """Idempotently populate learning_weeks, learning_topics, and learning_resources
    from all 4 sheets of Training Material(1).xlsx without overwriting existing customized weeks.
    """
    existing_weeks = {
        w.week_number for w in db.scalars(select(LearningWeek)).all()
    }
    if existing_weeks:
        return 0

    anchor = batch_start_date or first_working_day_of_february(programme_year)
    resource_lookup: dict[tuple[str, str], list[str]] = {}
    for tech, tname, _sub, urls in ONLINE_RESOURCES:
        key = _normalize_topic(tech, tname)
        bucket = resource_lookup.setdefault(key, [])
        for u in urls:
            if u not in bucket:
                bucket.append(u)

    created_weeks = 0
    topic_by_norm: dict[tuple[str, str], LearningTopic] = {}

    for wk in WORKBOOK_CURRICULUM:
        wk_num = wk["week_number"]
        sheet_name = wk["source_sheet"]
        cal = compute_week_working_dates(anchor, wk_num)
        enriched_topics: list[tuple[str, str, str, str, list[str]]] = []
        for tech, tname, sub_txt, comments, inline_urls in wk["topics"]:
            matched_urls = list(inline_urls)
            for u in resource_lookup.get(_normalize_topic(tech, tname), []):
                if u not in matched_urls:
                    matched_urls.append(u)
            enriched_topics.append((tech, tname, sub_txt, comments, matched_urls))

        material_md = render_weekly_material_markdown(
            week_number=wk_num,
            title=wk["title"],
            week_start_date=cal["week_start_date"],
            technologies=wk["technologies"],
            objectives=wk["learning_objectives"],
            instructions=wk["study_instructions"],
            topics=enriched_topics,
        )

        week_row = LearningWeek(
            week_number=wk_num,
            title=wk["title"],
            programme_year=programme_year,
            week_start_date=cal["week_start_date"],
            technologies=wk["technologies"],
            learning_objectives=wk["learning_objectives"],
            study_instructions=wk["study_instructions"],
            material_markdown=material_md,
            is_published=True,
        )
        db.add(week_row)
        db.flush()

        for order_idx, (tech, tname, sub_txt, comments, urls) in enumerate(enriched_topics, start=1):
            topic_row = LearningTopic(
                week_id=week_row.id,
                source_sheet=sheet_name,
                technology=tech,
                topic_name=tname,
                subtopics_text=sub_txt,
                comments=comments,
                display_order=order_idx,
            )
            db.add(topic_row)
            db.flush()
            topic_by_norm[_normalize_topic(tech, tname)] = topic_row

            for r_idx, url in enumerate(urls, start=1):
                res_source = sheet_name if url in dict.fromkeys(
                    next((x[4] for x in wk["topics"] if x[0] == tech and x[1] == tname), [])
                ) else SHEET_ONLINE_RES
                db.add(
                    LearningResource(
                        topic_id=topic_row.id,
                        source_sheet=res_source,
                        technology=tech,
                        topic_name=tname,
                        subtopics_text=sub_txt,
                        title=f"{tname} — Reference {r_idx}",
                        url=url,
                        display_order=r_idx,
                    )
                )
        created_weeks += 1

    # Ensure Online Resource rows with 0 URLs (e.g. "Tables and Database") are also visible
    # in the Online Resource sheet query via LearningResource metadata
    for row_idx, (tech, tname, sub_txt, urls) in enumerate(ONLINE_RESOURCES, start=1):
        if not urls:
            matched_topic = topic_by_norm.get(_normalize_topic(tech, tname))
            db.add(
                LearningResource(
                    topic_id=matched_topic.id if matched_topic else None,
                    source_sheet=SHEET_ONLINE_RES,
                    technology=tech,
                    topic_name=tname,
                    subtopics_text=sub_txt,
                    title=f"{tname} (No external link)",
                    url="",
                    display_order=row_idx,
                )
            )

    db.commit()
    return created_weeks
