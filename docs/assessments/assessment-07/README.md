# Assessment 07 — Real-time updates and job queues

## 1. Objective
Live task/project updates and reliable background processing for notifications, reminders and analytics.

## 2. Requirements (from the assessment brief)
- Real-time task/project updates, notification/reminder/analytics jobs, Redis + BullMQ, workers
- Retries, idempotency, dead-letter, failed-job tracking, restart recovery, graceful shutdown

## 3. Features implemented
- **Transactional outbox** (`domain_events`) written in the same transaction as the change; published to BullMQ with `jobId = eventId`; a relay re-publishes anything unpublished (Redis outage safe).
- Queues: `domain-events` (notifications + workflows), `emails`, `reminders` (every 15 min), `analytics` (hourly snapshots), `maintenance` (outbox relay), `dead-letter`.
- Idempotency layers: BullMQ jobId dedupe → `notifications.dedupe_key` UNIQUE with `INSERT … ON CONFLICT DO NOTHING` → e-mail status check → `workflow_executions(rule_id,event_id)` UNIQUE → deterministic overdue event ids.
- Exponential backoff; `UnrecoverableError` for permanent failures (no blind retry); exhausted jobs copied to `dead-letter` and recorded `DEAD_LETTERED` in `job_records`; admin re-queue.
- Stalled-job re-delivery after worker crash; SIGTERM waits for active jobs.
- Socket.IO with JWT handshake, server-authorised room joins, Redis adapter/emitter so workers can push.

## 4. Architecture and design decisions
The same worker image runs as notification-worker and analytics-worker via `WORKER_QUEUES` (`workers/README.md`).

## 5. Technologies
BullMQ 5, ioredis, Socket.IO 4 + redis adapter/emitter.

## 6. Folder structure
`backend/src/{jobs,events,realtime,worker.ts}`, `backend/src/modules/{notifications,workflows}`.

## 7. Environment configuration
`REDIS_URL`, `QUEUES_ENABLED`, `REALTIME_ENABLED`, `WORKER_QUEUES`, `WORKER_CONCURRENCY`.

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
Notifications API under `/organizations/{orgId}/notifications…`; admin `/admin/{queues,jobs}`.

## 11. Database changes
`domain_events`, `notifications`, `job_records`, `workflow_executions`.

## 12. Automated tests
`cd backend && npx vitest run tests/integration/jobs-workflows.test.ts tests/integration/task-concurrency.test.ts tests/unit/enqueue-timeout.test.ts`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

Includes real BullMQ-against-Redis tests: retry then succeed with a single side effect; UnrecoverableError + exhausted jobs dead-lettered; colon-free job ids.

## 14. Evidence
`evidence/assessment-07/screenshots/assessment-07-notification-center.png`, live worker logs in `evidence/assessment-15/logs/`, Playwright journey (notification received after assignment/comment).

## 15. Acceptance criteria checklist
- [x] Real-time + queues + workers
- [x] Retries, idempotency, dead-letter, recovery
- [x] Duplicate-notification and retry tests pass

## 16. Known limitations
At-least-once e-mail: a crash between SMTP acceptance and status update can send one duplicate (SMTP has no idempotency key) — documented.

## 17. Future improvements
Provider idempotency keys (SES/Postmark API), Bull Board UI.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Notification center**

![Notification center](../../../evidence/assessment-07/screenshots/assessment-07-notification-center.png)

**Notifications**

![Notifications](../../../evidence/assessment-07/screenshots/assessment-07-notifications.png)

**Platform admin jobs dlq**

![Platform admin jobs dlq](../../../evidence/assessment-07/screenshots/assessment-07-platform-admin-jobs-dlq.png)

**Project activity feed**

![Project activity feed](../../../evidence/assessment-07/screenshots/assessment-07-project-activity-feed.png)

**Workflow rules**

![Workflow rules](../../../evidence/assessment-07/screenshots/assessment-07-workflow-rules.png)
