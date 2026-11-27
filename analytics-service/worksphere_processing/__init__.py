"""worksphere_processing — streaming processor for WorkSphere task-activity exports.

Reads CSV or JSON (array or JSON Lines) exports row by row, validates each
record, aggregates productivity metrics in a single pass and writes CSV/JSON
reports. Memory use is bounded by the number of *distinct tasks/people*, never
by the number of rows in the export.

Typical use::

    from worksphere_processing import process_file
    result = process_file("export.csv", as_of="2026-11-27T00:00:00Z")
    result.write_reports("reports/", formats=("csv", "json"))
"""

from .models import ActivityRecord, EventType
from .pipeline import ProcessingResult, process_file, process_records
from .readers import iter_csv, iter_json, iter_records
from .validation import ValidationIssue

__all__ = [
    "ActivityRecord",
    "EventType",
    "ProcessingResult",
    "ValidationIssue",
    "iter_csv",
    "iter_json",
    "iter_records",
    "process_file",
    "process_records",
]
__version__ = "1.0.0"
