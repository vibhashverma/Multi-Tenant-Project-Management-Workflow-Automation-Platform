"""Analytics endpoints. All require the service token; all are pure (safe to retry)."""

from __future__ import annotations

import logging
from typing import Any, Dict, Union

from fastapi import APIRouter, Depends, Request

from app.config import Settings, get_settings
from app.security import require_service_token
from schemas.analytics import (
    AnalyticsRequest,
    CycleTimeResponse,
    DeliveryResponse,
    ErrorResponse,
    OverdueResponse,
    ProductivityResponse,
    ProjectHealthResponse,
    WorkloadResponse,
)
from services import analytics as svc

log = logging.getLogger("worksphere.analytics")

ERRORS: Dict[Union[int, str], Dict[str, Any]] = {
    401: {"model": ErrorResponse, "description": "Missing or invalid service token"},
    413: {"model": ErrorResponse, "description": "Request body too large"},
    422: {"model": ErrorResponse, "description": "Payload failed validation"},
}

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"], dependencies=[Depends(require_service_token)], responses=ERRORS)


def _guard(req: AnalyticsRequest, request: Request, settings: Settings) -> None:
    from app.errors import ApiError

    if len(req.tasks) > settings.max_tasks_per_request:
        raise ApiError(413, "PAYLOAD_TOO_LARGE", f"At most {settings.max_tasks_per_request} tasks per request")
    log.info("analytics request", extra={"request_id": request.state.request_id, "path": request.url.path, "tasks": len(req.tasks)})


@router.post("/project-health", response_model=ProjectHealthResponse, summary="Health score per project")
def project_health(body: AnalyticsRequest, request: Request, settings: Settings = Depends(get_settings)) -> ProjectHealthResponse:
    _guard(body, request, settings)
    return svc.project_health(body)


@router.post("/workload", response_model=WorkloadResponse, summary="Open work and utilization per member")
def workload(body: AnalyticsRequest, request: Request, settings: Settings = Depends(get_settings)) -> WorkloadResponse:
    _guard(body, request, settings)
    return svc.workload(body, settings.default_capacity_hours_per_week, settings.default_estimate_hours)


@router.post("/cycle-time", response_model=CycleTimeResponse, summary="Cycle- and lead-time distributions")
def cycle_time(body: AnalyticsRequest, request: Request, settings: Settings = Depends(get_settings)) -> CycleTimeResponse:
    _guard(body, request, settings)
    return svc.cycle_time(body)


@router.post("/delivery", response_model=DeliveryResponse, summary="On-time delivery and weekly throughput")
def delivery(body: AnalyticsRequest, request: Request, settings: Settings = Depends(get_settings)) -> DeliveryResponse:
    _guard(body, request, settings)
    return svc.delivery(body)


@router.post("/overdue", response_model=OverdueResponse, summary="Overdue tasks with aging buckets")
def overdue(body: AnalyticsRequest, request: Request, settings: Settings = Depends(get_settings)) -> OverdueResponse:
    _guard(body, request, settings)
    return svc.overdue(body)


@router.post("/productivity", response_model=ProductivityResponse, summary="Throughput and on-time rate per member")
def productivity(body: AnalyticsRequest, request: Request, settings: Settings = Depends(get_settings)) -> ProductivityResponse:
    _guard(body, request, settings)
    return svc.productivity(body)
