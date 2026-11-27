"""Service-to-service authentication.

Only the WorkSphere core API calls this service. It authenticates with a
shared bearer token (ANALYTICS_SERVICE_TOKEN, ≥32 chars) compared in constant
time. The service is never exposed publicly (internal Docker network only), so
this is defence in depth, not the only control.
"""

from __future__ import annotations

import hmac

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import Settings, get_settings
from .errors import ApiError

_bearer = HTTPBearer(auto_error=False, description="Shared service token issued to the WorkSphere core API")


def require_service_token(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    settings: Settings = Depends(get_settings),
) -> None:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise ApiError(401, "UNAUTHENTICATED", "Service token required")
    expected = settings.service_token.get_secret_value().encode()
    if not hmac.compare_digest(credentials.credentials.encode(), expected):
        request.state.auth_failed = True
        raise ApiError(401, "UNAUTHENTICATED", "Invalid service token")
