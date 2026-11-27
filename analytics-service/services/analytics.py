"""Pure analytics computations (no I/O). Each function: AnalyticsRequest → response model.

Formulas are documented in docs/assessments/assessment-06/README.md and are
covered by unit tests with hand-computed expectations.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Dict, List, Literal, Optional

from schemas.analytics import (
    OPEN,
    AnalyticsRequest,
    CycleTimeResponse,
    DeliveryResponse,
    Distribution,
    MemberProductivity,
    MemberWorkload,
    OverdueResponse,
    OverdueTask,
    ProductivityResponse,
    ProjectHealth,
    ProjectHealthResponse,
    TaskIn,
    WorkloadResponse,
)
from worksphere_processing.metrics import distribution, hours_between, ratio


def _utc(d: Optional[datetime]) -> datetime:
    """Normalise to UTC. Callers only pass values they have already checked for None."""
    if d is None:
        raise ValueError("expected a datetime, got None")
    return d.astimezone(UTC)


LoadLevel = Literal["IDLE", "LOW", "BALANCED", "HIGH", "OVERLOADED"]
Health = Literal["ON_TRACK", "AT_RISK", "OFF_TRACK", "NO_DATA"]


def _is_overdue(t: TaskIn, as_of: datetime) -> bool:
    return t.status in OPEN and t.due_date is not None and _utc(t.due_date) < as_of


def _in_window(t: TaskIn, as_of: datetime, days: int) -> bool:
    return t.status == "DONE" and t.completed_at is not None and _utc(t.completed_at) >= as_of - timedelta(days=days)


# ── Project health ───────────────────────────────────────────────────────────
#   healthScore = 100 − 40·overdueRatio − 20·blockedRatio − 40·max(0, −scheduleVariance)
#   (clamped to 0..100; ON_TRACK ≥ 75, AT_RISK ≥ 50, else OFF_TRACK;
#    a project past its due date with open work is always OFF_TRACK.)


def project_health(req: AnalyticsRequest) -> ProjectHealthResponse:
    as_of = _utc(req.as_of)
    by_project: Dict[str, List[TaskIn]] = defaultdict(list)
    for t in req.tasks:
        by_project[t.project_id].append(t)
    out = []
    for p in req.projects:
        tasks = [t for t in by_project.get(p.id, []) if t.status != "CANCELLED"]
        total = len(tasks)
        done = sum(1 for t in tasks if t.status == "DONE")
        open_ = total - done
        overdue = sum(1 for t in tasks if _is_overdue(t, as_of))
        blocked = sum(1 for t in tasks if t.status == "BLOCKED")
        recent = sum(1 for t in tasks if _in_window(t, as_of, 14))
        completion = ratio(done, total)
        overdue_r, blocked_r = ratio(overdue, open_), ratio(blocked, open_)
        elapsed: Optional[float] = None
        variance: Optional[float] = None
        if p.start_date and p.due_date and p.due_date > p.start_date:
            start = datetime.combine(p.start_date, datetime.min.time(), tzinfo=UTC)
            end = datetime.combine(p.due_date, datetime.min.time(), tzinfo=UTC)
            elapsed = round(min(1.0, max(0.0, (as_of - start) / (end - start))), 4)
            variance = round(completion - elapsed, 4)
        reasons: List[str] = []
        if total == 0:
            score: Optional[int] = None
            health: Health = "NO_DATA"
        else:
            raw = 100 - 40 * overdue_r - 20 * blocked_r - 40 * max(0.0, -(variance or 0.0))
            score = int(round(min(100, max(0, raw))))
            past_due = p.due_date is not None and as_of.date() > p.due_date and open_ > 0
            health = "OFF_TRACK" if past_due or score < 50 else "AT_RISK" if score < 75 else "ON_TRACK"
            if overdue:
                reasons.append(f"{overdue} overdue task(s)")
            if blocked:
                reasons.append(f"{blocked} blocked task(s)")
            if variance is not None and variance < -0.1:
                reasons.append(f"behind schedule by {round(-variance * 100)} percentage points")
            if past_due:
                reasons.append("project due date has passed with open work")
        out.append(
            ProjectHealth(
                project_id=p.id,
                key=p.key,
                name=p.name,
                health_score=score,
                health=health,
                total_tasks=total,
                completed_tasks=done,
                open_tasks=open_,
                overdue_tasks=overdue,
                blocked_tasks=blocked,
                completion_rate=completion,
                overdue_ratio=overdue_r,
                blocked_ratio=blocked_r,
                elapsed_ratio=elapsed,
                schedule_variance=variance,
                completed_last_14_days=recent,
                reasons=reasons,
            )
        )
    out.sort(key=lambda h: (h.health_score is None, h.health_score if h.health_score is not None else 0))
    return ProjectHealthResponse(as_of=req.as_of, projects=out)


# ── Workload ─────────────────────────────────────────────────────────────────
#   utilization = Σ(open estimateHours, default DEFAULT_ESTIMATE_HOURS) / weekly capacity
#   IDLE = 0 open; LOW < 0.5; BALANCED ≤ 1.0; HIGH ≤ 1.5; OVERLOADED > 1.5


def workload(req: AnalyticsRequest, capacity: float, default_estimate: float) -> WorkloadResponse:
    as_of = _utc(req.as_of)
    cap = req.capacity_hours_per_week or capacity
    names = {m.user_id: m.name for m in req.members}
    acc: Dict[str, Dict[str, float]] = defaultdict(lambda: defaultdict(float))
    unassigned = 0
    for t in req.tasks:
        if t.status in OPEN and t.assignee_id is None:
            unassigned += 1
        if not t.assignee_id:
            continue
        a = acc[t.assignee_id]
        if t.status in OPEN:
            a["open"] += 1
            a["hours"] += t.estimate_hours if t.estimate_hours is not None else default_estimate
            a["in_progress"] += float(t.status in ("IN_PROGRESS", "IN_REVIEW"))
            a["blocked"] += float(t.status == "BLOCKED")
            if t.due_date is not None:
                due = _utc(t.due_date)
                a["overdue"] += float(due < as_of)
                a["due7"] += float(as_of <= due <= as_of + timedelta(days=7))
        elif _in_window(t, as_of, 14):
            a["done14"] += 1
    members = []
    for uid in sorted(set(names) | set(acc)):
        a = acc.get(uid, defaultdict(float))
        util = round(a["hours"] / cap, 2)
        level: LoadLevel = (
            "IDLE" if a["open"] == 0 else "LOW" if util < 0.5 else "BALANCED" if util <= 1.0 else "HIGH" if util <= 1.5 else "OVERLOADED"
        )
        members.append(
            MemberWorkload(
                user_id=uid,
                name=names.get(uid, "Former member"),
                open_tasks=int(a["open"]),
                in_progress=int(a["in_progress"]),
                blocked=int(a["blocked"]),
                overdue=int(a["overdue"]),
                due_next_7_days=int(a["due7"]),
                open_estimate_hours=round(a["hours"], 1),
                utilization=util,
                load_level=level,
                completed_last_14_days=int(a["done14"]),
            )
        )
    members.sort(key=lambda m: -m.utilization)
    levels: Dict[str, int] = defaultdict(int)
    for m in members:
        levels[m.load_level] += 1
    return WorkloadResponse(
        as_of=req.as_of,
        capacity_hours_per_week=cap,
        members=members,
        unassigned_open_tasks=unassigned,
        summary={
            "members": len(members),
            "byLoadLevel": dict(levels),
            "totalOpenHours": round(sum(m.open_estimate_hours for m in members), 1),
        },
    )


# ── Cycle time ───────────────────────────────────────────────────────────────
#   cycle time = completedAt − startedAt (work time); lead time = completedAt − createdAt


def cycle_time(req: AnalyticsRequest) -> CycleTimeResponse:
    as_of = _utc(req.as_of)
    done = [t for t in req.tasks if _in_window(t, as_of, req.window_days)]
    cycles: List[float] = []
    leads: List[float] = []
    by_priority: Dict[str, List[float]] = defaultdict(list)
    by_project: Dict[str, List[float]] = defaultdict(list)
    for t in done:
        c = hours_between(t.started_at, t.completed_at)
        lead = hours_between(t.created_at, t.completed_at)
        if lead is not None:
            leads.append(lead)
        if c is not None:
            cycles.append(c)
            by_priority[t.priority].append(c)
            by_project[t.project_id].append(c)
    return CycleTimeResponse(
        as_of=req.as_of,
        window_days=req.window_days,
        cycle_time_hours=Distribution.model_validate(distribution(cycles)),
        lead_time_hours=Distribution.model_validate(distribution(leads)),
        by_priority={k: distribution(v) for k, v in sorted(by_priority.items())},
        by_project={k: distribution(v) for k, v in sorted(by_project.items())},
    )


# ── Delivery ─────────────────────────────────────────────────────────────────
#   onTimeRate = completed on/before dueDate ÷ completed tasks that had a dueDate


def delivery(req: AnalyticsRequest) -> DeliveryResponse:
    as_of = _utc(req.as_of)
    done = [t for t in req.tasks if _in_window(t, as_of, req.window_days)]
    with_due = [t for t in done if t.due_date is not None]
    on_time = [t for t in with_due if _utc(t.completed_at) <= _utc(t.due_date)]
    late = [t for t in with_due if _utc(t.completed_at) > _utc(t.due_date)]
    lateness = [hours_between(_utc(t.due_date), _utc(t.completed_at)) or 0.0 for t in late]
    weeks: Dict[str, int] = defaultdict(int)
    for t in done:
        y, w, _ = _utc(t.completed_at).isocalendar()
        weeks[f"{y}-W{w:02d}"] += 1
    proj: Dict[str, Dict[str, int]] = defaultdict(lambda: {"completed": 0, "withDueDate": 0, "onTime": 0})
    for t in done:
        proj[t.project_id]["completed"] += 1
    for t in with_due:
        proj[t.project_id]["withDueDate"] += 1
    for t in on_time:
        proj[t.project_id]["onTime"] += 1
    return DeliveryResponse(
        as_of=req.as_of,
        window_days=req.window_days,
        completed=len(done),
        completed_with_due_date=len(with_due),
        on_time=len(on_time),
        late=len(late),
        on_time_rate=ratio(len(on_time), len(with_due)),
        average_lateness_hours=round(sum(lateness) / len(lateness), 1) if lateness else None,
        weekly_throughput=[{"week": k, "completed": v} for k, v in sorted(weeks.items())],
        by_project=[{"projectId": k, **v, "onTimeRate": ratio(v["onTime"], v["withDueDate"])} for k, v in sorted(proj.items())],
    )


# ── Overdue ──────────────────────────────────────────────────────────────────

AGING = (("1-3 days", 3), ("4-7 days", 7), ("8-14 days", 14), ("15+ days", float("inf")))


def overdue(req: AnalyticsRequest, limit: int = 100) -> OverdueResponse:
    as_of = _utc(req.as_of)
    items = []
    for t in req.tasks:
        if _is_overdue(t, as_of):
            days = round((as_of - _utc(t.due_date)).total_seconds() / 86400, 1)
            items.append(
                OverdueTask(
                    task_id=t.id,
                    project_id=t.project_id,
                    assignee_id=t.assignee_id,
                    priority=t.priority,
                    status=t.status,
                    due_date=_utc(t.due_date),
                    days_overdue=days,
                )
            )
    items.sort(key=lambda o: (-o.days_overdue, o.task_id))
    aging: Dict[str, int] = {name: 0 for name, _ in AGING}
    by_priority: Dict[str, int] = defaultdict(int)
    by_assignee: Dict[str, int] = defaultdict(int)
    by_project: Dict[str, int] = defaultdict(int)
    for o in items:
        bucket = next(name for name, upper in AGING if o.days_overdue <= upper)
        aging[bucket] += 1
        by_priority[o.priority] += 1
        by_assignee[o.assignee_id or "unassigned"] += 1
        by_project[o.project_id] += 1
    return OverdueResponse(
        as_of=req.as_of,
        total=len(items),
        aging=aging,
        by_priority=dict(by_priority),
        by_assignee=dict(by_assignee),
        by_project=dict(by_project),
        tasks=items[:limit],
    )


# ── Productivity ─────────────────────────────────────────────────────────────
#   throughputPerWeek = completed in window ÷ (windowDays / 7)


def productivity(req: AnalyticsRequest) -> ProductivityResponse:
    as_of = _utc(req.as_of)
    weeks = req.window_days / 7
    names = {m.user_id: m.name for m in req.members}
    done = [t for t in req.tasks if _in_window(t, as_of, req.window_days)]
    per: Dict[str, List[TaskIn]] = defaultdict(list)
    for t in done:
        if t.assignee_id:
            per[t.assignee_id].append(t)
    members = []
    for uid in sorted(set(names) | set(per)):
        ts = per.get(uid, [])
        cycles = [c for c in (hours_between(t.started_at, t.completed_at) for t in ts) if c is not None]
        with_due = [t for t in ts if t.due_date is not None]
        on_time = sum(1 for t in with_due if _utc(t.completed_at) <= _utc(t.due_date))
        members.append(
            MemberProductivity(
                user_id=uid,
                name=names.get(uid, "Former member"),
                completed=len(ts),
                throughput_per_week=round(len(ts) / weeks, 2),
                avg_cycle_time_hours=round(sum(cycles) / len(cycles), 1) if cycles else None,
                on_time_rate=ratio(on_time, len(with_due)),
            )
        )
    members.sort(key=lambda m: (-m.completed, m.user_id))
    return ProductivityResponse(
        as_of=req.as_of, window_days=req.window_days, completed=len(done), throughput_per_week=round(len(done) / weeks, 2), members=members
    )
