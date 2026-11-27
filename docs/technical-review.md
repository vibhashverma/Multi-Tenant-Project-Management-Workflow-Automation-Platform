# Technical review guide

1. **Architecture** — `docs/architecture/README.md`. Next.js UI → Express (system of record, PostgreSQL) → FastAPI (stateless analytics) · Redis/BullMQ workers · nginx.
2. **Trace a journey (update a task):** `frontend/src/app/(app)/orgs/[orgId]/tasks/[taskId]/page.tsx` → `features/tasks/use-update-task.ts` → `services/index.ts taskService.update` → `PATCH /api/v1/organizations/:orgId/tasks/:taskId` → `middleware/authenticate.ts` → `middleware/tenant.ts` → `authorize.ts` → `modules/tasks/tasks.controller.ts` → `tasks.service.ts updateTaskCore` (transaction: version-guarded update, activity, outbox) → `events/publisher.ts` → worker `jobs/handlers/events.handler.ts` → notifications/workflows → Socket.IO → TanStack Query invalidation.
3. **Authentication flow** — Assessment 04 README + diagram 7.
4. **Multi-tenancy** — URL-scoped tenant + membership middleware, scoped repositories, composite FKs; proof: `tenant-isolation.test.ts`.
5. **Transactions** — task create/update, invitation accept (claim + user + membership), member removal (soft remove + unassign + cleanup), workflow execution claim + actions; rollback test in `database.test.ts`.
6. **Concurrent updates** — run `npx vitest run tests/integration/task-concurrency.test.ts`, or open the same task in two browsers (demo accounts) and save in both.
7. **Job retries** — `jobs-workflows.test.ts` (real BullMQ); Admin → Jobs → Re-queue.
8. **Duplicate notifications** — `processDomainEvent` ×4 test; `notifications.dedupe_key` UNIQUE.
9. **Logs** — JSON lines with `requestId`, `userId`, `organizationId`; error responses contain the same `requestId`.
10. **Run tests** — see root README "Testing".
11. **Debug an introduced defect** — e.g. remove `version: expectedVersion` from the `updateMany` where clause in `tasks.service.ts`: `task-concurrency.test.ts` fails immediately.
12. **Small change example** — add a permission to a role in `shared/src/index.ts` → UI navigation and API enforcement both follow; add a test in `rbac.test.ts`.
13. **Completed vs mocked** — see "Mocked / not done" in the root README.
