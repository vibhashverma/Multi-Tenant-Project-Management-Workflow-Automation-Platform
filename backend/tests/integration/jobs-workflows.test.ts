/** Assessment 07: idempotent jobs, retries, dead-lettering, reminders, outbox and workflow automation. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Queue, QueueEvents, Worker, UnrecoverableError } from 'bullmq';
import { Redis } from 'ioredis';
import { addProjectMember, addMember, app, auth, createTask, prisma, request, resetDb, tenant } from '../helpers/factory';
import { processDomainEvent } from '../../src/jobs/handlers/events.handler';
import { processEmail } from '../../src/jobs/handlers/email.handler';
import { scanReminders } from '../../src/jobs/handlers/reminders.handler';
import { relayOutbox } from '../../src/events/publisher';
import { setEmailProvider, FailingEmailProvider, TransientEmailError, type EmailProvider } from '../../src/integrations/email';
import { evaluateCondition } from '../../src/modules/workflows/workflow.engine';
import { toJobId } from '../../src/jobs/queues';

let T: Awaited<ReturnType<typeof tenant>>;
const base = () => `/api/v1/organizations/${T.org.id}`;

beforeAll(async () => {
  await resetDb();
  T = await tenant('J');
});
afterAll(() => setEmailProvider(undefined));

async function eventsFor(taskId: string, type: string) {
  return prisma.domainEvent.findMany({ where: { aggregateId: taskId, type } });
}

describe('notification e-mail job idempotency and failure handling', () => {
  it('sends once; a retried job after success is a no-op', async () => {
    const sent: string[] = [];
    const recorder: EmailProvider = { name: 'recorder', send: async (m) => (sent.push(m.idempotencyKey), { provider: 'recorder', messageId: m.idempotencyKey }) };
    setEmailProvider(recorder);
    const n = await prisma.notification.create({
      data: { organizationId: T.org.id, userId: T.member.id, type: 'TASK_ASSIGNED', title: 'Assigned', dedupeKey: `t:${Date.now()}`, emailStatus: 'PENDING' },
    });
    await processEmail({ kind: 'notification', notificationId: n.id }, 1);
    const again = await processEmail({ kind: 'notification', notificationId: n.id }, 2);
    expect(sent).toEqual([`notification:${n.id}`]);
    expect(again).toMatchObject({ skipped: true, reason: 'SENT' });
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).emailStatus).toBe('SENT');
  });

  it('provider outage: times out, throws for retry, records attempts and keeps status PENDING', async () => {
    setEmailProvider(new FailingEmailProvider());
    const n = await prisma.notification.create({
      data: { organizationId: T.org.id, userId: T.member.id, type: 'TASK_ASSIGNED', title: 'Assigned', dedupeKey: `f:${Date.now()}`, emailStatus: 'PENDING' },
    });
    const started = Date.now();
    await expect(processEmail({ kind: 'notification', notificationId: n.id }, 1)).rejects.toBeInstanceOf(TransientEmailError);
    expect(Date.now() - started).toBeLessThan(5000); // bounded by the timeout, does not hang
    const row = await prisma.notification.findUniqueOrThrow({ where: { id: n.id } });
    expect(row).toMatchObject({ emailStatus: 'PENDING', emailAttempts: 1 });
  });
});

describe('reminders', () => {
  it('due-soon reminders and overdue events are created once no matter how often the scan runs', async () => {
    const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
    const past = new Date(Date.now() - 48 * 3600_000).toISOString();
    const dueSoon = await createTask(T.pm, T.org.id, T.project.id, { title: 'Due soon', assigneeId: T.member.id, dueDate: soon });
    const overdue = await createTask(T.pm, T.org.id, T.project.id, { title: 'Overdue', assigneeId: T.member.id, dueDate: past });
    await scanReminders();
    await scanReminders();
    await Promise.all([scanReminders(), scanReminders()]);
    expect(await prisma.notification.count({ where: { entityId: dueSoon.id, type: 'TASK_DUE_SOON' } })).toBe(1);
    const evts = await eventsFor(overdue.id, 'task.overdue');
    expect(evts).toHaveLength(1);
    await processDomainEvent(evts[0]!.id);
    await processDomainEvent(evts[0]!.id);
    expect(await prisma.notification.count({ where: { entityId: overdue.id, type: 'TASK_OVERDUE' } })).toBe(1);
  });
});

describe('transactional outbox', () => {
  it('relay republishes events that were committed while the queue was unavailable', async () => {
    const t = await createTask(T.pm, T.org.id, T.project.id, { title: 'Outbox' });
    await prisma.domainEvent.updateMany({ where: { aggregateId: t.id }, data: { publishedAt: null, createdAt: new Date(Date.now() - 60_000) } });
    const n = await relayOutbox();
    expect(n).toBeGreaterThanOrEqual(1);
    expect(await prisma.domainEvent.count({ where: { aggregateId: t.id, publishedAt: null } })).toBe(0);
  });

  it('processing a missing (rolled-back) event is a safe no-op', async () => {
    expect(await processDomainEvent('00000000-0000-4000-8000-00000000dead')).toEqual({ skipped: true });
  });
});

describe('workflow automation', () => {
  it('creates, lists and validates rules', async () => {
    const bad = await request(app).post(`${base()}/workflows`).set(auth(T.owner)).send({ name: 'No actions', trigger: 'TASK_CREATED', actions: [] });
    expect(bad.status).toBe(400);
    const badCond = await request(app)
      .post(`${base()}/workflows`)
      .set(auth(T.owner))
      .send({ name: 'Bad cond', trigger: 'TASK_CREATED', conditions: [{ field: 'priority', operator: 'in', value: 'HIGH' }], actions: [{ type: 'SET_PRIORITY', priority: 'LOW' }] });
    expect(badCond.status).toBe(400);
    expect((await request(app).post(`${base()}/workflows`).set(auth(T.member)).send({})).status).toBe(403);
  });

  it('runs matching rules exactly once per event, records executions, and skips non-matching ones', async () => {
    const helper = await addMember(T.org.id, 'MEMBER', 'Triage Bot Owner');
    await addProjectMember(T.pm, T.org.id, T.project.id, helper.id);
    const rule = await request(app)
      .post(`${base()}/workflows`)
      .set(auth(T.pm))
      .send({
        name: 'Urgent triage',
        trigger: 'TASK_CREATED',
        projectId: T.project.id,
        conditions: [{ field: 'priority', operator: 'equals', value: 'URGENT' }],
        actions: [
          { type: 'ASSIGN_USER', userId: helper.id },
          { type: 'ADD_COMMENT', body: 'Auto-assigned for triage' },
          { type: 'NOTIFY_USERS', target: 'project_managers', message: 'Urgent task created' },
        ],
      });
    expect(rule.status).toBe(201);

    const urgent = await createTask(T.pm, T.org.id, T.project.id, { title: 'Prod down', priority: 'URGENT' });
    const normal = await createTask(T.pm, T.org.id, T.project.id, { title: 'Typo', priority: 'LOW' });
    const [eUrgent] = await eventsFor(urgent.id, 'task.created');
    const [eNormal] = await eventsFor(normal.id, 'task.created');
    await processDomainEvent(eUrgent!.id);
    await processDomainEvent(eUrgent!.id); // retry
    await processDomainEvent(eNormal!.id);

    const row = await prisma.task.findUniqueOrThrow({ where: { id: urgent.id } });
    expect(row.assigneeId).toBe(helper.id);
    expect(row.version).toBe(2); // changed once, not twice
    expect(await prisma.comment.count({ where: { taskId: urgent.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { entityId: urgent.id, type: 'WORKFLOW', userId: T.pm.id } })).toBe(1);

    const ex = await request(app).get(`${base()}/workflows/executions`).set(auth(T.pm));
    const statuses = ex.body.data.map((e: { status: string; taskId: string }) => `${e.taskId === urgent.id ? 'urgent' : 'normal'}:${e.status}`);
    expect(statuses.sort()).toEqual(['normal:SKIPPED', 'urgent:SUCCEEDED']);
    // The automation's own change is in history and attributed to automation.
    const hist = await prisma.activityEvent.findMany({ where: { taskId: urgent.id } });
    expect(hist.map((h) => h.type)).toEqual(expect.arrayContaining(['task.updated_by_automation', 'workflow.executed']));
  });

  it('business failures are recorded as FAILED and not retried', async () => {
    await request(app)
      .post(`${base()}/workflows`)
      .set(auth(T.owner))
      .send({ name: 'Impossible', trigger: 'TASK_CREATED', conditions: [{ field: 'title', operator: 'contains', value: 'impossible' }], actions: [{ type: 'SET_STATUS', status: 'DONE' }] });
    const t = await createTask(T.pm, T.org.id, T.project.id, { title: 'An impossible jump' });
    const [e] = await eventsFor(t.id, 'task.created');
    await expect(processDomainEvent(e!.id)).resolves.toBeTruthy();
    const ex = await prisma.workflowExecution.findFirstOrThrow({ where: { eventId: e!.id, status: 'FAILED' } });
    expect(ex.error).toMatch(/Cannot move a task from TODO to DONE/);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe('TODO');
  });

  it('condition evaluation', () => {
    const task = { status: 'BLOCKED' as const, priority: 'HIGH' as const, assigneeId: null, title: 'Fix Login bug' };
    expect(evaluateCondition({ field: 'priority', operator: 'in', value: ['HIGH', 'URGENT'] }, task, {})).toBe(true);
    expect(evaluateCondition({ field: 'assigneeId', operator: 'is_empty' }, task, {})).toBe(true);
    expect(evaluateCondition({ field: 'title', operator: 'contains', value: 'login' }, task, {})).toBe(true);
    expect(evaluateCondition({ field: 'toStatus', operator: 'equals', value: 'BLOCKED' }, task, { to: 'BLOCKED' })).toBe(true);
    expect(evaluateCondition({ field: 'fromStatus', operator: 'not_equals', value: 'TODO' }, task, { from: 'TODO' })).toBe(false);
  });
});

/**
 * Real BullMQ against Redis: retry with backoff, idempotent side effect,
 * and dead-lettering of exhausted / unrecoverable jobs.
 */
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
async function redisAvailable() {
  const r = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 0, retryStrategy: () => null });
  try {
    await r.connect();
    await r.ping();
    return true;
  } catch {
    return false;
  } finally {
    r.disconnect();
  }
}

describe('BullMQ retries and dead-letter handling (requires Redis)', async () => {
  const available = await redisAvailable();
  it.skipIf(!available)('retries a transient failure, then succeeds with a single side effect', async () => {
    const name = `test-retry-${Date.now()}`;
    const connection = { url: redisUrl, maxRetriesPerRequest: null };
    const queue = new Queue(name, { connection });
    const events = new QueueEvents(name, { connection });
    const effects = new Set<string>();
    let calls = 0;
    const worker = new Worker(
      name,
      async (job) => {
        calls++;
        if (job.attemptsMade < 2) throw new Error('transient');
        effects.add(job.data.key); // idempotent side effect keyed by job data
        return 'ok';
      },
      { connection },
    );
    await events.waitUntilReady();
    const job = await queue.add('x', { key: 'evt-1' }, { jobId: 'evt-1', attempts: 5, backoff: { type: 'fixed', delay: 50 } });
    await queue.add('x', { key: 'evt-1' }, { jobId: 'evt-1', attempts: 5 }); // duplicate enqueue ignored
    await job.waitUntilFinished(events, 10_000);
    expect(calls).toBe(3);
    expect([...effects]).toEqual(['evt-1']);
    expect(await queue.getJobCounts('completed')).toMatchObject({ completed: 1 });
    await worker.close();
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
  });

  it.skipIf(!available)('regression: readable keys containing ":" are accepted after toJobId and still dedupe', async () => {
    const name = `test-ids-${Date.now()}`;
    const queue = new Queue(name, { connection: { url: redisUrl, maxRetriesPerRequest: null } });
    await expect(queue.add('x', {}, { jobId: 'notification:abc' })).rejects.toThrow(/cannot contain :/);
    const id = toJobId('notification:abc');
    expect(id).not.toContain(':');
    await queue.add('x', {}, { jobId: id });
    await queue.add('x', {}, { jobId: id });
    expect(await queue.count()).toBe(1);
    await queue.obliterate({ force: true });
    await queue.close();
  });

  it.skipIf(!available)('stops retrying UnrecoverableError and exhausted jobs end up failed (dead-letter path)', async () => {
    const name = `test-dlq-${Date.now()}`;
    const connection = { url: redisUrl, maxRetriesPerRequest: null };
    const queue = new Queue(name, { connection });
    const events = new QueueEvents(name, { connection });
    let calls = 0;
    const deadLettered: string[] = [];
    const worker = new Worker(
      name,
      async (job) => {
        calls++;
        if (job.data.permanent) throw new UnrecoverableError('bad recipient');
        throw new Error('still down');
      },
      { connection },
    );
    worker.on('failed', (job, err) => {
      if (job && (job.attemptsMade >= (job.opts.attempts ?? 1) || err.name === 'UnrecoverableError')) deadLettered.push(job.id!);
    });
    await events.waitUntilReady();
    const a = await queue.add('x', { permanent: true }, { jobId: 'perm', attempts: 5 });
    const b = await queue.add('x', { permanent: false }, { jobId: 'transient', attempts: 3, backoff: { type: 'fixed', delay: 30 } });
    await expect(a.waitUntilFinished(events, 10_000)).rejects.toThrow('bad recipient');
    await expect(b.waitUntilFinished(events, 10_000)).rejects.toThrow('still down');
    expect(calls).toBe(1 + 3);
    // The worker's own 'failed' event can arrive just after QueueEvents reports it.
    for (let i = 0; i < 40 && deadLettered.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
    expect(deadLettered.sort()).toEqual(['perm', 'transient']);
    await worker.close();
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
  });
});
