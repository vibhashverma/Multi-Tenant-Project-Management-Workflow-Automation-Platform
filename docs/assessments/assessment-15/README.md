# Assessment 15 — Architecture and incident response

## 1. Objective
Architecture diagrams and six incident drills with root-cause analysis.

## 2. Requirements (from the assessment brief)
- 8 diagrams; drills: DB latency, Redis outage, duplicate jobs, e-mail failure, stale task updates, cross-tenant access; RCA for each

## 3. Features implemented
- Diagrams (Mermaid): `docs/architecture/README.md` — system, frontend/backend, ER (`docs/database/README.md`), service communication, data flow, job processing, authentication, deployment.
- Incident reports: `docs/incidents/` (one file per incident, all RCA sections).
- Two drills found **real defects that were fixed with regression tests**: Redis outage blocked HTTP requests (bounded enqueue), and the task editor could overwrite another user's change after a live refresh (draft base version). The DB-latency drill led to a membership-lookup cache.

## 4. Architecture and design decisions


## 5. Technologies
n/a

## 6. Folder structure
`docs/architecture`, `docs/incidents`, `docs/technical-review.md`.

## 7. Environment configuration
`CHAOS_DB_LATENCY_MS` (ignored in production), `EMAIL_PROVIDER=failing`.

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
Regression tests: `tests/unit/enqueue-timeout.test.ts`, `task-concurrency.test.ts`, `jobs-workflows.test.ts`, `tenant-isolation.test.ts`, E2E capstone test.

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

## 14. Evidence
`evidence/assessment-15/logs/` (DB latency + Redis outage drill logs with before/after), `evidence/assessment-15/screenshots/` (conflict dialog, cross-tenant denial).

## 15. Acceptance criteria checklist
- [x] Diagrams
- [x] All six drills documented with RCA; four executed live/automated with logs, two (duplicate jobs, e-mail failure) via automated failure-injection tests

## 16. Known limitations
Drills ran locally, not on production infrastructure.

## 17. Future improvements
Game-day automation in staging.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Cross tenant ui denied**

![Cross tenant ui denied](../../../evidence/assessment-15/screenshots/assessment-15-cross-tenant-ui-denied.png)

**Org audit log**

![Org audit log](../../../evidence/assessment-15/screenshots/assessment-15-org-audit-log.png)

**Platform admin audit**

![Platform admin audit](../../../evidence/assessment-15/screenshots/assessment-15-platform-admin-audit.png)

**Platform admin organizations**

![Platform admin organizations](../../../evidence/assessment-15/screenshots/assessment-15-platform-admin-organizations.png)

**Platform admin overview**

![Platform admin overview](../../../evidence/assessment-15/screenshots/assessment-15-platform-admin-overview.png)

**Readiness probe**

![Readiness probe](../../../evidence/assessment-15/screenshots/assessment-15-readiness-probe.png)

**Stale update conflict dialog**

![Stale update conflict dialog](../../../evidence/assessment-15/screenshots/assessment-15-stale-update-conflict-dialog.png)

**Unknown org 404**

![Unknown org 404](../../../evidence/assessment-15/screenshots/assessment-15-unknown-org-404.png)
