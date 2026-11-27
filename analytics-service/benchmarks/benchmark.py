"""Correctness and performance benchmark for worksphere_processing.

    python benchmarks/benchmark.py [--rows 200000] [--out ../evidence/assessment-05/benchmark-results.json]

1. Correctness: on a 20k-row dataset, compare the streaming pipeline against an
   independent, deliberately naive implementation that loads everything into
   memory. Both must produce identical per-assignee and per-project numbers.
2. Performance/memory: for increasing row counts, measure wall time and
   tracemalloc peak. A streaming implementation shows peak memory growing with
   the number of distinct *tasks*, while the naive version grows with *rows*.
"""

from __future__ import annotations

import argparse
import csv
import json
import platform
import sys
import tempfile
import time
import tracemalloc
from collections import defaultdict
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from benchmarks.generate import FIELDS, generate  # noqa: E402
from worksphere_processing import process_file  # noqa: E402

AS_OF = "2026-11-27T00:00:00Z"


def write_csv(path: Path, rows: int, invalid_rate: float = 0.0) -> None:
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=FIELDS)
        w.writeheader()
        for r in generate(rows, seed=7, invalid_rate=invalid_rate):
            w.writerow(r)


def naive(path: Path) -> dict:
    """Independent reference: load every row into memory, then compute."""
    with path.open(encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    by_task = defaultdict(list)
    for r in rows:
        by_task[r["task_id"]].append(r)
    completed = defaultdict(int)
    project_total = defaultdict(int)
    project_done = defaultdict(int)
    for evs in by_task.values():
        evs.sort(key=lambda e: e["occurred_at"])
        statuses = [e for e in evs if e["status"]]
        final = statuses[-1]["status"] if statuses else "TODO"
        assignee = next((e["assignee_id"] for e in reversed(evs) if e["event_type"] in ("created", "assigned") and e["assignee_id"]), None)
        project_total[evs[0]["project_id"]] += 1
        if final == "DONE":
            project_done[evs[0]["project_id"]] += 1
            if assignee:
                completed[assignee] += 1
    return {
        "completed_by_assignee": dict(completed),
        "project_total": dict(project_total),
        "project_done": dict(project_done),
        "rows": len(rows),
    }


def measure(fn, *args):
    tracemalloc.start()
    t0 = time.perf_counter()
    out = fn(*args)
    elapsed = time.perf_counter() - t0
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    return out, elapsed, peak / (1024 * 1024)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rows", type=int, nargs="*", default=[20_000, 100_000, 200_000])
    ap.add_argument("--out", type=Path)
    a = ap.parse_args()

    results: dict = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "python": sys.version.split()[0],
        "platform": platform.platform(),
        "correctness": {},
        "performance": [],
    }
    with tempfile.TemporaryDirectory() as tmp:
        small = Path(tmp) / "correctness.csv"
        write_csv(small, 20_000)
        stream = process_file(small, as_of=AS_OF)
        ref = naive(small)
        s_completed = {p["assignee_id"]: p["tasks_completed"] for p in stream.report["people"] if p["tasks_completed"]}
        s_total = {p["project_id"]: p["total_tasks"] for p in stream.report["projects"]}
        s_done = {p["project_id"]: p["completed"] for p in stream.report["projects"]}
        checks = {
            "completed_by_assignee_match": s_completed == ref["completed_by_assignee"],
            "project_totals_match": s_total == ref["project_total"],
            "project_completed_match": s_done == ref["project_done"],
            "row_count_match": stream.validation["rows_read"] == ref["rows"],
        }
        results["correctness"] = {"rows": 20_000, **checks, "all_passed": all(checks.values())}
        print("correctness:", json.dumps(results["correctness"]))

        for n in a.rows:
            path = Path(tmp) / f"bench-{n}.csv"
            write_csv(path, n)
            size_mb = path.stat().st_size / (1024 * 1024)
            res, t_stream, m_stream = measure(process_file, path, None, AS_OF)
            _, t_naive, m_naive = measure(naive, path)
            row = {
                "rows": n,
                "file_mb": round(size_mb, 1),
                "distinct_tasks": res.report["totals"]["tasks"],
                "streaming_seconds": round(t_stream, 2),
                "streaming_rows_per_second": round(n / t_stream),
                "streaming_peak_mb": round(m_stream, 1),
                "naive_seconds": round(t_naive, 2),
                "naive_peak_mb": round(m_naive, 1),
            }
            results["performance"].append(row)
            print("performance:", json.dumps(row))

    if a.out:
        a.out.parent.mkdir(parents=True, exist_ok=True)
        a.out.write_text(json.dumps(results, indent=2))
        print(f"results written to {a.out}")
    if not results["correctness"]["all_passed"]:
        raise SystemExit("correctness check FAILED")


if __name__ == "__main__":
    main()
