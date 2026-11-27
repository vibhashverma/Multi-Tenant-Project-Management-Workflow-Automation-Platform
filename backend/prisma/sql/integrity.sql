-- ─────────────────────────────────────────────────────────────────────────────
-- WorkSphere: integrity rules that Prisma's schema language cannot express.
-- Appended to the initial migration (see prisma/migrations/*_init/migration.sql).
-- ─────────────────────────────────────────────────────────────────────────────

-- At most one PENDING invitation per (organization, e-mail). Accepted/revoked/
-- expired invitations stay as history and do not block a new invitation.
CREATE UNIQUE INDEX "invitations_one_pending_per_email"
  ON "invitations" ("organization_id", lower("email"))
  WHERE "status" = 'PENDING';

-- E-mail uniqueness is case-insensitive (the service also lower-cases).
CREATE UNIQUE INDEX "users_email_lower_key" ON "users" (lower("email"));

-- Domain CHECK constraints (defence in depth behind zod validation).
ALTER TABLE "tasks"
  ADD CONSTRAINT "tasks_version_positive" CHECK ("version" >= 1),
  ADD CONSTRAINT "tasks_number_positive" CHECK ("number" >= 1),
  ADD CONSTRAINT "tasks_title_not_blank" CHECK (length(btrim("title")) > 0),
  ADD CONSTRAINT "tasks_estimate_non_negative" CHECK ("estimate_hours" IS NULL OR "estimate_hours" >= 0),
  ADD CONSTRAINT "tasks_completed_requires_done" CHECK ("completed_at" IS NULL OR "status" = 'DONE');

ALTER TABLE "projects"
  ADD CONSTRAINT "projects_key_format" CHECK ("key" ~ '^[A-Z][A-Z0-9]{1,9}$'),
  ADD CONSTRAINT "projects_dates_ordered" CHECK ("start_date" IS NULL OR "due_date" IS NULL OR "due_date" >= "start_date"),
  ADD CONSTRAINT "projects_task_sequence_non_negative" CHECK ("task_sequence" >= 0);

ALTER TABLE "attachments"
  ADD CONSTRAINT "attachments_size_bounds" CHECK ("size_bytes" > 0 AND "size_bytes" <= 10485760);

ALTER TABLE "organization_memberships"
  ADD CONSTRAINT "memberships_removed_consistency"
  CHECK (("status" = 'REMOVED') = ("removed_at" IS NOT NULL));

-- Append-only history tables: audit and activity records can be inserted but
-- never modified or deleted by the application (or by a compromised account
-- using the application role). Cascading deletes of a whole organization are
-- also blocked for audit_logs (organizations are suspended, not deleted).
CREATE OR REPLACE FUNCTION worksphere_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'table % is append-only (% rejected)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "audit_logs_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION worksphere_reject_mutation();

CREATE TRIGGER "activity_events_no_update"
  BEFORE UPDATE ON "activity_events"
  FOR EACH ROW EXECUTE FUNCTION worksphere_reject_mutation();
