# Incident drills — root-cause analyses

| # | Incident | How it was run | Defect found? | Regression test |
|---|---|---|---|---|
| 1 | [Database latency](incident-1-db-latency.md) | Live: second API with `CHAOS_DB_LATENCY_MS=250` | Latency amplification (3 serial round trips) → cache added | `rbac.test.ts` (membership changes still apply) |
| 2 | [Redis outage](incident-2-redis-outage.md) | Live: stopped Redis, created a task, restarted | **Yes** — HTTP request hung until Redis returned | `tests/unit/enqueue-timeout.test.ts` |
| 3 | [Duplicate jobs](incident-3-duplicate-jobs.md) | Automated: same event processed 4× incl. concurrently; real BullMQ duplicate enqueue | No (design held) | `task-concurrency.test.ts`, `jobs-workflows.test.ts` |
| 4 | [E-mail provider failure](incident-4-email-failure.md) | Automated: `FailingEmailProvider` + BullMQ exhausted retries | No | `jobs-workflows.test.ts` |
| 5 | [Stale task updates](incident-5-stale-updates.md) | Automated (API, 10 races) + Playwright two-session | **Yes** — UI-level stale overwrite after live refresh | E2E capstone test |
| 6 | [Cross-tenant access](incident-6-cross-tenant.md) | Automated API + DB + UI | No | `tenant-isolation.test.ts`, E2E |
