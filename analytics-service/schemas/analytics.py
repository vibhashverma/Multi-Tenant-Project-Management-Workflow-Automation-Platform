"""Pydantic contracts for the analytics API.

The core API sends a tenant-scoped dataset (no titles, descriptions or
e-mail addresses); this service is stateless and never touches PostgreSQL.
Field names are camelCase on the wire to match the Node API.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

TaskStatus = Literal["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE", "CANCELLED"]
Priority = Literal["LOW", "MEDIUM", "HIGH", "URGENT"]
OPEN = ("TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED")


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class ProjectIn(CamelModel):
    id: str = Field(min_length=1, max_length=64)
    key: str = Field(min_length=1, max_length=10)
    name: str = Field(min_length=1, max_length=200)
    status: Literal["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"]
    start_date: Optional[date] = None
    due_date: Optional[date] = None


class MemberIn(CamelModel):
    user_id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)


class TaskIn(CamelModel):
    id: str = Field(min_length=1, max_length=64)
    project_id: str = Field(min_length=1, max_length=64)
    status: TaskStatus
    priority: Priority
    assignee_id: Optional[str] = Field(default=None, max_length=64)
    created_at: datetime
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    due_date: Optional[datetime] = None
    estimate_hours: Optional[float] = Field(default=None, ge=0, le=10000)

    @model_validator(mode="after")
    def _chronology(self) -> TaskIn:
        if self.completed_at and self.completed_at < self.created_at:
            raise ValueError("completedAt cannot be earlier than createdAt")
        return self


class AnalyticsRequest(CamelModel):
    organization_id: UUID
    as_of: datetime
    projects: List[ProjectIn] = Field(default_factory=list, max_length=5000)
    members: List[MemberIn] = Field(default_factory=list, max_length=20000)
    tasks: List[TaskIn] = Field(default_factory=list, max_length=200000)
    window_days: int = Field(default=90, ge=1, le=730, description="Look-back window for completion-based metrics")
    capacity_hours_per_week: Optional[float] = Field(default=None, gt=0, le=168)

    @field_validator("as_of")
    @classmethod
    def _tz(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            raise ValueError("asOf must include a timezone offset (e.g. Z)")
        return v

    @model_validator(mode="after")
    def _referential_integrity(self) -> AnalyticsRequest:
        project_ids = {p.id for p in self.projects}
        orphans = [t.id for t in self.tasks if t.project_id not in project_ids]
        if orphans:
            raise ValueError(f"{len(orphans)} task(s) reference unknown projects, e.g. {orphans[:3]}")
        ids = [t.id for t in self.tasks]
        if len(ids) != len(set(ids)):
            raise ValueError("task ids must be unique")
        return self


# ── Responses ────────────────────────────────────────────────────────────────


class Distribution(CamelModel):
    count: int
    mean: Optional[float]
    median: Optional[float]
    p85: Optional[float]
    p95: Optional[float]
    min: Optional[float]
    max: Optional[float]


class ProjectHealth(CamelModel):
    project_id: str
    key: str
    name: str
    health_score: Optional[int] = Field(description="0-100; null when the project has no tasks")
    health: Literal["ON_TRACK", "AT_RISK", "OFF_TRACK", "NO_DATA"]
    total_tasks: int
    completed_tasks: int
    open_tasks: int
    overdue_tasks: int
    blocked_tasks: int
    completion_rate: float
    overdue_ratio: float
    blocked_ratio: float
    elapsed_ratio: Optional[float] = Field(description="Share of the planned schedule that has elapsed")
    schedule_variance: Optional[float] = Field(description="completionRate - elapsedRatio (negative = behind)")
    completed_last_14_days: int
    reasons: List[str]


class ProjectHealthResponse(CamelModel):
    as_of: datetime
    projects: List[ProjectHealth]


class MemberWorkload(CamelModel):
    user_id: str
    name: str
    open_tasks: int
    in_progress: int
    blocked: int
    overdue: int
    due_next_7_days: int
    open_estimate_hours: float
    utilization: float
    load_level: Literal["IDLE", "LOW", "BALANCED", "HIGH", "OVERLOADED"]
    completed_last_14_days: int


class WorkloadResponse(CamelModel):
    as_of: datetime
    capacity_hours_per_week: float
    members: List[MemberWorkload]
    unassigned_open_tasks: int
    summary: dict


class CycleTimeResponse(CamelModel):
    as_of: datetime
    window_days: int
    cycle_time_hours: Distribution
    lead_time_hours: Distribution
    by_priority: dict
    by_project: dict


class DeliveryResponse(CamelModel):
    as_of: datetime
    window_days: int
    completed: int
    completed_with_due_date: int
    on_time: int
    late: int
    on_time_rate: float
    average_lateness_hours: Optional[float]
    weekly_throughput: List[dict]
    by_project: List[dict]


class OverdueTask(CamelModel):
    task_id: str
    project_id: str
    assignee_id: Optional[str]
    priority: Priority
    status: TaskStatus
    due_date: datetime
    days_overdue: float


class OverdueResponse(CamelModel):
    as_of: datetime
    total: int
    aging: dict
    by_priority: dict
    by_assignee: dict
    by_project: dict
    tasks: List[OverdueTask]


class MemberProductivity(CamelModel):
    user_id: str
    name: str
    completed: int
    throughput_per_week: float
    avg_cycle_time_hours: Optional[float]
    on_time_rate: float


class ProductivityResponse(CamelModel):
    as_of: datetime
    window_days: int
    completed: int
    throughput_per_week: float
    members: List[MemberProductivity]


class ErrorBody(BaseModel):
    code: str
    message: str
    requestId: Optional[str] = None
    details: Optional[object] = None


class ErrorResponse(BaseModel):
    error: ErrorBody
