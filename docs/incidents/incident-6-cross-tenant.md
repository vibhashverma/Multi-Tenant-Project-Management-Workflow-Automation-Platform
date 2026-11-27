# Incident 6 — Cross-tenant access attempt

**Description.** A user of organization A tries to read or modify organization B data.

**Steps to reproduce.**
Two tenants (`tenant-isolation.test.ts`): foreign org ids in URLs for every role; foreign task/project ids under own org URL; foreign ids in bodies (assignee, team member, project member, milestone, workflow refs); list/search leakage; direct inserts with mismatched tenant; UI navigation to a foreign org.

**Expected behaviour.** Server-side denial (404 for reads to avoid enumeration, 422 for foreign body ids) and no data change.

**Actual behaviour.** All 21 tests pass; DB composite FKs reject cross-tenant rows even when bypassing the API; final check confirms the foreign task is unchanged (v1, no comments).

**Logs and observations.** Test output; screenshot `evidence/assessment-15/screenshots/assessment-15-cross-tenant-ui-denied.png`.

**Root cause.** n/a (design held).

**Corrective action.** None.

**Regression test.** `tenant-isolation.test.ts`, E2E isolation test.

**Recovery verification.** Data unchanged (asserted).

**Prevention.** Keep every repository query tenant-scoped; composite FKs; add RLS as an extra layer.
