"""Single-pass aggregation of activity records into productivity metrics."""

from __future__ import annotations

import csv
import json
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Union

from .metrics import StreamingStats, hours_between, ratio
from .models import OPEN_STATUSES, ActivityRecord, EventType, _parse_dt
from .readers import iter_records
from .validation import Validator


@dataclass
class TaskState:
    """Latest known state of one task. One instance per *distinct task*."""

    project_id: str
    assignee_id: Optional[str] = None
    status: str = "TODO"
    status_at: Optional[datetime] = None
    priority: Optional[str] = None
    created_at: Optional[datetime] = None
    first_started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    due_date: Optional[datetime] = None
    events: int = 0


@dataclass
class PersonStats:
    tasks_completed: int = 0
    completed_on_time: int = 0
    completed_with_due_date: int = 0
    comments: int = 0
    events: int = 0
    cycle: StreamingStats = field(default_factory=StreamingStats)
    lead: StreamingStats = field(default_factory=StreamingStats)


class Aggregator:
    """Consumes records one at a time; state is O(tasks + people + days)."""

    def __init__(self) -> None:
        self.tasks: Dict[str, TaskState] = {}
        self.people: Dict[str, PersonStats] = defaultdict(PersonStats)
        self.daily: Dict[str, Dict[str, int]] = defaultdict(lambda: {"events": 0, "completions": 0, "comments": 0})
        self.event_types: Dict[str, int] = defaultdict(int)
        self.first_event: Optional[datetime] = None
        self.last_event: Optional[datetime] = None

    def add(self, r: ActivityRecord) -> None:
        t = self.tasks.get(r.task_id)
        if t is None:
            t = self.tasks[r.task_id] = TaskState(project_id=r.project_id)
        t.events += 1
        self.event_types[r.event_type.value] += 1
        day = r.occurred_at.date().isoformat()
        self.daily[day]["events"] += 1
        self.first_event = r.occurred_at if self.first_event is None else min(self.first_event, r.occurred_at)
        self.last_event = r.occurred_at if self.last_event is None else max(self.last_event, r.occurred_at)
        if r.actor_id:
            self.people[r.actor_id].events += 1

        if r.priority:
            t.priority = r.priority
        if r.due_date is not None or r.event_type is EventType.DUE_DATE_CHANGED:
            t.due_date = r.due_date
        if r.event_type is EventType.CREATED:
            t.created_at = r.occurred_at if t.created_at is None else min(t.created_at, r.occurred_at)
            if r.assignee_id:
                t.assignee_id = r.assignee_id
        elif r.event_type is EventType.ASSIGNED:
            t.assignee_id = r.assignee_id
        elif r.event_type is EventType.COMMENTED:
            self.daily[day]["comments"] += 1
            if r.actor_id:
                self.people[r.actor_id].comments += 1

        if r.status and (t.status_at is None or r.occurred_at >= t.status_at):
            # Records may arrive out of order; the latest timestamp wins.
            t.status, t.status_at = r.status, r.occurred_at
        if r.status == "IN_PROGRESS" and (t.first_started_at is None or r.occurred_at < t.first_started_at):
            t.first_started_at = r.occurred_at
        if r.status == "DONE":
            self.daily[day]["completions"] += 1
            if t.completed_at is None or r.occurred_at > t.completed_at:
                t.completed_at = r.occurred_at

    def finalize(self, as_of: datetime) -> Dict[str, Any]:
        projects: Dict[str, Dict[str, Any]] = defaultdict(
            lambda: {"total_tasks": 0, "completed": 0, "open": 0, "overdue": 0, "cancelled": 0, "_cycle": StreamingStats()}
        )
        open_by_person: Dict[str, int] = defaultdict(int)
        overdue_by_person: Dict[str, int] = defaultdict(int)
        overdue: List[Dict[str, Any]] = []

        for task_id, t in self.tasks.items():
            p = projects[t.project_id]
            p["total_tasks"] += 1
            if t.status == "DONE" and t.completed_at is not None:
                p["completed"] += 1
                cycle = hours_between(t.first_started_at, t.completed_at)
                lead = hours_between(t.created_at, t.completed_at)
                if cycle is not None:
                    p["_cycle"].add(cycle)
                if t.assignee_id:
                    person = self.people[t.assignee_id]
                    person.tasks_completed += 1
                    if cycle is not None:
                        person.cycle.add(cycle)
                    if lead is not None:
                        person.lead.add(lead)
                    if t.due_date is not None:
                        person.completed_with_due_date += 1
                        if t.completed_at <= t.due_date:
                            person.completed_on_time += 1
            elif t.status == "CANCELLED":
                p["cancelled"] += 1
            elif t.status in OPEN_STATUSES:
                p["open"] += 1
                if t.assignee_id:
                    open_by_person[t.assignee_id] += 1
                if t.due_date is not None and t.due_date < as_of:
                    p["overdue"] += 1
                    if t.assignee_id:
                        overdue_by_person[t.assignee_id] += 1
                    overdue.append(
                        {
                            "task_id": task_id,
                            "project_id": t.project_id,
                            "assignee_id": t.assignee_id or "",
                            "status": t.status,
                            "priority": t.priority or "",
                            "due_date": t.due_date.isoformat(),
                            "days_overdue": round((as_of - t.due_date).total_seconds() / 86400, 1),
                        }
                    )

        overdue.sort(key=lambda o: (-o["days_overdue"], o["task_id"]))
        people_rows = []
        for pid in sorted(set(self.people) | set(open_by_person)):
            s = self.people[pid]
            people_rows.append(
                {
                    "assignee_id": pid,
                    "tasks_completed": s.tasks_completed,
                    "avg_cycle_time_hours": s.cycle.to_dict()["mean"],
                    "avg_lead_time_hours": s.lead.to_dict()["mean"],
                    "on_time_completion_rate": ratio(s.completed_on_time, s.completed_with_due_date),
                    "open_tasks": open_by_person.get(pid, 0),
                    "overdue_tasks": overdue_by_person.get(pid, 0),
                    "comments": s.comments,
                    "events": s.events,
                }
            )
        project_rows = []
        for proj_id in sorted(projects):
            p = projects[proj_id]
            cyc = p.pop("_cycle")
            denom = p["total_tasks"] - p["cancelled"]
            project_rows.append(
                {"project_id": proj_id, **p, "completion_rate": ratio(p["completed"], denom), "avg_cycle_time_hours": cyc.to_dict()["mean"]}
            )
        return {
            "people": people_rows,
            "projects": project_rows,
            "overdue": overdue,
            "daily": [{"date": d, **v} for d, v in sorted(self.daily.items())],
            "event_types": dict(sorted(self.event_types.items())),
            "totals": {
                "tasks": len(self.tasks),
                "people": len(people_rows),
                "projects": len(project_rows),
                "overdue_tasks": len(overdue),
                "first_event_at": self.first_event.isoformat() if self.first_event else None,
                "last_event_at": self.last_event.isoformat() if self.last_event else None,
            },
        }


@dataclass
class ProcessingResult:
    as_of: str
    validation: Dict[str, Any]
    issues: List[Dict[str, Any]]
    report: Dict[str, Any]

    def to_dict(self) -> Dict[str, Any]:
        return {"as_of": self.as_of, "validation": self.validation, **self.report, "issues": self.issues}

    def write_reports(self, out_dir: Union[str, Path], formats: Sequence[str] = ("csv", "json")) -> List[Path]:
        out = Path(out_dir)
        out.mkdir(parents=True, exist_ok=True)
        written: List[Path] = []
        if "json" in formats:
            path = out / "report.json"
            with path.open("w", encoding="utf-8") as fh:
                json.dump(self.to_dict(), fh, indent=2)
            written.append(path)
        if "csv" in formats:
            tables = {
                "productivity_by_assignee.csv": self.report["people"],
                "project_summary.csv": self.report["projects"],
                "overdue_tasks.csv": self.report["overdue"],
                "daily_activity.csv": self.report["daily"],
                "validation_issues.csv": self.issues,
            }
            headers = {
                "productivity_by_assignee.csv": [
                    "assignee_id",
                    "tasks_completed",
                    "avg_cycle_time_hours",
                    "avg_lead_time_hours",
                    "on_time_completion_rate",
                    "open_tasks",
                    "overdue_tasks",
                    "comments",
                    "events",
                ],
                "project_summary.csv": [
                    "project_id",
                    "total_tasks",
                    "completed",
                    "open",
                    "overdue",
                    "cancelled",
                    "completion_rate",
                    "avg_cycle_time_hours",
                ],
                "overdue_tasks.csv": ["task_id", "project_id", "assignee_id", "status", "priority", "due_date", "days_overdue"],
                "daily_activity.csv": ["date", "events", "completions", "comments"],
                "validation_issues.csv": ["row", "field", "message", "event_id"],
            }
            for name, rows in tables.items():
                path = out / name
                with path.open("w", encoding="utf-8", newline="") as fh:
                    writer = csv.DictWriter(fh, fieldnames=headers[name], extrasaction="ignore")
                    writer.writeheader()
                    for row in rows:
                        writer.writerow({k: ("" if v is None else v) for k, v in row.items()})
                written.append(path)
        return written


def _as_of(value: Union[str, datetime, None]) -> datetime:
    if value is None:
        return datetime.now(UTC)
    dt = _parse_dt(value)
    assert dt is not None
    return dt


def process_records(
    rows: Iterable[tuple],
    as_of: Union[str, datetime, None] = None,
    max_issues: int = 1000,
) -> ProcessingResult:
    """Process an iterable of ``(row_number, raw_dict)`` (e.g. from :func:`iter_records`)."""
    when = _as_of(as_of)
    validator = Validator(max_issues=max_issues)
    agg = Aggregator()
    for record in validator.stream(rows):
        agg.add(record)
    return ProcessingResult(
        as_of=when.isoformat(),
        validation=validator.summary(),
        issues=[i.to_dict() for i in validator.issues],
        report=agg.finalize(when),
    )


def process_file(
    path: Union[str, Path], fmt: Optional[str] = None, as_of: Union[str, datetime, None] = None, max_issues: int = 1000
) -> ProcessingResult:
    return process_records(iter_records(path, fmt), as_of=as_of, max_issues=max_issues)
