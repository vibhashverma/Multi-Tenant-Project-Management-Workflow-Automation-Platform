# Assessment 02 — Node.js / Express core API

## 1. Objective
Versioned REST APIs for organizations, invitations, teams, projects, milestones, tasks, subtasks, comments and activity with separated layers.

## 2. Requirements (from the assessment brief)
- Routes, controllers, services, repositories, validators, middleware, central errors
- `/api/v1`, validation, consistent envelope, pagination, filtering, sorting, search, request ids, authn/authz, tenant isolation, rate limiting

## 3. Features implemented
- 77 documented operations (`docs/api/openapi-core.json`). Envelope `{data, meta?}` / `{error:{code,message,requestId,details?}}`.
- Pagination `page/pageSize` (≤100), allow-listed `sort=field|-field`, comma-separated enum filters, search (incl. task key `WEB-12`).
- `X-Request-Id` propagated to logs, audit rows and the analytics service.
- Rate limits: 300/min per user, 10/min per IP on credential endpoints (Redis-backed with in-memory fallback).

## 4. Architecture and design decisions
- Feature modules under `backend/src/modules/<feature>/` each with `*.routes|controller|service|repository|schemas.ts` (small modules keep the same sections in one file).
- Every tenant route is mounted under `/organizations/:orgId` behind `resolveTenant` → membership required; foreign ids are reported as **404** to prevent enumeration.
- Resource-level authorization (`project.access.ts`) on top of RBAC (`shared/src/index.ts`).
- No N+1: grouped progress queries (`groupBy`) for lists.

## 5. Technologies
Express 5, TypeScript, Zod 4, Prisma 6, pino, helmet, rate-limiter-flexible, Vitest + Supertest.

## 6. Folder structure
`backend/src/{config,lib,middleware,modules,routes,events,jobs,integrations,realtime,docs,utils}`, `backend/tests/{unit,integration,helpers}`.

## 7. Environment configuration
`backend/.env.example` (every variable documented and validated at start-up).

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
See Swagger UI at `http://localhost:4000/docs` and `docs/api/openapi-core.json`; Postman: `postman/worksphere-collection.json`.

## 11. Database changes
Uses the schema from Assessment 03.

## 12. Automated tests
`cd backend && npx vitest run tests/integration/api-core.test.ts tests/integration/rbac.test.ts`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

## 14. Evidence
`evidence/assessment-12/test-results/assessment-12-backend-tests.txt` (full run), `postman/`, `docs/api/`. Swagger screenshot: see manual checklist.

## 15. Acceptance criteria checklist
- [x] Versioned REST API with layered modules
- [x] Validation errors with field paths; safe 500s
- [x] Pagination/filter/sort/search, request ids, rate limits
- [x] Authorization and tenant tests pass

## 16. Known limitations
Offset pagination (not cursor) — fine for the expected list sizes; documented.

## 17. Future improvements
Cursor pagination for activity feeds; ETag/If-None-Match caching for reads.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**My tasks**

![My tasks](../../../evidence/assessment-02/screenshots/assessment-02-my-tasks.png)

**Projects list**

![Projects list](../../../evidence/assessment-02/screenshots/assessment-02-projects-list.png)

**Task list filters**

![Task list filters](../../../evidence/assessment-02/screenshots/assessment-02-task-list-filters.png)
