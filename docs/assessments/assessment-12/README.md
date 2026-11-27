# Assessment 12 — Testing strategy

## 1. Objective
Complete automated testing across tiers.

## 2. Requirements (from the assessment brief)
- Frontend component/form/navigation/permission tests; backend unit/API/middleware/authorization/validation; Python unit/analytics/invalid/failure; DB integration/migration/rollback/tenant/concurrency; Playwright journeys; critical cases

## 3. Features implemented
- **Backend (130):** auth (19), RBAC (11), tenant isolation incl. DB-level (21), concurrency capstone (9), API core (22), database (13), jobs & workflows incl. real BullMQ retries/DLQ (12), integrations (11), units (12+1).
- **Frontend (17):** role navigation, permission rendering, form validation, safe redirects, conflict dialog, keyboard menu.
- **Python (56):** streaming readers, validation, metrics, CLI exit codes, every analytics endpoint, auth, 413/422/500 paths.
- **E2E (6):** register → log in → create org → invite → member accepts → team → project → task → assign → update → comment → notification → analytics; two-session stale update; cross-tenant URL.
- Critical cases all covered: tenant isolation, concurrent edits, permission boundaries, job retries, duplicate notifications, external failure (analytics down, e-mail provider outage, Redis outage), invalid input, authentication failures.

## 4. Architecture and design decisions
Integration tests use a real PostgreSQL test database (migrations applied via `prisma migrate deploy`, data truncated per file) — no DB mocks.

## 5. Technologies
Vitest, Supertest, RTL, pytest, HTTPX, Playwright.

## 6. Folder structure
`backend/tests`, `frontend/tests`, `analytics-service/tests`.

## 7. Environment configuration
`TEST_DATABASE_URL`.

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
n/a

## 11. Database changes
n/a

## 12. Automated tests
`cd backend && npx vitest run --coverage` · `cd frontend && npm test && npx playwright test` · `cd analytics-service && pytest --cov`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

Coverage is **not** full: backend lines 81.5 %, Python 97 %, frontend unit ≈11 % (pages covered by E2E).

## 14. Evidence
`evidence/assessment-12/test-results/` (backend run log, JUnit XML, coverage summaries), `evidence/assessment-01/test-results/`, `evidence/assessment-06/test-results/`, Playwright screenshots across evidence folders.

## 15. Acceptance criteria checklist
- [x] All suites pass with captured logs
- [x] Coverage reports generated (honest numbers)

## 16. Known limitations
Low frontend unit coverage.

## 17. Future improvements
Visual regression, load tests (k6).

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Backend coverage report**

![Backend coverage report](../../../evidence/assessment-12/screenshots/assessment-12-backend-coverage-report.png)
