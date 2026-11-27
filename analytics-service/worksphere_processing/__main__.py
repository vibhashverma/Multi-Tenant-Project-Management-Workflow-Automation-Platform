"""Command-line interface.

    python -m worksphere_processing INPUT [--format csv|json|jsonl] [--as-of ISO]
                                         [--out DIR] [--reports csv,json] [--max-issues N]

Exit codes: 0 success (possibly with skipped rows), 2 unusable input / usage error.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from .pipeline import process_file
from .readers import InputFormatError


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="worksphere_processing", description="Process a WorkSphere task-activity export.")
    parser.add_argument("input", type=Path, help="CSV, JSON array or JSON Lines export")
    parser.add_argument("--format", choices=["csv", "json", "jsonl"], help="override format detection")
    parser.add_argument("--as-of", help="reference time for overdue detection (ISO-8601, default now)")
    parser.add_argument("--out", type=Path, default=Path("reports"), help="output directory (default ./reports)")
    parser.add_argument("--reports", default="csv,json", help="report formats to write (csv,json)")
    parser.add_argument("--max-issues", type=int, default=1000, help="maximum validation issues to keep")
    args = parser.parse_args(argv)

    if not args.input.exists():
        print(f"error: input file not found: {args.input}", file=sys.stderr)
        return 2
    started = time.perf_counter()
    try:
        result = process_file(args.input, fmt=args.format, as_of=args.as_of, max_issues=args.max_issues)
    except InputFormatError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except ValueError as exc:  # e.g. bad --as-of
        print(f"error: {exc}", file=sys.stderr)
        return 2
    files = result.write_reports(args.out, formats=[f.strip() for f in args.reports.split(",") if f.strip()])
    elapsed = time.perf_counter() - started
    v = result.validation
    print(
        json.dumps(
            {
                "input": str(args.input),
                "elapsed_seconds": round(elapsed, 3),
                "rows_per_second": round(v["rows_read"] / elapsed) if elapsed else None,
                "validation": v,
                "totals": result.report["totals"],
                "reports": [str(f) for f in files],
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
