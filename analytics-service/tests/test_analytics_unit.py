"""Assessment 06 — analytics computations with hand-computed expectations."""

import pytest
from pydantic import ValidationError

from schemas.analytics import AnalyticsRequest
from services import analytics as svc


@pytest.fixture
def req(dataset):
    return AnalyticsRequest.model_validate(dataset)


def test_project_health(req):
    res = {p.project_id: p for p in svc.project_health(req).projects}
    p1 = res["p1"]
    # 4 non-cancelled tasks: 2 done, 2 open (t3 overdue+blocked, t4 not yet due)
    assert (p1.total_tasks, p1.completed_tasks, p1.open_tasks, p1.overdue_tasks, p1.blocked_tasks) == (4, 2, 2, 1, 1)
    assert p1.completion_rate == 0.5 and p1.overdue_ratio == 0.5 and p1.blocked_ratio == 0.5
    # schedule: Nov 1 → Dec 21 (50 days), 26 days elapsed → 0.52; variance = 0.5 − 0.52 = −0.02
    assert p1.elapsed_ratio == 0.52 and p1.schedule_variance == -0.02
    # 100 − 40·0.5 − 20·0.5 − 40·0.02 = 69.2 → 69 → AT_RISK
    assert p1.health_score == 69 and p1.health == "AT_RISK"
    assert "1 overdue task(s)" in p1.reasons
    assert res["p3"].health == "NO_DATA" and res["p3"].health_score is None
    # p2: one open overdue task → 100 − 40 = 60 → AT_RISK
    assert res["p2"].health_score == 60


def test_workload(req):
    res = svc.workload(req, capacity=40, default_estimate=4)
    m = {x.user_id: x for x in res.members}
    assert m["u2"].open_tasks == 2 and m["u2"].open_estimate_hours == 70 and m["u2"].utilization == 1.75
    assert m["u2"].load_level == "OVERLOADED" and m["u2"].overdue == 1 and m["u2"].blocked == 1 and m["u2"].due_next_7_days == 1
    assert m["u1"].load_level == "IDLE" and m["u1"].completed_last_14_days == 1  # t2 completed Nov 22
    assert m["u3"].open_tasks == 0
    assert res.unassigned_open_tasks == 1
    assert res.members[0].user_id == "u2"  # sorted by utilization


def test_workload_capacity_override(dataset):
    dataset["capacityHoursPerWeek"] = 80
    res = svc.workload(AnalyticsRequest.model_validate(dataset), capacity=40, default_estimate=4)
    assert next(m for m in res.members if m.user_id == "u2").load_level == "BALANCED"


def test_cycle_time(req):
    res = svc.cycle_time(req)
    # t1: 24h cycle, 48h lead; t2: 48h cycle, 288h lead
    assert res.cycle_time_hours.count == 2 and res.cycle_time_hours.mean == 36 and res.cycle_time_hours.median == 36
    assert res.lead_time_hours.mean == 168
    assert set(res.by_priority) == {"HIGH", "LOW"}


def test_delivery(req):
    res = svc.delivery(req)
    assert (res.completed, res.on_time, res.late, res.on_time_rate) == (2, 1, 1, 0.5)
    assert res.average_lateness_hours == 24.0
    assert sum(w["completed"] for w in res.weekly_throughput) == 2


def test_overdue(req):
    res = svc.overdue(req)
    assert res.total == 2
    assert [t.task_id for t in res.tasks] == ["t6", "t3"]  # 10 days, then 7 days
    assert res.aging == {"1-3 days": 0, "4-7 days": 1, "8-14 days": 1, "15+ days": 0}
    assert res.by_assignee == {"unassigned": 1, "u2": 1}


def test_productivity(req):
    res = svc.productivity(req)
    u1 = next(m for m in res.members if m.user_id == "u1")
    assert u1.completed == 2 and u1.on_time_rate == 0.5 and u1.avg_cycle_time_hours == 36.0
    assert u1.throughput_per_week == round(2 / (30 / 7), 2)


def test_window_excludes_old_completions(dataset):
    dataset["windowDays"] = 7  # only t2 (Nov 22) is inside the last 7 days
    assert svc.delivery(AnalyticsRequest.model_validate(dataset)).completed == 1


def test_empty_dataset_is_handled():
    req = AnalyticsRequest.model_validate({"organizationId": "7d9c2a52-3c41-4b55-9d8e-6f1a2b3c4d5e", "asOf": "2026-11-27T00:00:00Z"})
    assert svc.cycle_time(req).cycle_time_hours.count == 0
    assert svc.delivery(req).on_time_rate == 0.0
    assert svc.workload(req, 40, 4).members == []


@pytest.mark.parametrize(
    "mutate,msg",
    [
        (lambda d: d["tasks"].append({**d["tasks"][0], "id": "x", "projectId": "nope"}), "unknown projects"),
        (lambda d: d["tasks"].append(dict(d["tasks"][0])), "unique"),
        (lambda d: d.update(asOf="2026-11-27T00:00:00"), "timezone"),
        (lambda d: d["tasks"][0].update(status="FINISHED"), "status"),
        (lambda d: d["tasks"][0].update(completedAt="2026-11-01T00:00:00Z"), "earlier than createdAt"),
        (lambda d: d["tasks"][0].update(estimateHours=-1), "greater than or equal"),
    ],
)
def test_invalid_payloads(dataset, mutate, msg):
    mutate(dataset)
    with pytest.raises(ValidationError, match=msg):
        AnalyticsRequest.model_validate(dataset)
