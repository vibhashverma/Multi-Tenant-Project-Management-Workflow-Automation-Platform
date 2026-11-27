"""Streaming readers. Each yields ``(row_number, raw_dict)`` one row at a time.

None of these functions materialise the whole file: CSV is read line by line,
JSON Lines line by line, and a top-level JSON *array* is decoded incrementally
from fixed-size chunks with :meth:`json.JSONDecoder.raw_decode`. Peak memory is
O(chunk size + largest single record), independent of file size.
"""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import IO, Any, Dict, Iterator, Tuple, Union

RawRow = Tuple[int, Dict[str, Any]]
Source = Union[str, Path, IO[str]]

DEFAULT_CHUNK_SIZE = 64 * 1024
REQUIRED_COLUMNS = frozenset({"event_id", "task_id", "project_id", "event_type", "occurred_at"})
INVALID_KEY = "__invalid__"


class InputFormatError(ValueError):
    """The input is structurally unusable (as opposed to containing some bad rows)."""


def _open(source: Source) -> Tuple[IO[str], bool]:
    if isinstance(source, (str, Path)):
        return open(source, encoding="utf-8-sig", newline=""), True
    return source, False


def iter_csv(source: Source) -> Iterator[RawRow]:
    """Yield CSV rows as dicts. Row numbers are 1-based data rows (header excluded)."""
    fh, owned = _open(source)
    try:
        reader = csv.DictReader(fh)
        if reader.fieldnames is None:
            raise InputFormatError("CSV input is empty (no header row)")
        missing = REQUIRED_COLUMNS - {f.strip() for f in reader.fieldnames}
        if missing:
            raise InputFormatError(f"CSV header is missing required columns: {', '.join(sorted(missing))}")
        for i, row in enumerate(reader, start=1):
            extra = row.pop(None, None)  # type: ignore[call-overload]
            clean = {k.strip(): v for k, v in row.items() if k is not None}
            if extra:
                clean[INVALID_KEY] = f"row has {len(extra)} more value(s) than the header"
            yield i, clean
    finally:
        if owned:
            fh.close()


class _Buffer:
    """Sliding text window over a stream."""

    def __init__(self, fh: IO[str], chunk_size: int, initial: str) -> None:
        self.fh, self.chunk_size = fh, chunk_size
        self.text, self.pos, self.eof = initial, 0, False

    def fill(self) -> None:
        chunk = self.fh.read(self.chunk_size)
        if not chunk:
            self.eof = True
        self.text = self.text[self.pos :] + chunk
        self.pos = 0

    def skip_ws(self) -> None:
        while True:
            while self.pos < len(self.text) and self.text[self.pos].isspace():
                self.pos += 1
            if self.pos < len(self.text) or self.eof:
                return
            self.fill()

    def compact(self) -> None:
        if self.pos > self.chunk_size:
            self.text, self.pos = self.text[self.pos :], 0


def _iter_json_array(buf: _Buffer) -> Iterator[RawRow]:
    decoder = json.JSONDecoder()
    buf.skip_ws()
    if buf.pos >= len(buf.text) or buf.text[buf.pos] != "[":
        raise InputFormatError("JSON input must be an array of objects or JSON Lines")
    buf.pos += 1
    row = 0
    expect_value = True
    while True:
        buf.skip_ws()
        if buf.pos >= len(buf.text):
            raise InputFormatError("JSON array is not terminated with ']'")
        ch = buf.text[buf.pos]
        if ch == "]":
            return
        if ch == ",":
            if expect_value:
                raise InputFormatError(f"malformed JSON: unexpected ',' after element {row}")
            buf.pos += 1
            expect_value = True
            continue
        if not expect_value:
            raise InputFormatError(f"malformed JSON: missing ',' after element {row}")
        while True:
            try:
                obj, end = decoder.raw_decode(buf.text, buf.pos)
            except json.JSONDecodeError:
                if buf.eof:
                    raise InputFormatError(f"malformed JSON in element {row + 1}") from None
                buf.fill()  # element straddles the chunk boundary
                continue
            if end == len(buf.text) and not buf.eof:
                buf.fill()  # a scalar may have been cut at the boundary; re-decode
                continue
            break
        row += 1
        yield (row, obj) if isinstance(obj, dict) else (row, {INVALID_KEY: f"element is {type(obj).__name__}, expected object"})
        buf.pos = end
        expect_value = False
        buf.compact()


def _iter_json_lines(fh: IO[str], initial: str) -> Iterator[RawRow]:
    def lines() -> Iterator[str]:
        parts = initial.split("\n")
        yield from parts[:-1]
        tail = parts[-1]
        for line in fh:
            if tail:
                line, tail = tail + line, ""
            yield line.rstrip("\n")
        if tail:
            yield tail

    n = 0
    for line in lines():
        if not line.strip():
            continue
        n += 1
        try:
            obj = json.loads(line)
        except json.JSONDecodeError as exc:
            yield n, {INVALID_KEY: f"invalid JSON: {exc.msg}"}
            continue
        yield (n, obj) if isinstance(obj, dict) else (n, {INVALID_KEY: "line is not a JSON object"})


def iter_json(source: Source, chunk_size: int = DEFAULT_CHUNK_SIZE) -> Iterator[RawRow]:
    """Yield objects from a JSON array or a JSON Lines file (auto-detected)."""
    fh, owned = _open(source)
    try:
        initial = fh.read(chunk_size)
        stripped = initial.lstrip()
        while not stripped and initial:
            more = fh.read(chunk_size)
            if not more:
                break
            initial += more
            stripped = initial.lstrip()
        if not stripped:
            raise InputFormatError("JSON input is empty")
        if stripped[0] == "[":
            yield from _iter_json_array(_Buffer(fh, chunk_size, initial))
        else:
            yield from _iter_json_lines(fh, initial)
    finally:
        if owned:
            fh.close()


def iter_records(path: Union[str, Path], fmt: str | None = None) -> Iterator[RawRow]:
    """Dispatch on ``fmt`` or the file extension (.csv / .json / .jsonl / .ndjson)."""
    fmt = (fmt or Path(path).suffix.lstrip(".")).lower()
    if fmt == "csv":
        return iter_csv(path)
    if fmt in {"json", "jsonl", "ndjson"}:
        return iter_json(path)
    raise InputFormatError(f"unsupported input format {fmt!r}; use csv, json or jsonl")
