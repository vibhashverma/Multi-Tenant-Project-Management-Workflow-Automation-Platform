# Database

PostgreSQL is the system of record (29 tables). Schema: `backend/prisma/schema.prisma`; migration: `backend/prisma/migrations/`; extra integrity SQL: `backend/prisma/sql/integrity.sql`.

```mermaid
erDiagram
  users ||--o{ organization_memberships : has
  organizations ||--o{ organization_memberships : has
  organizations ||--o{ invitations : issues
  organizations ||--o{ teams : has
  teams ||--o{ team_members : has
  organization_memberships ||--o{ team_members : "(org_id,user_id)"
  organizations ||--o{ projects : owns
  teams |o--o{ projects : "(team_id,org_id)"
  projects ||--o{ project_members : has
  organization_memberships ||--o{ project_members : "(org_id,user_id)"
  projects ||--o{ milestones : has
  projects ||--o{ tasks : "(project_id,org_id)"
  milestones |o--o{ tasks : "(milestone_id,org_id)"
  organization_memberships |o--o{ tasks : "assignee (org_id,user_id)"
  tasks ||--o{ subtasks : has
  tasks ||--o{ comments : has
  tasks ||--o{ attachments : has
  tasks ||--o{ activity_events : history
  organizations ||--o{ audit_logs : "append-only"
  organizations ||--o{ domain_events : outbox
  organizations ||--o{ workflow_rules : has
  workflow_rules ||--o{ workflow_executions : "UNIQUE(rule,event)"
  users ||--o{ notifications : receives
  users ||--o{ sessions : has
  sessions ||--o{ refresh_tokens : rotates
  users ||--o{ password_reset_tokens : has
  organizations ||--o{ calendar_feeds : has
  organizations ||--o{ analytics_snapshots : has
```
Standalone: `webhook_events` (UNIQUE provider+external_id), `job_records` (UNIQUE queue+job_id), `platform_settings`.

Commands: `npx prisma migrate deploy` (apply), `npm run db:seed` (demo data, idempotent), `npx prisma migrate status`. New schema changes: `npx prisma migrate dev --create-only`, then review the SQL so it does not drop the partial/functional indexes or triggers from `integrity.sql`.
