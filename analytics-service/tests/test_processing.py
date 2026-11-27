"""Assessment 05 — worksphere_processing unit tests."""

import io
import json
import tracemalloc

import pytest

from benchmarks.generate import generate
from worksphere_processing import process_file, process_records
from worksphere_processing.__main__ import main as cli
from worksphere_processing.metrics import StreamingStats, distribution, percentile
from worksphere_processing.readers import InputFormatError, iter_csv, iter_json
from worksphere_processing.validation import Validator, validate_row

AS_OF = "2026-11-27T00:00:00Z"
HEADER = "event_id,task_id,project_id,event_type,occurred_at,actor_id,assignee_id,status,from_status,priority,due_date,estimate_hours\n"


def csv_text(*rows: str) -> io.StringIO:
    return io.StringIO(HEADER + "\n".join(rows) + "\n")


GOOD = [
    "e1,t1,p1,created,2026-11-01T09:00:00Z,u9,u1,TODO,,HIGH,2026-11-10T00:00:00Z,5",
    "e2,t1,p1,status_changed,2026-11-02T09:00:00Z,u1,,IN_PROGRESS,TODO,,,",
    "e3,t1,p1,status_changed,2026-11-04T09:00:00Z,u1,,DONE,IN_PROGRESS,,,",
    "e4,t2,p1,created,2026-11-01T09:00:00Z,u9,u2,TODO,,LOW,2026-11-20T00:00:00Z,",
    "e5,t2,p1,commented,2026-11-03T10:00:00Z,u1,,,,,,",
    "e6,t3,p2,created,2026-11-05T09:00:00Z,u9,u1,TODO,,MEDIUM,2026-12-30T00:00:00Z,",
]


# ── Readers ──────────────────────────────────────────────────────────────────


def test_csv_reader_yields_numbered_rows():
    rows = list(iter_csv(csv_text(*GOOD)))
    assert [n for n, _ in rows] == [1, 2, 3, 4, 5, 6]
    assert rows[0][1]["task_id"] == "t1"


def test_csv_reader_rejects_missing_required_columns():
    with pytest.raises(InputFormatError, match="missing required columns"):
        list(iter_csv(io.StringIO("event_id,task_id\ne1,t1\n")))


def test_csv_reader_rejects_empty_input():
    with pytest.raises(InputFormatError, match="empty"):
        list(iter_csv(io.StringIO("")))


def test_csv_row_with_extra_values_is_flagged():
    rows = list(iter_csv(csv_text(GOOD[0] + ",EXTRA")))
    assert "__invalid__" in rows[0][1]


@pytest.mark.parametrize("chunk", [7, 64, 4096])
def test_json_array_streaming_across_chunk_boundaries(chunk):
    data = [{"event_id": f"e{i}", "value": "x" * (i % 13), "n": i * 1001} for i in range(200)]
    rows = list(iter_json(io.StringIO(json.dumps(data, indent=1)), chunk_size=chunk))
    assert len(rows) == 200
    assert rows[-1][1]["n"] == 199 * 1001  # numbers cut at a boundary are re-decoded correctly


def test_json_lines_and_invalid_lines():
    text = '{"event_id":"a"}\n\nnot json\n[1,2]\n{"event_id":"b"}'
    rows = list(iter_json(io.StringIO(text), chunk_size=5))
    assert [r[1].get("event_id") for r in rows] == ["a", None, None, "b"]
    assert "invalid JSON" in rows[1][1]["__invalid__"]
    assert "not a JSON object" in rows[2][1]["__invalid__"]


def test_json_array_non_object_elements_are_flagged():
    rows = list(iter_json(io.StringIO('[{"a":1}, 5, "x"]')))
    assert len(rows) == 3 and "expected object" in rows[1][1]["__invalid__"]


@pytest.mark.parametrize(
    "text,msg", [("", "empty"), ('[{"a":1}', "not terminated"), ('[{"a":1} {"b":2}]', "missing ','"), ('[{"a": }]', "malformed")]
)
def test_json_structural_errors(text, msg):
    with pytest.raises(InputFormatError, match=msg):
        list(iter_json(io.StringIO(text)))


# ── Validation ───────────────────────────────────────────────────────────────


def test_validate_row_reports_field_level_issues():
    issues = validate_row(3, {"event_id": "e", "task_id": "", "project_id": "p", "event_type": "teleported", "occurred_at": "yesterday"})
    fields = {i.field for i in issues}
    assert {"task_id", "event_type", "occurred_at"} <= fields
    assert all(i.row == 3 for i in issues)


def test_consistency_rules():
    assert isinstance(
        validate_row(1, {"event_id": "e", "task_id": "t", "project_id": "p", "event_type": "status_changed", "occurred_at": AS_OF}), list
    )
    assert isinstance(
        validate_row(1, {"event_id": "e", "task_id": "t", "project_id": "p", "event_type": "assigned", "occurred_at": AS_OF}), list
    )


def test_validator_counts_and_caps_issues_and_skips_duplicates():
    bad = [(i, {"event_id": f"x{i}", "event_type": "nope"}) for i in range(1, 51)]
    dup = [(51, {"event_id": "e1", "task_id": "t", "project_id": "p", "event_type": "commented", "occurred_at": AS_OF})] * 2
    v = Validator(max_issues=10)
    valid = list(v.stream(bad + dup))
    assert len(valid) == 1
    s = v.summary()
    assert s["invalid_rows"] == 50 and s["duplicate_rows"] == 1 and s["issues_reported"] == 10 and s["issues_truncated"]


# ── Pipeline / metrics ───────────────────────────────────────────────────────


def test_pipeline_metrics_are_correct():
    r = process_records(iter_csv(csv_text(*GOOD)), as_of=AS_OF)
    people = {p["assignee_id"]: p for p in r.report["people"]}
    assert people["u1"]["tasks_completed"] == 1
    assert people["u1"]["avg_cycle_time_hours"] == 48.0  # Nov 2 09:00 → Nov 4 09:00
    assert people["u1"]["avg_lead_time_hours"] == 72.0
    assert people["u1"]["on_time_completion_rate"] == 1.0
    assert people["u1"]["comments"] == 1
    assert people["u2"]["overdue_tasks"] == 1  # t2 due Nov 20, still TODO
    projects = {p["project_id"]: p for p in r.report["projects"]}
    assert projects["p1"] == {**projects["p1"], "total_tasks": 2, "completed": 1, "open": 1, "overdue": 1, "completion_rate": 0.5}
    assert [o["task_id"] for o in r.report["overdue"]] == ["t2"]
    assert r.report["overdue"][0]["days_overdue"] == 7.0


def test_out_of_order_events_latest_status_wins():
    rows = [GOOD[0], GOOD[2], GOOD[1]]  # DONE arrives before IN_PROGRESS
    r = process_records(iter_csv(csv_text(*rows)), as_of=AS_OF)
    assert r.report["projects"][0]["completed"] == 1


def test_reports_written_in_csv_and_json(tmp_path):
    src = tmp_path / "in.csv"
    src.write_text(HEADER + "\n".join(GOOD) + "\n", encoding="utf-8")
    result = process_file(src, as_of=AS_OF)
    files = {p.name for p in result.write_reports(tmp_path / "out")}
    assert {
        "report.json",
        "productivity_by_assignee.csv",
        "project_summary.csv",
        "overdue_tasks.csv",
        "daily_activity.csv",
        "validation_issues.csv",
    } == files
    report = json.loads((tmp_path / "out" / "report.json").read_text())
    assert report["validation"]["valid_rows"] == 6


def test_csv_and_json_inputs_give_identical_results(tmp_path):
    rows = list(generate(3000, seed=3))
    csv_path, json_path = tmp_path / "a.csv", tmp_path / "a.json"
    import csv as _csv

    with csv_path.open("w", newline="", encoding="utf-8") as fh:
        w = _csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    json_path.write_text(json.dumps([{k: v for k, v in r.items() if v != ""} for r in rows]), encoding="utf-8")
    a, b = process_file(csv_path, as_of=AS_OF), process_file(json_path, as_of=AS_OF)
    assert a.report == b.report


def test_memory_is_bounded_by_tasks_not_rows():
    """Streaming 60k rows must stay far below what materialising them would need."""

    def rows():
        for i, r in enumerate(generate(60_000, seed=5), start=1):
            yield i, r

    tracemalloc.start()
    process_records(rows(), as_of=AS_OF)
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    # 60k dict rows alone are ~60 MB in CPython; the streaming pass stays well below that.
    assert peak < 30 * 1024 * 1024


def test_percentile_and_distribution():
    assert percentile([1, 2, 3, 4], 50) == 2.5
    assert percentile([], 50) is None
    with pytest.raises(ValueError):
        percentile([1], 101)
    d = distribution([10, 20, 30])
    assert d["count"] == 3 and d["median"] == 20 and d["mean"] == 20


def test_streaming_stats_matches_closed_form():
    s = StreamingStats()
    for x in [2, 4, 4, 4, 5, 5, 7, 9]:
        s.add(x)
    assert s.mean == 5 and round(s.stdev, 4) == 2.1381 and s.min == 2 and s.max == 9


# ── CLI ──────────────────────────────────────────────────────────────────────


def test_cli_success_and_failure_paths(tmp_path, capsys):
    src = tmp_path / "in.csv"
    src.write_text(HEADER + "\n".join(GOOD) + "\n", encoding="utf-8")
    assert cli([str(src), "--as-of", AS_OF, "--out", str(tmp_path / "r"), "--reports", "json"]) == 0
    assert '"valid_rows": 6' in capsys.readouterr().out
    assert cli([str(tmp_path / "missing.csv")]) == 2
    bad = tmp_path / "bad.csv"
    bad.write_text("a,b\n1,2\n", encoding="utf-8")
    assert cli([str(bad)]) == 2
    assert cli([str(src), "--as-of", "not-a-date"]) == 2
