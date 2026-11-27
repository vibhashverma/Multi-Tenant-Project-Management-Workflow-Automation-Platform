# Incident 1 — Database latency

**Description.** Every query is slowed by 250 ms (simulating a congested network or overloaded DB).

**Steps to reproduce.**
1. `PORT=4100 CHAOS_DB_LATENCY_MS=250 npm run dev` (knob ignored when NODE_ENV=production).
2. `GET /api/v1/organizations/{org}/tasks?assigneeId=me…` against :4000 and :4100.

**Expected behaviour.** Requests slow down proportionally to the number of round trips and the slow-query log identifies the queries.

**Actual behaviour.** p50 33 ms → ~810 ms (×25). Slow-query warnings (`model`, `operation`, `durationMs`) and the `worksphere_db_query_duration_seconds` histogram pinpointed the session, membership, count and findMany queries.

**Logs and observations.** `evidence/assessment-15/logs/assessment-15-incident-1-db-latency.txt` (timings, log lines, histogram, EXPLAIN).

**Root cause.** Latency per query × **three serial round trips** before any work (session check → tenant membership → data). EXPLAIN shows the hot task query already uses an index (`tasks_organization_id_due_date_idx`), so it was not a missing index.

**Corrective action.** Membership lookups are cached in-process for 2 s and invalidated on role change, removal, invitation acceptance and organization suspension. Session validity is deliberately **not** cached so logout/revocation stays immediate. Result under the same fault: ~810 ms → ~530 ms (−35 %).

**Regression test.** Existing RBAC/removal tests prove role changes and removals still take effect immediately on the instance that made them (`rbac.test.ts`, 130/130 passing).

**Recovery verification.** Re-measured with the fix (see log). Removing the fault returns latency to baseline.

**Prevention.** Alert on p95 of `worksphere_db_query_duration_seconds`; keep request round trips flat (Promise.all for independent reads); connection pool sizing; cross-instance cache invalidation via Redis pub/sub if more API replicas are added.
