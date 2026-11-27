"""Row validation: turns raw dicts into ActivityRecord or ValidationIssue(s)."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Dict, Iterable, Iterator, List, Optional, Tuple, Union

from pydantic import ValidationError

from .models import ActivityRecord
from .readers import INVALID_KEY


@dataclass(frozen=True)
class ValidationIssue:
    row: int
    field: str
    message: str
    event_id: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def validate_row(row_number: int, raw: Dict[str, Any]) -> Union[ActivityRecord, List[ValidationIssue]]:
    """Validate one row. Never raises for bad data — returns the issues instead."""
    event_id = raw.get("event_id") if isinstance(raw.get("event_id"), str) else None
    if INVALID_KEY in raw:
        return [ValidationIssue(row_number, "*", str(raw[INVALID_KEY]), event_id)]
    try:
        return ActivityRecord.model_validate(raw)
    except ValidationError as exc:
        return [
            ValidationIssue(row_number, ".".join(str(p) for p in err["loc"]) or "*", err["msg"], event_id)
            for err in exc.errors(include_url=False, include_input=False)
        ]


@dataclass
class Validator:
    """Streaming validator with counters.

    * ``issues`` keeps at most ``max_issues`` details (bounded memory), while
      ``invalid_rows`` counts every rejected row.
    * Duplicate ``event_id`` values (re-exported or retried events) are skipped
      so they cannot double-count metrics. Tracking is O(distinct events) up to
      ``dedupe_capacity``; beyond that ``dedupe_saturated`` is reported.
    """

    max_issues: int = 1000
    dedupe_capacity: int = 5_000_000
    rows_read: int = 0
    valid_rows: int = 0
    invalid_rows: int = 0
    duplicate_rows: int = 0
    dedupe_saturated: bool = False
    issues: List[ValidationIssue] = field(default_factory=list)
    _seen: set = field(default_factory=set, repr=False)

    def _issue(self, items: List[ValidationIssue]) -> None:
        room = self.max_issues - len(self.issues)
        if room > 0:
            self.issues.extend(items[:room])

    def stream(self, rows: Iterable[Tuple[int, Dict[str, Any]]]) -> Iterator[ActivityRecord]:
        for row_number, raw in rows:
            self.rows_read += 1
            result = validate_row(row_number, raw)
            if isinstance(result, list):
                self.invalid_rows += 1
                self._issue(result)
                continue
            if result.event_id in self._seen:
                self.duplicate_rows += 1
                self._issue([ValidationIssue(row_number, "event_id", "duplicate event_id skipped", result.event_id)])
                continue
            if len(self._seen) < self.dedupe_capacity:
                self._seen.add(result.event_id)
            else:
                self.dedupe_saturated = True
            self.valid_rows += 1
            yield result

    def summary(self) -> Dict[str, Any]:
        return {
            "rows_read": self.rows_read,
            "valid_rows": self.valid_rows,
            "invalid_rows": self.invalid_rows,
            "duplicate_rows": self.duplicate_rows,
            "issues_reported": len(self.issues),
            "issues_truncated": self.invalid_rows + self.duplicate_rows > len(self.issues),
            "dedupe_saturated": self.dedupe_saturated,
        }
