# Incident 4 — External e-mail provider failure

**Description.** The e-mail provider stops responding.

**Steps to reproduce.**
`EMAIL_PROVIDER=failing` (or `setEmailProvider(new FailingEmailProvider())` in tests).

**Expected behaviour.** Calls time out, jobs retry with backoff, then dead-letter; notifications stay visible in-app; nothing is sent twice.

**Actual behaviour.** Send timed out in < 5 s (bounded), threw `TransientEmailError`, attempt count recorded, status stayed `PENDING`; BullMQ test shows retries exhausted → dead-letter path; permanent errors (`UnrecoverableError`) are not retried.

**Logs and observations.** `jobs-workflows.test.ts` output.

**Root cause.** n/a (behaved as designed).

**Corrective action.** None.

**Regression test.** `provider outage: times out, throws for retry…`, `stops retrying UnrecoverableError…`.

**Recovery verification.** Admin → Jobs lists DEAD_LETTERED jobs; "Re-queue" re-runs them safely (handler skips already-SENT notifications).

**Prevention.** Alert on dead-letter count; provider failover (secondary SMTP).
