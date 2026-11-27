"""Liveness, readiness and metrics."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter
from fastapi.responses import JSONResponse, PlainTextResponse

from app.config import get_settings
from app.observability import METRICS
from schemas.analytics import AnalyticsRequest
from services import analytics as svc

router = APIRouter(tags=["health"])
STARTED = datetime.now(UTC)


@router.get("/health", summary="Liveness probe")
def health() -> dict:
    return {"status": "ok", "service": "worksphere-analytics", "uptimeSeconds": int((datetime.now(UTC) - STARTED).total_seconds())}


@router.get("/ready", summary="Readiness probe")
def ready() -> JSONResponse:
    """Ready when configuration is valid and the computation engine works end-to-end."""
    checks: dict = {}
    try:
        settings = get_settings()
        checks["config"] = {"ok": len(settings.service_token.get_secret_value()) >= 32}
    except Exception as exc:  # noqa: BLE001 - report, don't crash the probe
        checks["config"] = {"ok": False, "error": type(exc).__name__}
    try:
        probe = AnalyticsRequest.model_validate(
            {
                "organizationId": "00000000-0000-0000-0000-000000000000",
                "asOf": "2026-01-01T00:00:00Z",
                "projects": [{"id": "p", "key": "P", "name": "probe", "status": "ACTIVE"}],
                "tasks": [
                    {
                        "id": "t",
                        "projectId": "p",
                        "status": "DONE",
                        "priority": "LOW",
                        "createdAt": "2025-12-01T00:00:00Z",
                        "startedAt": "2025-12-02T00:00:00Z",
                        "completedAt": "2025-12-03T00:00:00Z",
                    }
                ],
            }
        )
        checks["engine"] = {"ok": svc.cycle_time(probe).cycle_time_hours.count == 1}
    except Exception as exc:  # noqa: BLE001
        checks["engine"] = {"ok": False, "error": type(exc).__name__}
    ok = all(c["ok"] for c in checks.values())
    return JSONResponse({"status": "ready" if ok else "not_ready", "checks": checks}, status_code=200 if ok else 503)


@router.get("/metrics", response_class=PlainTextResponse, summary="Prometheus-style request counters", include_in_schema=False)
def metrics() -> str:
    lines = ["# TYPE worksphere_analytics_http_requests_total counter"]
    lines += [f"worksphere_analytics_{k} {v}" for k, v in sorted(METRICS.items())]
    return "\n".join(lines) + "\n"
