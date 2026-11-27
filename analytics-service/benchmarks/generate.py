"""Deterministic synthetic task-activity export generator (streams rows to disk).

    python benchmarks/generate.py OUT.csv --rows 1000000 [--seed 42] [--invalid-rate 0.001]
    python benchmarks/generate.py OUT.jsonl --rows 100000

All data is synthetic (ids like task-000123, user-007); no real people or records.
"""

from __future__ import annotations

import argparse
import csv
import json
import random
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Dict, Iterator

FIELDS = [
    "event_id",
    "task_id",
    "project_id",
    "event_type",
    "occurred_at",
    "actor_id",
    "assignee_id",
    "status",
    "from_status",
    "priority",
    "due_date",
    "estimate_hours",
]
FLOW = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"]
BASE = datetime(2026, 9, 1, tzinfo=UTC)


def generate(rows: int, seed: int = 42, invalid_rate: float = 0.0) -> Iterator[Dict[str, str]]:
    rnd = random.Random(seed)
    users = [f"user-{i:03d}" for i in range(1, 41)]
    projects = [f"proj-{i:02d}" for i in range(1, 9)]
    emitted = 0
    task_no = 0
    while emitted < rows:
        task_no += 1
        task = f"task-{task_no:07d}"
        project = rnd.choice(projects)
        assignee = rnd.choice(users)
        priority = rnd.choice(["LOW", "MEDIUM", "MEDIUM", "HIGH", "URGENT"])
        t = BASE + timedelta(minutes=rnd.randint(0, 60 * 24 * 80))
        due = t + timedelta(days=rnd.randint(1, 30))
        steps = rnd.choice([1, 2, 3, 4, 4, 4])  # how far through the flow this task got
        events = [
            {"event_type": "created", "status": "TODO", "assignee_id": assignee, "actor_id": rnd.choice(users)},
        ]
        prev = "TODO"
        for s in FLOW[1:steps]:
            events.append({"event_type": "status_changed", "from_status": prev, "status": s, "actor_id": assignee})
            prev = s
        for _ in range(rnd.randint(0, 3)):
            events.append({"event_type": "commented", "actor_id": rnd.choice(users)})
        for ev in events:
            if emitted >= rows:
                return
            t += timedelta(hours=rnd.uniform(0.5, 72))
            emitted += 1
            row = {
                "event_id": f"evt-{emitted:09d}",
                "task_id": task,
                "project_id": project,
                "occurred_at": t.isoformat().replace("+00:00", "Z"),
                "priority": priority,
                "due_date": due.isoformat().replace("+00:00", "Z"),
                "estimate_hours": f"{rnd.choice([1, 2, 3, 5, 8, 13])}",
                "actor_id": "",
                "assignee_id": "",
                "status": "",
                "from_status": "",
                **ev,
            }
            if invalid_rate and rnd.random() < invalid_rate:
                corruption = rnd.choice(["bad_date", "bad_status", "missing_task", "duplicate"])
                if corruption == "bad_date":
                    row["occurred_at"] = "not-a-date"
                elif corruption == "bad_status":
                    row["status"], row["event_type"] = "FINISHED", "status_changed"
                elif corruption == "missing_task":
                    row["task_id"] = ""
                else:
                    row["event_id"] = f"evt-{max(1, emitted - 1):09d}"
            yield row


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--rows", type=int, default=100_000)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--invalid-rate", type=float, default=0.0)
    a = ap.parse_args()
    a.out.parent.mkdir(parents=True, exist_ok=True)
    suffix = a.out.suffix.lower()
    with a.out.open("w", encoding="utf-8", newline="") as fh:
        if suffix == ".csv":
            w = csv.DictWriter(fh, fieldnames=FIELDS)
            w.writeheader()
            for r in generate(a.rows, a.seed, a.invalid_rate):
                w.writerow(r)
        elif suffix in {".jsonl", ".ndjson"}:
            for r in generate(a.rows, a.seed, a.invalid_rate):
                fh.write(json.dumps({k: v for k, v in r.items() if v != ""}) + "\n")
        elif suffix == ".json":
            fh.write("[\n")
            for i, r in enumerate(generate(a.rows, a.seed, a.invalid_rate)):
                fh.write(("," if i else "") + json.dumps({k: v for k, v in r.items() if v != ""}) + "\n")
            fh.write("]\n")
        else:
            raise SystemExit("output must end in .csv, .json or .jsonl")
    print(f"wrote {a.rows} rows to {a.out}")


if __name__ == "__main__":
    main()
