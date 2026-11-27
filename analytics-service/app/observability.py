"""JSON logging, request ids, body-size guard and basic metrics."""

from __future__ import annotations

import json
import logging
import re
import sys
import time
import uuid
from collections import Counter
from typing import Awaitable, Callable

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse

REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{8,64}$")
METRICS: Counter = Counter()


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "time": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname.lower(),
            "service": "worksphere-analytics",
            "msg": record.getMessage(),
        }
        for key in ("request_id", "path", "method", "status", "duration_ms", "tasks"):
            if hasattr(record, key):
                payload[key] = getattr(record, key)
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return json.dumps(payload)


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger("worksphere")
    root.handlers[:] = [handler]
    root.setLevel(level.upper())
    root.propagate = False


def install_middleware(app: FastAPI, max_body_bytes: int) -> None:
    log = logging.getLogger("worksphere.analytics.http")

    @app.middleware("http")
    async def _context(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        inbound = request.headers.get("x-request-id", "")
        request.state.request_id = inbound if REQUEST_ID.match(inbound) else str(uuid.uuid4())
        length = request.headers.get("content-length")
        if length and length.isdigit() and int(length) > max_body_bytes:
            return JSONResponse(
                {
                    "error": {
                        "code": "PAYLOAD_TOO_LARGE",
                        "message": f"Body exceeds {max_body_bytes} bytes",
                        "requestId": request.state.request_id,
                    }
                },
                status_code=413,
            )
        start = time.perf_counter()
        response = await call_next(request)
        duration = round((time.perf_counter() - start) * 1000, 1)
        response.headers["X-Request-Id"] = request.state.request_id
        METRICS[f'http_requests_total{{path="{request.url.path}",status="{response.status_code}"}}'] += 1
        if request.url.path not in ("/health", "/ready", "/metrics"):
            log.info(
                "request",
                extra={
                    "request_id": request.state.request_id,
                    "path": request.url.path,
                    "method": request.method,
                    "status": response.status_code,
                    "duration_ms": duration,
                },
            )
        return response
