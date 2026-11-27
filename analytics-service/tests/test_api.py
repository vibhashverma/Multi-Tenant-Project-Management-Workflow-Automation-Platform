"""Assessment 06 — HTTP API tests with HTTPX (ASGI transport, no network)."""

import httpx
import pytest

from app.main import create_app

ENDPOINTS = ["project-health", "workload", "cycle-time", "delivery", "overdue", "productivity"]


@pytest.fixture
async def client():
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://analytics.test") as c:
        yield c


pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def test_health_and_ready(client):
    r = await client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"
    r = await client.get("/ready")
    assert r.status_code == 200 and r.json()["checks"]["engine"]["ok"] is True


@pytest.mark.parametrize("endpoint", ENDPOINTS)
async def test_every_endpoint_success(client, auth_headers, dataset, endpoint):
    r = await client.post(f"/api/v1/analytics/{endpoint}", json=dataset, headers={**auth_headers, "X-Request-Id": "req-abc-12345"})
    assert r.status_code == 200, r.text
    assert r.headers["x-request-id"] == "req-abc-12345"
    body = r.json()
    assert body["asOf"].startswith("2026-11-27")


async def test_response_uses_camel_case(client, auth_headers, dataset):
    r = await client.post("/api/v1/analytics/project-health", json=dataset, headers=auth_headers)
    p = r.json()["projects"][0]
    assert "healthScore" in p and "health_score" not in p


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong-token-wrong-token-wrong-token"}, {"Authorization": "Basic abc"}])
async def test_service_authentication_required(client, dataset, headers):
    r = await client.post("/api/v1/analytics/workload", json=dataset, headers=headers)
    assert r.status_code == 401
    err = r.json()["error"]
    assert err["code"] == "UNAUTHENTICATED" and err["requestId"]
    assert r.headers.get("www-authenticate") == "Bearer"


async def test_validation_error_envelope(client, auth_headers, dataset):
    dataset["tasks"][0]["priority"] = "CRITICAL"
    r = await client.post("/api/v1/analytics/overdue", json=dataset, headers=auth_headers)
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "VALIDATION_ERROR"
    assert any("priority" in d["path"] for d in err["details"])
    assert "Traceback" not in r.text


async def test_malformed_json(client, auth_headers):
    r = await client.post("/api/v1/analytics/delivery", content=b"{not json", headers={**auth_headers, "content-type": "application/json"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


async def test_payload_too_large(client, auth_headers, monkeypatch):
    r = await client.post(
        "/api/v1/analytics/delivery",
        content=b"x",
        headers={**auth_headers, "content-length": str(10**9), "content-type": "application/json"},
    )
    assert r.status_code == 413 and r.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


async def test_unknown_route_and_method(client, auth_headers):
    assert (await client.get("/api/v1/analytics/nope", headers=auth_headers)).json()["error"]["code"] == "NOT_FOUND"
    assert (await client.get("/api/v1/analytics/workload", headers=auth_headers)).status_code == 405


async def test_internal_error_is_sanitised(client, auth_headers, dataset, monkeypatch):
    from services import analytics as svc

    def boom(_req):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(svc, "delivery", boom)
    transport = httpx.ASGITransport(app=create_app(), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://analytics.test") as c:
        r = await c.post("/api/v1/analytics/delivery", json=dataset, headers=auth_headers)
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "secret internal detail" not in r.text


async def test_openapi_documents_endpoints(client):
    spec = (await client.get("/openapi.json")).json()
    for e in ENDPOINTS:
        assert f"/api/v1/analytics/{e}" in spec["paths"]
    assert "HTTPBearer" in spec["components"]["securitySchemes"]
