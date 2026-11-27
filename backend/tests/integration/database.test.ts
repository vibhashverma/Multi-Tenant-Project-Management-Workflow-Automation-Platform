/** Assessment 03: integrity enforced by PostgreSQL itself, independent of application code. */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { app, auth, createTask, createUser, prisma, request, resetDb, tenant } from '../helpers/factory';

let T: Awaited<ReturnType<typeof tenant>>;

beforeAll(async () => {
  await resetDb();
  T = await tenant('D');
});

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'OK';
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError) return e.code === 'P2010' ? `P2010 ${e.message}` : e.code;
    return (e as Error).message;
  }
};

describe('migrations', () => {
  it('all committed migrations are applied and the schema matches prisma/schema.prisma', () => {
    const cli = path.resolve(__dirname, '../../node_modules/prisma/build/index.js');
    const out = execFileSync(process.execPath, [cli, 'migrate', 'status'], { cwd: path.resolve(__dirname, '../..'), env: { ...process.env }, encoding: 'utf8' });
    expect(out).toMatch(/Database schema is up to date/);
  });
});

describe('unique constraints (duplicate records)', () => {
  it('organization slug, user e-mail (case-insensitive), project key per org, team name per org', async () => {
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: T.org.id } });
    expect(await code(prisma.organization.create({ data: { name: 'Dup', slug: org.slug } }))).toBe('P2002');
    expect(await code(prisma.user.create({ data: { email: T.owner.email.toUpperCase(), name: 'Dup', passwordHash: 'x' } }))).toBe('P2002');
    expect(await code(prisma.project.create({ data: { organizationId: T.org.id, key: T.project.key, name: 'Dup', createdById: T.owner.id } }))).toBe('P2002');
    await prisma.team.create({ data: { organizationId: T.org.id, name: 'Unique' } });
    expect(await code(prisma.team.create({ data: { organizationId: T.org.id, name: 'Unique' } }))).toBe('P2002');
  });

  it('the same project key is allowed in a different organization', async () => {
    const other = await tenant('D2');
    expect(await code(prisma.project.create({ data: { organizationId: other.org.id, key: T.project.key, name: 'Same key elsewhere', createdById: other.owner.id } }))).toBe('OK');
  });

  it('only one PENDING invitation per org + e-mail (partial unique index), history is not blocked', async () => {
    const data = { organizationId: T.org.id, email: 'pending@example.test', role: 'MEMBER' as const, invitedById: T.owner.id, expiresAt: new Date(Date.now() + 1e6) };
    await prisma.invitation.create({ data: { ...data, tokenHash: 'a'.repeat(64) } });
    expect(await code(prisma.invitation.create({ data: { ...data, tokenHash: 'b'.repeat(64) } }))).toBe('P2002');
    await prisma.invitation.updateMany({ where: { email: 'pending@example.test' }, data: { status: 'REVOKED' } });
    expect(await code(prisma.invitation.create({ data: { ...data, tokenHash: 'c'.repeat(64) } }))).toBe('OK');
  });

  it('duplicate notification dedupe keys and webhook event ids are rejected', async () => {
    const n = { organizationId: T.org.id, userId: T.member.id, type: 'TASK_UPDATED' as const, title: 'x', dedupeKey: 'evt:dup:1' };
    await prisma.notification.create({ data: n });
    expect(await code(prisma.notification.create({ data: n }))).toBe('P2002');
    const w = { provider: 'calendar', externalId: 'evt_1', eventType: 'x', payload: {} };
    await prisma.webhookEvent.create({ data: w });
    expect(await code(prisma.webhookEvent.create({ data: w }))).toBe('P2002');
  });

  it('duplicate (rule, event) workflow executions are rejected', async () => {
    const rule = await prisma.workflowRule.create({ data: { organizationId: T.org.id, name: 'r', trigger: 'TASK_CREATED', actions: [], createdById: T.owner.id } });
    const e = { organizationId: T.org.id, ruleId: rule.id, eventId: '00000000-0000-4000-8000-000000000001', status: 'SUCCEEDED' as const };
    await prisma.workflowExecution.create({ data: e });
    expect(await code(prisma.workflowExecution.create({ data: e }))).toBe('P2002');
  });
});

describe('foreign keys and CHECK constraints', () => {
  it('rejects references to rows that do not exist', async () => {
    expect(await code(prisma.task.create({ data: { organizationId: T.org.id, projectId: '00000000-0000-4000-8000-000000000000', number: 1, title: 'Orphan', reporterId: T.owner.id } }))).toBe('P2003');
    expect(await code(prisma.organizationMembership.create({ data: { organizationId: T.org.id, userId: '00000000-0000-4000-8000-000000000000', role: 'MEMBER' } }))).toBe('P2003');
  });

  it('enforces domain checks in the database', async () => {
    const t = await createTask(T.pm, T.org.id, T.project.id);
    expect(await code(prisma.$executeRawUnsafe(`UPDATE tasks SET version = 0 WHERE id = '${t.id}'`))).toMatch(/tasks_version_positive|23514/);
    expect(await code(prisma.$executeRawUnsafe(`UPDATE tasks SET completed_at = now() WHERE id = '${t.id}'`))).toMatch(/tasks_completed_requires_done|23514/);
    expect(await code(prisma.$executeRawUnsafe(`UPDATE projects SET key = 'lower' WHERE id = '${T.project.id}'`))).toMatch(/projects_key_format|23514/);
  });

  it('audit log is append-only; activity events cannot be rewritten', async () => {
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { organizationId: T.org.id } });
    expect(await code(prisma.auditLog.update({ where: { id: entry.id }, data: { action: 'tampered' } }))).toMatch(/append-only/);
    expect(await code(prisma.auditLog.delete({ where: { id: entry.id } }))).toMatch(/append-only/);
    const act = await prisma.activityEvent.findFirstOrThrow({ where: { organizationId: T.org.id } });
    expect(await code(prisma.activityEvent.update({ where: { id: act.id }, data: { type: 'tampered' } }))).toMatch(/append-only/);
  });
});

describe('transactions', () => {
  it('rolls back every write when a step fails (no partial organization)', async () => {
    const before = await prisma.organization.count();
    const u = await createUser();
    await expect(
      prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({ data: { name: 'Half', slug: `half-${Date.now()}` } });
        await tx.organizationMembership.create({ data: { organizationId: org.id, userId: u.id, role: 'OWNER' } });
        await tx.organizationMembership.create({ data: { organizationId: org.id, userId: u.id, role: 'MEMBER' } }); // duplicate → fails
      }),
    ).rejects.toThrow();
    expect(await prisma.organization.count()).toBe(before);
  });

  it('a failed API transaction leaves no outbox event, activity or partial task', async () => {
    const tasksBefore = await prisma.task.count();
    const eventsBefore = await prisma.domainEvent.count();
    const res = await request(app)
      .post(`/api/v1/organizations/${T.org.id}/projects/${T.project.id}/tasks`)
      .set(auth(T.pm))
      .send({ title: 'Will fail', milestoneId: '00000000-0000-4000-8000-000000000000' });
    expect(res.status).toBe(422);
    expect(await prisma.task.count()).toBe(tasksBefore);
    expect(await prisma.domainEvent.count()).toBe(eventsBefore);
  });

  it('task creation writes task, activity and outbox event atomically', async () => {
    const t = await createTask(T.pm, T.org.id, T.project.id, { title: 'Atomic' });
    expect(await prisma.activityEvent.count({ where: { taskId: t.id, type: 'task.created' } })).toBe(1);
    expect(await prisma.domainEvent.count({ where: { aggregateId: t.id, type: 'task.created' } })).toBe(1);
  });
});
