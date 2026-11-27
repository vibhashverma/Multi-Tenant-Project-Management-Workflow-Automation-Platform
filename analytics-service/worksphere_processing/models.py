"""Typed record model for one row of a task-activity export."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import Enum
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

TASK_STATUSES = ("TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE", "CANCELLED")
PRIORITIES = ("LOW", "MEDIUM", "HIGH", "URGENT")
OPEN_STATUSES = frozenset({"TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"})


class EventType(str, Enum):
    CREATED = "created"
    STATUS_CHANGED = "status_changed"
    ASSIGNED = "assigned"
    COMMENTED = "commented"
    DUE_DATE_CHANGED = "due_date_changed"


def _parse_dt(value: object) -> Optional[datetime]:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        dt = value
    else:
        text = str(value).strip()
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        dt = datetime.fromisoformat(text)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


class ActivityRecord(BaseModel):
    """One activity event. Column names match the WorkSphere export format.

    Required: event_id, task_id, project_id, event_type, occurred_at.
    ``status`` is the task status *after* the event; for status changes
    ``from_status`` is the status before it.
    """

    model_config = ConfigDict(extra="ignore", frozen=True, str_strip_whitespace=True)

    event_id: str = Field(min_length=1, max_length=100)
    task_id: str = Field(min_length=1, max_length=100)
    project_id: str = Field(min_length=1, max_length=100)
    event_type: EventType
    occurred_at: datetime
    actor_id: Optional[str] = Field(default=None, max_length=100)
    assignee_id: Optional[str] = Field(default=None, max_length=100)
    status: Optional[str] = None
    from_status: Optional[str] = None
    priority: Optional[str] = None
    due_date: Optional[datetime] = None
    estimate_hours: Optional[float] = Field(default=None, ge=0, le=10000)

    @field_validator("occurred_at", "due_date", mode="before")
    @classmethod
    def _dates(cls, v: object) -> Optional[datetime]:
        try:
            return _parse_dt(v)
        except ValueError as exc:  # pragma: no cover - message path tested via ValidationIssue
            raise ValueError(f"invalid ISO-8601 date-time: {v!r}") from exc

    @field_validator("actor_id", "assignee_id", "from_status", "status", "priority", mode="before")
    @classmethod
    def _blank_to_none(cls, v: object) -> object:
        return None if v == "" else v

    @field_validator("status", "from_status")
    @classmethod
    def _status(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v.upper() not in TASK_STATUSES:
            raise ValueError(f"unknown status {v!r}; expected one of {', '.join(TASK_STATUSES)}")
        return v.upper() if v else v

    @field_validator("priority")
    @classmethod
    def _priority(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v.upper() not in PRIORITIES:
            raise ValueError(f"unknown priority {v!r}; expected one of {', '.join(PRIORITIES)}")
        return v.upper() if v else v

    @field_validator("estimate_hours", mode="before")
    @classmethod
    def _estimate(cls, v: object) -> object:
        return None if v == "" else v

    @model_validator(mode="after")
    def _consistency(self) -> ActivityRecord:
        if self.event_type is EventType.STATUS_CHANGED and self.status is None:
            raise ValueError("status_changed events require 'status'")
        if self.event_type is EventType.ASSIGNED and self.assignee_id is None:
            raise ValueError("assigned events require 'assignee_id'")
        return self
