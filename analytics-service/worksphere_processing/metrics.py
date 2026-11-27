"""Pure metric helpers shared by the batch processor and the FastAPI service."""

from __future__ import annotations

import math
from datetime import datetime
from typing import Dict, Iterable, List, Optional, Sequence


def hours_between(start: Optional[datetime], end: Optional[datetime]) -> Optional[float]:
    if start is None or end is None or end < start:
        return None
    return (end - start).total_seconds() / 3600.0


def percentile(sorted_values: Sequence[float], pct: float) -> Optional[float]:
    """Linear-interpolated percentile (same method as numpy's default) of pre-sorted values."""
    if not sorted_values:
        return None
    if not 0 <= pct <= 100:
        raise ValueError("pct must be within [0, 100]")
    k = (len(sorted_values) - 1) * pct / 100.0
    lo, hi = math.floor(k), math.ceil(k)
    if lo == hi:
        return float(sorted_values[int(k)])
    return float(sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * (k - lo))


def distribution(values: Iterable[float]) -> Dict[str, Optional[float]]:
    data: List[float] = sorted(values)
    n = len(data)
    return {
        "count": n,
        "mean": round(sum(data) / n, 2) if n else None,
        "median": _r(percentile(data, 50)),
        "p85": _r(percentile(data, 85)),
        "p95": _r(percentile(data, 95)),
        "min": _r(data[0]) if n else None,
        "max": _r(data[-1]) if n else None,
    }


def ratio(numerator: float, denominator: float) -> float:
    return round(numerator / denominator, 4) if denominator else 0.0


def _r(v: Optional[float]) -> Optional[float]:
    return None if v is None else round(v, 2)


class StreamingStats:
    """Welford's online mean/variance — O(1) memory for unbounded streams."""

    __slots__ = ("n", "mean", "_m2", "min", "max")

    def __init__(self) -> None:
        self.n = 0
        self.mean = 0.0
        self._m2 = 0.0
        self.min: Optional[float] = None
        self.max: Optional[float] = None

    def add(self, x: float) -> None:
        self.n += 1
        delta = x - self.mean
        self.mean += delta / self.n
        self._m2 += delta * (x - self.mean)
        self.min = x if self.min is None else min(self.min, x)
        self.max = x if self.max is None else max(self.max, x)

    @property
    def stdev(self) -> Optional[float]:
        return math.sqrt(self._m2 / (self.n - 1)) if self.n > 1 else None

    def to_dict(self) -> Dict[str, Optional[float]]:
        return {
            "count": self.n,
            "mean": round(self.mean, 2) if self.n else None,
            "stdev": _r(self.stdev),
            "min": _r(self.min),
            "max": _r(self.max),
        }
