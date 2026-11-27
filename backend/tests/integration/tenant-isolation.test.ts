/**
 * Incident 6 / Gate 3: a user of tenant A must never read or modify tenant B
 * data by manipulating ids in URLs, query strings or bodies.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { app, auth, createTask, prisma, request, resetDb, tenant } from '../helpers/factory';

let A: Awaited<ReturnType<typeof tenant>>;
let B: Awaited<ReturnType<typeof tenant>>;
let taskB: { id: string; version: number };
let taskA: { id: string; version: number };

beforeAll(async () => {
  await resetDb();
  A = await tenant('A');
  B = await tenant('B');
  taskA = await createTask(A.pm, A.org.id, A.project.id, { title: 'Alpha secret' });
  taskB = await createTask(B.pm, B.org.id, B.project.id, { title: 'Beta secret', assigneeId: B.member.id });
});

const orgA = () => `/api/v1/organizations/${A.org.id}`;
const orgB = () => `/api/v1/organizations/${B.org.id}`;

describe('URL manipulation: foreign organization id', () => {
  it.each(['', '/members', '/projects', '/tasks', '/teams', '/activity', '/audit-logs', '/notifications', '/workflows', '/invitations'])(
    'GET %s of another organization → 404 for every role',
    async (suffix) => {
      for (const u of [A.owner, A.pm, A.member, A.auditor]) {
        const res = await request(app).get(`${orgB()}${suffix}`).set(auth(u));
        expect(res.status).toBe(404);
        expect(JSON.stringify(res.body)).not.toContain('Beta');
      }
    },
  );

  it('cannot write into another organization', async () => {
    expect((await request(app).post(`${orgB()}/projects`).set(auth(A.owner)).send({ key: 'HACK', name: 'Hack' })).status).toBe(404);
    expect((await request(app).post(`${orgB()}/invitations`).set(auth(A.owner)).send({ email: 'x@example.test', role: 'OWNER' })).status).toBe(404);
    expect((await request(app).patch(orgB()).set(auth(A.owner)).send({ name: 'Pwned' })).status).toBe(404);
  });
});

describe('ID manipulation inside own tenant URL', () => {
  it('a foreign task id is not found through my organization', async () => {
    for (const path of ['', '/comments', '/subtasks', '/attachments', '/activity']) {
      const res = await request(app).get(`${orgA()}/tasks/${taskB.id}${path}`).set(auth(A.owner));
      expect(res.status).toBe(404);
    }
    const patch = await request(app).patch(`${orgA()}/tasks/${taskB.id}`).set(auth(A.owner)).send({ title: 'Pwned', version: taskB.version });
    expect(patch.status).toBe(404);
    expect((await request(app).delete(`${orgA()}/tasks/${taskB.id}`).set(auth(A.owner))).status).toBe(404);
    expect((await request(app).post(`${orgA()}/tasks/${taskB.id}/comments`).set(auth(A.owner)).send({ body: 'hi' })).status).toBe(404);
  });

  it('a foreign project id is not found and cannot receive tasks', async () => {
    expect((await request(app).get(`${orgA()}/projects/${B.project.id}`).set(auth(A.owner))).status).toBe(404);
    expect((await request(app).post(`${orgA()}/projects/${B.project.id}/tasks`).set(auth(A.owner)).send({ title: 'Probe task' })).status).toBe(404);
  });
});

describe('payload manipulation: foreign ids in request bodies', () => {
  it('cannot assign a task to a user of another organization', async () => {
    const res = await request(app).post(`${orgA()}/projects/${A.project.id}/tasks`).set(auth(A.pm)).send({ title: 'Probe task', assigneeId: B.member.id });
    expect(res.status).toBe(422);
    const upd = await request(app).patch(`${orgA()}/tasks/${taskA.id}`).set(auth(A.pm)).send({ assigneeId: B.member.id, version: taskA.version });
    expect(upd.status).toBe(422);
  });

  it('cannot add foreign users to teams or projects, or link a foreign team', async () => {
    const team = await request(app).post(`${orgA()}/teams`).set(auth(A.owner)).send({ name: 'Core' });
    expect((await request(app).post(`${orgA()}/teams/${team.body.data.id}/members`).set(auth(A.owner)).send({ userId: B.member.id })).status).toBe(422);
    expect((await request(app).post(`${orgA()}/projects/${A.project.id}/members`).set(auth(A.pm)).send({ userId: B.member.id })).status).toBe(422);
    const teamB = await prisma.team.create({ data: { organizationId: B.org.id, name: 'B team' } });
    expect((await request(app).patch(`${orgA()}/projects/${A.project.id}`).set(auth(A.pm)).send({ teamId: teamB.id })).status).toBe(422);
  });

  it('cannot reference a foreign milestone or project in workflow rules', async () => {
    const msB = await prisma.milestone.create({ data: { organizationId: B.org.id, projectId: B.project.id, name: 'B milestone' } });
    expect((await request(app).patch(`${orgA()}/tasks/${taskA.id}`).set(auth(A.pm)).send({ milestoneId: msB.id, version: taskA.version })).status).toBe(422);
    const rule = await request(app)
      .post(`${orgA()}/workflows`)
      .set(auth(A.owner))
      .send({ name: 'Probe rule', trigger: 'TASK_CREATED', projectId: B.project.id, actions: [{ type: 'ASSIGN_USER', userId: B.member.id }] });
    expect(rule.status).toBe(422);
  });
});

describe('list endpoints never leak foreign rows', () => {
  it('search across tasks, activity and audit only returns own-tenant data', async () => {
    const tasks = await request(app).get(`${orgA()}/tasks`).set(auth(A.owner)).query({ search: 'secret', pageSize: 100 });
    expect(tasks.body.data.map((t: { title: string }) => t.title)).toEqual(['Alpha secret']);
    const activity = await request(app).get(`${orgA()}/activity`).set(auth(A.owner)).query({ pageSize: 100 });
    expect(JSON.stringify(activity.body)).not.toContain(B.project.id);
    const audit = await request(app).get(`${orgA()}/audit-logs`).set(auth(A.auditor)).query({ pageSize: 100 });
    expect(audit.body.data.every((e: { organizationId: string }) => e.organizationId === A.org.id)).toBe(true);
  });
});

describe('database-level guarantees (defence in depth)', () => {
  it('composite foreign keys reject a task whose project belongs to another tenant', async () => {
    await expect(
      prisma.task.create({
        data: { organizationId: A.org.id, projectId: B.project.id, number: 999, title: 'Cross-tenant', reporterId: A.owner.id },
      }),
    ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });

  it('composite foreign keys reject an assignee who is not a member of the tenant', async () => {
    await expect(prisma.task.update({ where: { id: taskA.id }, data: { assigneeId: B.member.id } })).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });

  it('comments cannot point at a task of another tenant', async () => {
    await expect(prisma.comment.create({ data: { organizationId: A.org.id, taskId: taskB.id, authorId: A.owner.id, body: 'x' } })).rejects.toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );
  });

  it('no data was modified by any of the attempts above', async () => {
    const b = await prisma.task.findUniqueOrThrow({ where: { id: taskB.id } });
    expect(b.title).toBe('Beta secret');
    expect(b.version).toBe(1);
    expect(await prisma.comment.count({ where: { taskId: taskB.id } })).toBe(0);
  });
});
