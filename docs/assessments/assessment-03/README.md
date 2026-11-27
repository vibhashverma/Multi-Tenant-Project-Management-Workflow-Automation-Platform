# Assessment 03 — PostgreSQL data model

## 1. Objective
Normalized schema with FKs, unique constraints, indexes, migrations and tenant ownership; tested integrity.

## 2. Requirements (from the assessment brief)
- Organization, membership, project, task, comment, attachment and audit tables
- FKs, uniques, indexes, migrations, seeds, tenant ownership, transactions
- Tests: duplicates, invalid FKs, tenant boundary, rollback, concurrent updates, duplicate events

## 3. Features implemented
- 29 tables (`backend/prisma/schema.prisma`), one migration `prisma/migrations/*_init` + `prisma/sql/integrity.sql` appended to it.
- **Composite tenant FKs:** children reference `(parent_id, organization_id)`; people are referenced through `organization_memberships(organization_id, user_id)` → cross-tenant rows are impossible even for buggy code.
- Partial unique (one PENDING invite per org+email), case-insensitive e-mail unique, CHECK constraints (version ≥ 1, project key format, completed ⇒ DONE, size limits), **append-only triggers** on `audit_logs` (no UPDATE/DELETE) and `activity_events` (no UPDATE).
- Optimistic concurrency `tasks.version`; outbox `domain_events`; idempotency tables (`notifications.dedupe_key`, `workflow_executions(rule_id,event_id)`, `webhook_events(provider,external_id)`, `job_records`).
- Soft deletes for tasks/comments/memberships so history and FKs stay valid.

## 4. Architecture and design decisions
- UUID PKs; `timestamptz(3)`; explicit enums for statuses/priorities/roles.
- Indexes follow measured query paths (e.g. `tasks(organization_id, assignee_id, status)`, activity by `(organization_id, task_id, created_at desc)`); EXPLAIN evidence in incident 1.
- Migration discipline: Prisma does not model partial indexes/triggers, so new migrations must be generated with `--create-only` and reviewed so they do not drop them.

## 5. Technologies
PostgreSQL 18 (tested), Prisma 6.19 (chosen for typed queries + migrations; raw SQL where Prisma cannot express a constraint).

## 6. Folder structure
`backend/prisma/{schema.prisma,migrations,sql,seed.ts}`, `docs/database/README.md` (ER diagram).

## 7. Environment configuration
`DATABASE_URL`, `TEST_DATABASE_URL`.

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
n/a

## 11. Database changes
Migration + integrity SQL as above; seed is idempotent.

## 12. Automated tests
`cd backend && npx vitest run tests/integration/database.test.ts tests/integration/tenant-isolation.test.ts tests/integration/task-concurrency.test.ts`

## 13. Actual test results
| Suite | Command | Result (captured 2026-11-27) |
|---|---|---|
| Backend unit + integration (Vitest + Supertest, real PostgreSQL + Redis) | `cd backend && npx vitest run --coverage` | **130 passed**, 0 failed — lines 81.5 %, statements 77.6 % |
| Frontend components (Vitest + RTL) | `cd frontend && npm test` | **17 passed** |
| Python (pytest + HTTPX) | `cd analytics-service && pytest --cov` | **56 passed**, 97 % coverage |
| End-to-end (Playwright, full live stack) | `cd frontend && npx playwright test` | **6 passed** |

`database.test.ts` proves: duplicate slug/e-mail/project key/team/invite/dedupe key/webhook id/execution rejected; invalid FKs rejected; CHECKs enforced; audit log immutable; transaction rollback leaves no partial rows; migration status clean.

## 14. Evidence
`docs/database/README.md` (Mermaid ER diagram), migration in repo, `evidence/assessment-03/logs/assessment-03-migration-results.txt`.

## 15. Acceptance criteria checklist
- [x] Normalized model with tenant ownership
- [x] Constraints enforced by PostgreSQL
- [x] All required integrity tests pass

## 16. Known limitations
No PostgreSQL row-level security (isolation is enforced by composite FKs + scoped repositories + tests).

## 17. Future improvements
Add RLS as a further layer; table partitioning for activity/audit at scale.

## Screenshots

Real captures of the app running locally with the seeded demo data (Playwright: `tests/e2e/journey.spec.ts` and `tests/demo/tour.spec.ts`). Full walkthrough video: [`evidence/demo/worksphere-demo.webm`](../../../evidence/demo/worksphere-demo.webm).

**Kanban board seeded**

![Kanban board seeded](../../../evidence/assessment-03/screenshots/assessment-03-kanban-board-seeded.png)

**Milestones**

![Milestones](../../../evidence/assessment-03/screenshots/assessment-03-milestones.png)

**Task detail comments subtasks**

![Task detail comments subtasks](../../../evidence/assessment-03/screenshots/assessment-03-task-detail-comments-subtasks.png)

**Teams**

![Teams](../../../evidence/assessment-03/screenshots/assessment-03-teams.png)
