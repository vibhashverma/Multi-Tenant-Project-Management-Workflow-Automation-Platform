# Incident 3 — Duplicate job execution

**Description.** The same domain event is delivered more than once (retry after crash, duplicate enqueue, two workers).

**Steps to reproduce.**
`task-concurrency.test.ts` processes one assignment event 4 times (2 concurrently); `jobs-workflows.test.ts` enqueues the same jobId twice into real BullMQ and re-runs the reminder scan 4× (2 concurrently) and workflow events twice.

**Expected behaviour.** Exactly one notification / workflow execution / overdue event.

**Actual behaviour.** Exactly one in every case.

**Logs and observations.** Test output in `evidence/assessment-12/test-results/assessment-12-backend-tests.txt`.

**Root cause.** n/a — layered idempotency (jobId dedupe, `notifications.dedupe_key` UNIQUE + ON CONFLICT DO NOTHING, `workflow_executions(rule_id,event_id)`, deterministic UUIDv5 overdue event ids, e-mail SENT check).

**Corrective action.** None required. A real defect found nearby during live running (job ids containing `:` rejected by BullMQ, causing e-mails to be skipped on retry) was fixed: ids are sanitised and e-mails are re-enqueued for every still-PENDING notification on each run.

**Regression test.** Duplicate-processing tests above + `toJobId` regression test against real Redis.

**Recovery verification.** Verified by counts in the tests.

**Prevention.** Never rely on a single dedupe layer; every handler must be safe to run twice.
