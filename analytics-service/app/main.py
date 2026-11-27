"""WorkSphere analytics service (FastAPI).

Run:  uvicorn app.main:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

from fastapi import FastAPI

from app.config import get_settings
from app.errors import install_error_handlers
from app.observability import configure_logging, install_middleware
from routers import analytics, health

DESCRIPTION = """
Stateless analytics for WorkSphere. The core API (Node/Express) assembles a
tenant-scoped dataset from PostgreSQL and POSTs it here; this service computes
project health, workload, cycle time, delivery, overdue and productivity
metrics. It holds no data and never connects to the database.

**Authentication:** `Authorization: Bearer <ANALYTICS_SERVICE_TOKEN>` (service-to-service).

**Errors:** `{ "error": { "code", "message", "requestId", "details?" } }` — 401 bad token,
413 body too large, 422 validation failure, 500 internal error (no stack traces).
"""


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)
    app = FastAPI(
        title="WorkSphere Analytics Service",
        version="1.0.0",
        description=DESCRIPTION,
        docs_url="/docs" if settings.docs_enabled else None,
        redoc_url=None,
        openapi_url="/openapi.json" if settings.docs_enabled else None,
    )
    install_middleware(app, settings.max_body_bytes)
    install_error_handlers(app)
    app.include_router(health.router)
    app.include_router(analytics.router)
    return app


app = create_app()
