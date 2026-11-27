# Assessment 06 — FastAPI analytics service

## 1. Objective
Independently deployable service for project health, workload, cycle time, delivery, overdue and productivity analytics.

## 2. Requirements (from the assessment brief)
- `/health`, `/ready`, `POST /api/v1/analytics/{project-health,workload,cycle-time,delivery,overdue}` (+ productivity)
- Pydantic validation, service auth, structured errors, independent config, unit + HTTPX tests, samples

## 3. Features implemented
- Stateless: the core API sends a tenant-scoped, minimal dataset (no titles/e-mails — tested); this service never touches the DB.
- Formulas: health = 100 − 40·overdueRatio − 20·blockedRatio − 40·max(0, −scheduleVariance) (ON_TRACK ≥ 75, AT_RISK ≥ 50); utilization = open estimate hours / weekly capacity; cycle = completed − started; lead = completed − created; on-time = completed ≤ due.
- Bearer service token compared with `hmac.compare_digest`; body-size guard; error envelope identical to the core API; JSON logs with request id; `/metrics`.
- Express client: 5 s timeout, 3 attempts with jittered backoff on network/502–504 (safe: pure computation), 503 `DEPENDENCY_UNAVAILABLE` to users (tested).

## 4. Architecture and design decisions
Shares metric helpers with Assessment 05 (`worksphere_processing.metrics`).

## 5. Technologies
FastAPI, Pydantic v2, pydantic-settings, uvicorn, pytest, HTTPX.

## 6. Folder structure
`analytics-service/{app,routers,schemas,services,tests}`.

## 7. Environment configuration
`analytics-service/.env.example`.

## 8–9. Installation and execution
```bash
# Prerequisites: Node 22, Python 3.11+, PostgreSQL 16+, Redis 5+ (see root README)
cd backend && npm ci && cp .env.example .env    # fill in secrets
npx prisma migrate deploy && npm run db:seed
npm run dev            # API  http://localhost:4000  (Swagger: /docs)
npm run dev:worker     # background worker
cd ../analytics-service && python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt
.venv/Scripts/uvicorn app.main:app --port 8000
cd ../frontend && npm ci && cp .env.example .env.local && npm run dev   # http://localhost:3000
```
Demo accounts (password `WorkSphere!2026`): `admin@worksphere.test`, `owner@acme.test`, `pm@acme.test`, `dev@acme.test`, `auditor@acme.test`, `owner@globex.test` (second tenant).

## 10. API endpoints
Swagger UI `http://localhost:8000/docs`; spec `docs/api/openapi-analytics.json`.

## 11. Database changes
n/a

## 12. Automated tests
`cd analytics-service && pytest --cov && ruff check . && mypy .`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

ruff and mypy: clean. Hand-computed expectations in `tests/test_analytics_unit.py`.

## 14. Evidence
`evidence/assessment-06/test-results/assessment-06-pytest.txt`, `evidence/assessment-06/screenshots/assessment-06-analytics-dashboard.png` (UI rendering live results).

## 15. Acceptance criteria checklist
- [x] All endpoints + health/ready
- [x] Validation, auth, structured errors
- [x] Tests pass (56)

## 16. Known limitations
Synchronous computation capped at 50k tasks/request; larger orgs use the hourly snapshot job.

## 17. Future improvements
Streaming/columnar payloads, caching by dataset hash.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Analytics dashboard seeded**

![Analytics dashboard seeded](../../../evidence/assessment-06/screenshots/assessment-06-analytics-dashboard-seeded.png)

**Analytics dashboard**

![Analytics dashboard](../../../evidence/assessment-06/screenshots/assessment-06-analytics-dashboard.png)

**Swagger analytics api**

![Swagger analytics api](../../../evidence/assessment-06/screenshots/assessment-06-swagger-analytics-api.png)
