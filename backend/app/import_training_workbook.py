"""Idempotent CLI to import Training_Material.xlsx into PostgreSQL without committing files.

Usage:
    python -m app.import_training_workbook path/to/Training_Material.xlsx
"""

import argparse
from datetime import date
import json
import sys

from app.database import get_session_factory
from app.services.curriculum_extractor import import_training_workbook


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Idempotently import curriculum weeks, topics, and links from an Excel workbook."
    )
    parser.add_argument(
        "workbook_path",
        nargs="?",
        default=None,
        help="Path to the .xlsx workbook (defaults to TRAINING_MATERIAL_PATH from .env).",
    )
    parser.add_argument(
        "--start-date",
        default=None,
        help="Optional ISO cohort start date (YYYY-MM-DD) for week date computation.",
    )
    parser.add_argument(
        "--year",
        type=int,
        default=2027,
        help="Programme year when calculating default week dates (default: 2027).",
    )
    args = parser.parse_args(argv)

    start_anchor = date.fromisoformat(args.start_date) if args.start_date else None
    session_factory = get_session_factory()
    with session_factory() as db:
        result = import_training_workbook(
            db,
            workbook_path=args.workbook_path,
            batch_start_date=start_anchor,
            programme_year=args.year,
        )
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
