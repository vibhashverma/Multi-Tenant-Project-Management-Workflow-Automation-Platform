# Assessment 13 — API documentation

## 1. Objective
OpenAPI/Swagger docs for both services and a Postman collection.

## 2. Requirements (from the assessment brief)
- OpenAPI for Express and FastAPI, Swagger UI, auth, examples, validation errors, pagination, filtering, webhooks, rate limits, versioning; Postman with env, auth, org/project/task/comment/analytics/webhook requests, success + failure examples

## 3. Features implemented
- Express spec is **generated from the same zod schemas used for validation** (zod 4 → JSON Schema) so it cannot drift; 77 operations; served at `/api/v1/openapi.json` and Swagger UI `/docs`; exported to `docs/api/openapi-core.json`.
- FastAPI spec at `/openapi.json`, `/docs`; exported to `docs/api/openapi-analytics.json`.
- Descriptions cover auth (bearer + refresh cookie), envelope, pagination, filtering/sorting, rate limits and headers, versioning, tenancy, webhook signature scheme; examples for 400/401/403/404/409 (version conflict)/422/429/503.
- `postman/worksphere-collection.json` (112 requests incl. direct analytics calls; login test script stores the token; example responses) + `postman/worksphere-local.postman_environment.json`. Regenerate with `npm run openapi:export`.

## 4. Architecture and design decisions


## 5. Technologies
zod 4 JSON Schema, swagger-ui-express, FastAPI OpenAPI.

## 6. Folder structure
`backend/src/docs`, `backend/scripts/export-openapi.ts`, `docs/api`, `postman/`.

## 7. Environment configuration
n/a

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
All endpoints.

## 11. Database changes
n/a

## 12. Automated tests
`api-core.test.ts` asserts the spec is served and has > 60 paths.

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

## 14. Evidence
`docs/api/*.json`, `postman/*.json`; Swagger screenshots: manual checklist.

## 15. Acceptance criteria checklist
- [x] Both specs + Swagger UI
- [x] Postman collection with environment and examples

## 16. Known limitations
Response schemas are envelopes with examples rather than full per-endpoint JSON schemas.

## 17. Future improvements
Typed response schemas (zod) for every endpoint.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Swagger core api**

![Swagger core api](../../../evidence/assessment-13/screenshots/assessment-13-swagger-core-api.png)
