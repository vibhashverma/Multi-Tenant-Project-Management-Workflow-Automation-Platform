/**
 * Capstone challenge / Incident 5: two users update the same task at nearly
 * the same time. Neither change may be silently lost, history must be
 * complete, and notification retries must not duplicate.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { addMember, addProjectMember, app, auth, createTask, prisma, request, resetDb, tenant } from '../helpers/factory';
import { processDomainEvent } from '../../src/jobs/handlers/events.handler';

let T: Awaited<ReturnType<typeof tenant>>;
const base = () => `/api/v1/organizations/${T.org.id}`;

beforeAll(async () => {
  await resetDb();
  T = await tenant('C');
});

describe('optimistic concurrency control', () => {
  it('User B submitting a stale version gets 409 with the current state; A’s change is preserved', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id, { title: 'Original', assigneeId: T.member.id });
    // Both users load version 1.
    const a = await request(app).get(`${base()}/tasks/${task.id}`).set(auth(T.pm));
    const b = await request(app).get(`${base()}/tasks/${task.id}`).set(auth(T.member));
    expect(a.body.data.version).toBe(1);
    expect(b.headers.etag).toBe('"1"');

    const updA = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ priority: 'URGENT', version: 1 });
    expect(updA.status).toBe(200);
    expect(updA.body.data.version).toBe(2);

    const updB = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.member)).send({ title: 'Stale overwrite', version: 1 });
    expect(updB.status).toBe(409);
    expect(updB.body.error.code).toBe('VERSION_CONFLICT');
    expect(updB.body.error.message).toMatch(/changed by someone else/);
    expect(updB.body.error.details).toMatchObject({ attemptedVersion: 1, currentVersion: 2 });
    expect(updB.body.error.details.current.priority).toBe('URGENT');

    const row = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(row).toMatchObject({ title: 'Original', priority: 'URGENT', version: 2 });

    // B re-applies on top of the latest version: succeeds.
    const retry = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.member)).send({ title: 'Merged title', version: 2 });
    expect(retry.status).toBe(200);
    expect(retry.body.data).toMatchObject({ title: 'Merged title', priority: 'URGENT', version: 3 });

    // Complete history: create, A's update, B's rejected attempt, B's retry.
    const history = await request(app).get(`${base()}/tasks/${task.id}/activity`).set(auth(T.pm));
    const types = history.body.data.map((e: { type: string }) => e.type).reverse();
    expect(types).toEqual(['task.created', 'task.updated', 'task.update_rejected', 'task.updated']);
    const rejected = history.body.data.find((e: { type: string }) => e.type === 'task.update_rejected');
    expect(rejected.payload).toMatchObject({ attemptedVersion: 1, currentVersion: 2, fields: ['title'] });
  });

  it('truly simultaneous updates: exactly one wins, the other gets 409 (repeated 10×)', async () => {
    for (let i = 0; i < 10; i++) {
      const task = await createTask(T.pm, T.org.id, T.project.id, { title: `Race ${i}`, assigneeId: T.member.id });
      const [r1, r2] = await Promise.all([
        request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ description: 'from PM', version: 1 }),
        request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.member)).send({ description: 'from member', version: 1 }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      const row = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
      expect(row.version).toBe(2);
      const winner = r1.status === 200 ? 'from PM' : 'from member';
      expect(row.description).toBe(winner);
    }
  });

  it('accepts the version via If-Match and requires a version', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id);
    const ok = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).set('If-Match', '"1"').send({ title: 'Via header' });
    expect(ok.status).toBe(200);
    expect(ok.headers.etag).toBe('"2"');
    const missing = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ title: 'No version' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details[0].path).toBe('version');
  });

  it('stale deletes are rejected too', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id);
    await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ title: 'Edited', version: 1 });
    expect((await request(app).delete(`${base()}/tasks/${task.id}`).query({ version: 1 }).set(auth(T.pm))).status).toBe(409);
    expect((await request(app).delete(`${base()}/tasks/${task.id}`).query({ version: 2 }).set(auth(T.pm))).status).toBe(204);
  });

  it('concurrent task creation never produces duplicate task numbers', async () => {
    const results = await Promise.all(Array.from({ length: 15 }, (_, i) => createTask(T.pm, T.org.id, T.project.id, { title: `Bulk ${i}` })));
    const numbers = results.map((r) => r.number);
    expect(new Set(numbers).size).toBe(15);
  });
});

describe('explicit state transitions', () => {
  it('rejects invalid transitions with 422 and leaves the row untouched', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id);
    const bad = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ status: 'DONE', version: 1 });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).version).toBe(1);
  });

  it('sets lifecycle timestamps along TODO → IN_PROGRESS → DONE → reopen', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id);
    const s1 = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ status: 'IN_PROGRESS', version: 1 });
    expect(s1.body.data.startedAt).toBeTruthy();
    const s2 = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ status: 'DONE', version: 2 });
    expect(s2.body.data.completedAt).toBeTruthy();
    const s3 = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ status: 'IN_PROGRESS', version: 3 });
    expect(s3.body.data.completedAt).toBeNull();
  });
});

describe('no duplicate notifications when background jobs retry', () => {
  it('re-processing the same assignment event (job retry / duplicate delivery) creates one notification', async () => {
    const assignee = await addMember(T.org.id, 'MEMBER');
    await addProjectMember(T.pm, T.org.id, T.project.id, assignee.id);
    const task = await createTask(T.pm, T.org.id, T.project.id, { title: 'Notify me' });
    await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ assigneeId: assignee.id, version: 1 });
    const event = await prisma.domainEvent.findFirstOrThrow({ where: { aggregateId: task.id, type: 'task.assigned' } });

    const first = await processDomainEvent(event.id);
    const retry = await processDomainEvent(event.id);
    const [third, fourth] = await Promise.all([processDomainEvent(event.id), processDomainEvent(event.id)]);
    expect(first).toMatchObject({ notificationsCreated: 1 });
    expect(retry).toMatchObject({ notificationsCreated: 0 });
    expect(third).toMatchObject({ notificationsCreated: 0 });
    expect(fourth).toMatchObject({ notificationsCreated: 0 });

    const notes = await prisma.notification.findMany({ where: { userId: assignee.id, entityId: task.id } });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.type).toBe('TASK_ASSIGNED');
    const api = await request(app).get(`${base()}/notifications`).set(auth(assignee));
    expect(api.body.data).toHaveLength(1);
    expect(api.body.meta.unread).toBe(1);
  });

  it('the conflict scenario produces exactly one notification per real change', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id, { title: 'Busy', assigneeId: T.member.id });
    await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.member)).send({ status: 'IN_PROGRESS', version: 1 });
    await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.pm)).send({ status: 'BLOCKED', version: 1 }); // stale → 409, no event
    const events = await prisma.domainEvent.findMany({ where: { aggregateId: task.id, type: 'task.status_changed' } });
    expect(events).toHaveLength(1);
    for (const e of events) {
      await processDomainEvent(e.id);
      await processDomainEvent(e.id);
    }
    // Reporter (PM) is told about the member's change exactly once.
    expect(await prisma.notification.count({ where: { userId: T.pm.id, entityId: task.id, type: 'TASK_UPDATED' } })).toBe(1);
  });
});
