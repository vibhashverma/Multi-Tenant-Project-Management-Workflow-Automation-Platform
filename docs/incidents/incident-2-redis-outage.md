# Incident 2 — Redis outage

**Description.** Redis (queues, rate limits, real-time fan-out) becomes unavailable.

**Steps to reproduce.**
1. Stop Redis. 2. `GET /ready`. 3. Create a task. 4. Restart Redis. 5. Inspect `domain_events` and worker logs.

**Expected behaviour.** API keeps serving (degraded), events are buffered in the outbox and delivered after recovery.

**Actual behaviour.** `/ready` correctly reported `degraded`, login worked (rate limiter fell back to memory) **but task creation hung** until Redis came back.

**Logs and observations.** `evidence/assessment-15/logs/assessment-15-incident-2-redis-outage.txt` (before fix, after fix, recovery).

**Root cause.** BullMQ producer connections keep an offline command queue; `queue.add()` therefore waited indefinitely for reconnection, and the API awaited it after committing the transaction.

**Corrective action.** `enqueue()` is now bounded (`ENQUEUE_TIMEOUT_MS = 1500`); on timeout `publishEvents` leaves the event in the outbox. If the buffered add later succeeds, the relay's re-enqueue with the same jobId is ignored by BullMQ (no duplicates). Readiness probe also waits for an in-progress first connection to avoid false alarms.

**Regression test.** `backend/tests/unit/enqueue-timeout.test.ts` (unreachable Redis → rejects within the bound; publishEvents resolves).

**Recovery verification.** After the fix: `HTTP 201 in 1.56 s` during the outage; event shown `published = f`; after restart the worker logged `redis connection restored` and `outbox relay published events (1)`, the workflow rule ran and the task moved to IN_PROGRESS (v2).

**Prevention.** Outbox for all side effects; chaos test in staging; alert on `publish_attempts > 0` / unpublished outbox age.
