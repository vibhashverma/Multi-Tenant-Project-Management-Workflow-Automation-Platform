# Incident 5 — Stale task updates (capstone)

**Description.** Two users edit the same task at nearly the same time.

**Steps to reproduce.**
API: both PATCH with `version: 1` concurrently (10 repetitions). UI: two browser sessions open the task; A saves; B saves a stale edit.

**Expected behaviour.** One write wins, the other gets 409 with the current state; no silent overwrite; history records the rejected attempt; no duplicate notifications.

**Actual behaviour.** API: always exactly one 200 + one 409, history `created → updated → update_rejected → updated`. **UI (first run): no conflict appeared** — B's edit silently replaced A's title.

**Logs and observations.** Playwright failure trace (`frontend/test-results`) and the fixed run.

**Root cause.** Real-time events refreshed B's page to v3 while B had unsaved edits; the form then submitted with the *live* version (v3), so the server accepted it and the stale title overwrote A's change. The backend was correct; the client lost track of which version the user had actually seen.

**Corrective action.** The edit draft now stores its base version and base values; saving sends the base version and only fields that differ from the base; the form warns "vN was saved by someone else meanwhile". Sidebar saves keep the draft text and only advance the base when applied directly on top of it.

**Regression test.** E2E `capstone: two sessions edit the same task…` (now passing) + API tests in `task-concurrency.test.ts`.

**Recovery verification.** Conflict dialog shown (`evidence/assessment-15/screenshots/assessment-15-stale-update-conflict-dialog.png`), B keeps the latest version, history shows the rejected attempt.

**Prevention.** Any client that edits must send the version it rendered, never the latest cached one; covered by the E2E test.
