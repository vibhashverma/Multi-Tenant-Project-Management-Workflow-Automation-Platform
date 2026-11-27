# Assessment 08 — Third-party integrations

## 1. Objective
Safe integration with e-mail, object storage and webhooks/calendar.

## 2. Requirements (from the assessment brief)
- E-mail (invitations, assignment, reminders, notifications), object storage (upload/download/metadata/validation/authorization/signed URLs), webhooks (signature, validation, idempotency, duplicates, failure logging), sandbox payments only if plans exist

## 3. Features implemented
- **E-mail:** provider interface with `smtp` (nodemailer; works with Mailpit in Compose or any relay), `file` (**development adapter** — writes JSON files; used in tests/E2E), `failing` (incident drill). Timeouts, transient vs permanent classification, retries via queue.
- **Storage:** `s3` (AWS SDK v3; MinIO in Compose, presigned GET) and `local` (HMAC-signed, expiring URLs binding key+name+type). Allow-listed types, magic-byte sniffing, 10 MB limit, sanitised names, server-generated keys, authorization before signing, compensation on failed DB insert.
- **Webhooks:** `POST /api/v1/webhooks/calendar`, `X-WorkSphere-Signature: t=…,v1=HMAC-SHA256`, 5-min tolerance (replay defence), raw-body verification, `webhook_events(provider, external_id)` UNIQUE → duplicates acknowledged; failures recorded and re-processed on redelivery. Event `calendar.event.rescheduled` updates the task due date with optimistic concurrency.
- **Calendar:** private, revocable iCalendar (RFC 5545) feed of assigned tasks.
- **Payments:** not implemented — the product has no subscription plans (explicitly out of scope per the brief).

## 4. Architecture and design decisions


## 5. Technologies
nodemailer, @aws-sdk/client-s3 + presigner, multer.

## 6. Folder structure
`backend/src/integrations/{email,storage}`, `backend/src/modules/{attachments,webhooks,calendar}`.

## 7. Environment configuration
EMAIL_*, SMTP_*, STORAGE_*, SIGNED_URL_TTL_SECONDS, WEBHOOK_SECRET, WEBHOOK_TOLERANCE_SECONDS.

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
See OpenAPI tags Attachments, Webhooks, Calendar.

## 11. Database changes
`attachments`, `webhook_events`, `calendar_feeds`.

## 12. Automated tests
`cd backend && npx vitest run tests/integration/integrations.test.ts`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

**Honesty note:** no live third-party credentials were available. SMTP was exercised only through the file adapter locally (Mailpit is wired in Compose but not run here — Docker unavailable); S3 code path is implemented but was **not** tested against a real bucket; the local signed-URL adapter was tested end-to-end.

## 14. Evidence
Invitation e-mails captured by the file adapter and consumed by the Playwright test; integration test log in `evidence/assessment-12/`.

## 15. Acceptance criteria checklist
- [x] Signature verification, idempotency, duplicate prevention tested
- [x] Upload/download/authorization tested
- [x] Mocked/dev adapters clearly labelled

## 16. Known limitations
Single platform-wide webhook secret; S3/SMTP untested against live providers.

## 17. Future improvements
Per-tenant webhook secrets and outbound webhooks; virus scanning of uploads.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Org settings integrations**

![Org settings integrations](../../../evidence/assessment-08/screenshots/assessment-08-org-settings-integrations.png)

**Task attachments**

![Task attachments](../../../evidence/assessment-08/screenshots/assessment-08-task-attachments.png)
