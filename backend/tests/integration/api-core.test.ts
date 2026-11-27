import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { app, auth, createTask, createUser, PASSWORD, prisma, request, resetDb, tenant } from '../helpers/factory';

let T: Awaited<ReturnType<typeof tenant>>;
const base = () => `/api/v1/organizations/${T.org.id}`;

beforeAll(async () => {
  await resetDb();
  T = await tenant('API');
});

describe('cross-cutting API behaviour', () => {
  it('echoes or generates X-Request-Id and uses the error envelope for unknown routes', async () => {
    const r = await request(app).get('/api/v1/nope').set(auth(T.owner)).set('X-Request-Id', 'trace-123456');
    expect(r.status).toBe(404);
    expect(r.headers['x-request-id']).toBe('trace-123456');
    expect(r.body.error).toMatchObject({ code: 'NOT_FOUND', requestId: 'trace-123456' });
    const g = await request(app).get('/health');
    expect(g.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects malformed JSON safely', async () => {
    const r = await request(app).post(`${base()}/teams`).set(auth(T.owner)).set('content-type', 'application/json').send('{"name": ');
    expect(r.status).toBe(400);
    expect(r.body.error.message).toBe('Malformed JSON body');
  });

  it('never exposes stack traces on validation errors', async () => {
    const r = await request(app).get(`${base()}/tasks`).set(auth(T.owner)).query({ pageSize: 1000, sort: 'passwordHash' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts:\d+/);
  });

  it('serves health, readiness and the OpenAPI document', async () => {
    expect((await request(app).get('/health')).body.status).toBe('ok');
    const ready = await request(app).get('/ready');
    expect(ready.body.checks.database.ok).toBe(true);
    const spec = await request(app).get('/api/v1/openapi.json');
    expect(spec.body.openapi).toBe('3.1.0');
    expect(Object.keys(spec.body.paths).length).toBeGreaterThan(60);
  });
});

describe('organizations', () => {
  it('creates, reads with stats and updates settings', async () => {
    const u = await createUser();
    const c = await request(app).post('/api/v1/organizations').set(auth(u)).send({ name: 'Globex Inc' });
    expect(c.status).toBe(201);
    expect(c.body.data.slug).toMatch(/^globex-inc/);
    const g = await request(app).get(`/api/v1/organizations/${c.body.data.id}`).set(auth(u));
    expect(g.body.data).toMatchObject({ role: 'OWNER', stats: { members: 1, projects: 0 } });
    const upd = await request(app).patch(`/api/v1/organizations/${c.body.data.id}`).set(auth(u)).send({ settings: { defaultTaskPriority: 'HIGH' } });
    expect(upd.body.data.settings.defaultTaskPriority).toBe('HIGH');
    expect((await request(app).patch(`/api/v1/organizations/${c.body.data.id}`).set(auth(u)).send({ settings: { bogus: 1 } })).status).toBe(400);
    const mine = await request(app).get('/api/v1/organizations').set(auth(u));
    expect(mine.body.data).toHaveLength(1);
  });

  it('lists members with search, role filter and pagination', async () => {
    const r = await request(app).get(`${base()}/members`).set(auth(T.member)).query({ pageSize: 2, page: 1, sort: 'name' });
    expect(r.body.meta).toMatchObject({ page: 1, pageSize: 2, total: 4, totalPages: 2 });
    const pms = await request(app).get(`${base()}/members`).set(auth(T.member)).query({ role: 'PROJECT_MANAGER' });
    expect(pms.body.data).toHaveLength(1);
    const s = await request(app).get(`${base()}/members`).set(auth(T.member)).query({ search: 'auditor' });
    expect(s.body.data[0].role).toBe('AUDITOR');
  });
});

describe('invitations', () => {
  it('invites by e-mail, sends the e-mail through the queue, and a new user accepts', async () => {
    const inv = await request(app).post(`${base()}/invitations`).set(auth(T.owner)).send({ email: 'New.Hire@Example.test', role: 'MEMBER' });
    expect(inv.status).toBe(201);
    expect(inv.body.data.email).toBe('new.hire@example.test');
    // Duplicate pending invitation → 409 (partial unique index).
    expect((await request(app).post(`${base()}/invitations`).set(auth(T.owner)).send({ email: 'new.hire@example.test', role: 'MEMBER' })).status).toBe(409);
    // Inviting an existing member → 409.
    expect((await request(app).post(`${base()}/invitations`).set(auth(T.owner)).send({ email: T.member.email, role: 'MEMBER' })).status).toBe(409);

    // Queues are disabled in tests, so process the e-mail the way the worker would.
    const { invitationEmail } = await import('../../src/integrations/email/templates');
    const { randomToken, sha256 } = await import('../../src/lib/crypto');
    const token = randomToken();
    await prisma.invitation.update({ where: { id: inv.body.data.id }, data: { tokenHash: sha256(token) } });
    expect(invitationEmail({ organizationName: 'X', inviterName: 'Y', role: 'MEMBER', token }).text).toContain(`/invitations/${token}`);

    const preview = await request(app).get(`/api/v1/invitations/${token}`);
    expect(preview.body.data).toMatchObject({ email: 'new.hire@example.test', role: 'MEMBER', accountExists: false, status: 'PENDING' });

    const weak = await request(app).post(`/api/v1/invitations/${token}/accept`).send({ name: 'New Hire', password: 'short' });
    expect(weak.status).toBe(400);
    const accept = await request(app).post(`/api/v1/invitations/${token}/accept`).send({ name: 'New Hire', password: PASSWORD });
    expect(accept.status).toBe(201);
    expect(accept.body.data).toMatchObject({ createdUser: true, role: 'MEMBER' });
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${accept.body.data.accessToken}`);
    expect(me.body.data.memberships[0].organization.id).toBe(T.org.id);
    // Single use.
    expect((await request(app).post(`/api/v1/invitations/${token}/accept`).send({ name: 'Again', password: PASSWORD })).status).toBe(410);
  });

  it('an existing account must sign in with the invited e-mail', async () => {
    const existing = await createUser();
    const other = await createUser();
    await request(app).post(`${base()}/invitations`).set(auth(T.owner)).send({ email: existing.email, role: 'AUDITOR' });
    const { randomToken, sha256 } = await import('../../src/lib/crypto');
    const token = randomToken();
    await prisma.invitation.updateMany({ where: { email: existing.email }, data: { tokenHash: sha256(token) } });
    expect((await request(app).post(`/api/v1/invitations/${token}/accept`).send({})).status).toBe(401);
    expect((await request(app).post(`/api/v1/invitations/${token}/accept`).set(auth(other)).send({})).status).toBe(403);
    const ok = await request(app).post(`/api/v1/invitations/${token}/accept`).set(auth(existing)).send({});
    expect(ok.status).toBe(200);
    expect(ok.body.data.role).toBe('AUDITOR');
  });

  it('revokes and expires invitations', async () => {
    const inv = await request(app).post(`${base()}/invitations`).set(auth(T.owner)).send({ email: 'revoke.me@example.test', role: 'MEMBER' });
    expect((await request(app).delete(`${base()}/invitations/${inv.body.data.id}`).set(auth(T.owner))).status).toBe(204);
    expect((await request(app).delete(`${base()}/invitations/${inv.body.data.id}`).set(auth(T.owner))).status).toBe(404);
    const inv2 = await request(app).post(`${base()}/invitations`).set(auth(T.owner)).send({ email: 'late@example.test', role: 'MEMBER' });
    await prisma.invitation.update({ where: { id: inv2.body.data.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const list = await request(app).get(`${base()}/invitations`).set(auth(T.owner)).query({ status: 'EXPIRED' });
    expect(list.body.data.map((i: { email: string }) => i.email)).toContain('late@example.test');
  });
});

describe('teams', () => {
  it('CRUD with unique names and membership', async () => {
    const t = await request(app).post(`${base()}/teams`).set(auth(T.owner)).send({ name: 'Platform', description: 'Infra' });
    expect(t.status).toBe(201);
    expect((await request(app).post(`${base()}/teams`).set(auth(T.owner)).send({ name: 'Platform' })).status).toBe(409);
    expect((await request(app).post(`${base()}/teams/${t.body.data.id}/members`).set(auth(T.owner)).send({ userId: T.member.id })).status).toBe(201);
    expect((await request(app).post(`${base()}/teams/${t.body.data.id}/members`).set(auth(T.owner)).send({ userId: T.member.id })).status).toBe(409);
    const g = await request(app).get(`${base()}/teams/${t.body.data.id}`).set(auth(T.member));
    expect(g.body.data.members).toHaveLength(1);
    expect((await request(app).patch(`${base()}/teams/${t.body.data.id}`).set(auth(T.owner)).send({ name: 'Platform Eng' })).body.data.name).toBe('Platform Eng');
    expect((await request(app).post(`${base()}/teams`).set(auth(T.member)).send({ name: 'Rogue' })).status).toBe(403);
    expect((await request(app).delete(`${base()}/teams/${t.body.data.id}/members/${T.member.id}`).set(auth(T.owner))).status).toBe(204);
    expect((await request(app).delete(`${base()}/teams/${t.body.data.id}`).set(auth(T.owner))).status).toBe(204);
  });
});

describe('projects and milestones', () => {
  it('validates project keys and dates, rejects duplicate keys per org', async () => {
    expect((await request(app).post(`${base()}/projects`).set(auth(T.pm)).send({ key: '1BAD', name: 'Bad' })).status).toBe(400);
    expect((await request(app).post(`${base()}/projects`).set(auth(T.pm)).send({ key: 'DATE', name: 'Dates', startDate: '2026-12-10', dueDate: '2026-12-01' })).status).toBe(400);
    expect((await request(app).post(`${base()}/projects`).set(auth(T.pm)).send({ key: T.project.key, name: 'Dup' })).status).toBe(409);
  });

  it('lists with filters, search, sorting and progress computed without N+1', async () => {
    await request(app).post(`${base()}/projects`).set(auth(T.pm)).send({ key: 'ZETA', name: 'Zeta launch', status: 'ACTIVE', dueDate: '2027-01-15' });
    await createTask(T.pm, T.org.id, T.project.id, { title: 'Counted' });
    const all = await request(app).get(`${base()}/projects`).set(auth(T.pm)).query({ sort: 'name' });
    expect(all.body.data.length).toBeGreaterThanOrEqual(2);
    expect(all.body.data[0].progress).toHaveProperty('percent');
    const active = await request(app).get(`${base()}/projects`).set(auth(T.pm)).query({ status: 'ACTIVE' });
    expect(active.body.data.every((p: { status: string }) => p.status === 'ACTIVE')).toBe(true);
    const search = await request(app).get(`${base()}/projects`).set(auth(T.pm)).query({ search: 'zeta' });
    expect(search.body.data).toHaveLength(1);
    expect((await request(app).get(`${base()}/projects`).set(auth(T.pm)).query({ sort: '-dueDate' })).status).toBe(200);
  });

  it('project overview, updates, members and archive', async () => {
    const d = await request(app).get(`${base()}/projects/${T.project.id}`).set(auth(T.pm));
    expect(d.body.data.viewer).toMatchObject({ projectRole: 'MANAGER', canManage: true });
    expect(d.body.data.members.length).toBe(2);
    const u = await request(app).patch(`${base()}/projects/${T.project.id}`).set(auth(T.pm)).send({ status: 'ACTIVE', description: 'Now active' });
    expect(u.body.data.status).toBe('ACTIVE');
    expect((await request(app).patch(`${base()}/projects/${T.project.id}`).set(auth(T.member)).send({ name: 'Nope' })).status).toBe(403);
  });

  it('milestones track progress and deleting one detaches its tasks', async () => {
    const m = await request(app).post(`${base()}/projects/${T.project.id}/milestones`).set(auth(T.pm)).send({ name: 'Beta', dueDate: '2026-12-31' });
    expect(m.status).toBe(201);
    const t = await createTask(T.pm, T.org.id, T.project.id, { title: 'In beta', milestoneId: m.body.data.id });
    const list = await request(app).get(`${base()}/projects/${T.project.id}/milestones`).set(auth(T.member));
    expect(list.body.data.find((x: { id: string }) => x.id === m.body.data.id).progress.total).toBe(1);
    const done = await request(app).patch(`${base()}/projects/${T.project.id}/milestones/${m.body.data.id}`).set(auth(T.pm)).send({ status: 'COMPLETED' });
    expect(done.body.data.completedAt).toBeTruthy();
    expect((await request(app).delete(`${base()}/projects/${T.project.id}/milestones/${m.body.data.id}`).set(auth(T.pm))).status).toBe(204);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).milestoneId).toBeNull();
  });
});

describe('tasks, subtasks, comments and activity', () => {
  it('creates tasks with defaults from org settings and filters them', async () => {
    const t = await createTask(T.pm, T.org.id, T.project.id, { title: 'Ship docs', priority: 'URGENT', dueDate: '2026-01-01T00:00:00Z', assigneeId: T.member.id });
    expect(t.key).toBe(`${T.project.key}-${t.number}`);
    const mine = await request(app).get(`${base()}/tasks`).set(auth(T.member)).query({ assigneeId: 'me' });
    expect(mine.body.data.map((x: { id: string }) => x.id)).toContain(t.id);
    const overdue = await request(app).get(`${base()}/projects/${T.project.id}/tasks`).set(auth(T.pm)).query({ overdue: 'true' });
    expect(overdue.body.data.every((x: { isOverdue: boolean }) => x.isOverdue)).toBe(true);
    const byKey = await request(app).get(`${base()}/tasks`).set(auth(T.pm)).query({ search: t.key });
    expect(byKey.body.data).toHaveLength(1);
    const prio = await request(app).get(`${base()}/projects/${T.project.id}/tasks`).set(auth(T.pm)).query({ priority: 'URGENT,HIGH', sort: '-priority' });
    expect(prio.body.data[0].priority).toBe('URGENT');
    expect((await request(app).get(`${base()}/tasks`).set(auth(T.pm)).query({ status: 'NOPE' })).status).toBe(400);
  });

  it('members can only assign new tasks to themselves', async () => {
    const res = await request(app).post(`${base()}/projects/${T.project.id}/tasks`).set(auth(T.member)).send({ title: 'For PM', assigneeId: T.pm.id });
    expect(res.status).toBe(403);
    expect((await request(app).post(`${base()}/projects/${T.project.id}/tasks`).set(auth(T.member)).send({ title: 'For me', assigneeId: T.member.id })).status).toBe(201);
  });

  it('subtasks and comments are recorded in the activity timeline', async () => {
    const t = await createTask(T.pm, T.org.id, T.project.id, { title: 'With children', assigneeId: T.member.id });
    const st = await request(app).post(`${base()}/tasks/${t.id}/subtasks`).set(auth(T.member)).send({ title: 'Step 1' });
    expect(st.status).toBe(201);
    expect((await request(app).patch(`${base()}/tasks/${t.id}/subtasks/${st.body.data.id}`).set(auth(T.member)).send({ isCompleted: true })).body.data.completedAt).toBeTruthy();
    const c = await request(app).post(`${base()}/tasks/${t.id}/comments`).set(auth(T.member)).send({ body: 'Working on it' });
    expect(c.status).toBe(201);
    expect((await request(app).post(`${base()}/tasks/${t.id}/comments`).set(auth(T.member)).send({ body: '   ' })).status).toBe(400);
    expect((await request(app).patch(`${base()}/tasks/${t.id}/comments/${c.body.data.id}`).set(auth(T.pm)).send({ body: 'hijack' })).status).toBe(403);
    expect((await request(app).patch(`${base()}/tasks/${t.id}/comments/${c.body.data.id}`).set(auth(T.member)).send({ body: 'Edited' })).body.data.editedAt).toBeTruthy();
    const list = await request(app).get(`${base()}/tasks/${t.id}/comments`).set(auth(T.auditor));
    expect(list.body.data).toHaveLength(1);
    const history = await request(app).get(`${base()}/tasks/${t.id}/activity`).set(auth(T.pm));
    expect(history.body.data.map((e: { type: string }) => e.type)).toEqual(expect.arrayContaining(['task.created', 'subtask.created', 'subtask.completed', 'comment.created']));
    expect((await request(app).delete(`${base()}/tasks/${t.id}/comments/${c.body.data.id}`).set(auth(T.pm))).status).toBe(204);
    const feed = await request(app).get(`${base()}/activity`).set(auth(T.member)).query({ taskId: t.id, type: 'comment' });
    expect(feed.body.data.length).toBe(2);
  });

  it('a task in an archived project cannot receive new tasks', async () => {
    const p = await request(app).post(`${base()}/projects`).set(auth(T.pm)).send({ key: 'OLD', name: 'Old' });
    await request(app).post(`${base()}/projects/${p.body.data.id}/archive`).set(auth(T.pm));
    expect((await request(app).post(`${base()}/projects/${p.body.data.id}/tasks`).set(auth(T.pm)).send({ title: 'Late' })).status).toBe(422);
  });
});

describe('notifications API and preferences', () => {
  it('reads, marks read and updates preferences for the current user only', async () => {
    const n = await prisma.notification.create({
      data: { organizationId: T.org.id, userId: T.member.id, type: 'TASK_UPDATED', title: 'Hello', dedupeKey: `manual:${Date.now()}` },
    });
    expect((await request(app).get(`${base()}/notifications/unread-count`).set(auth(T.member))).body.data.unread).toBeGreaterThan(0);
    expect((await request(app).post(`${base()}/notifications/${n.id}/read`).set(auth(T.pm))).status).toBe(404); // someone else's
    expect((await request(app).post(`${base()}/notifications/${n.id}/read`).set(auth(T.member))).status).toBe(204);
    const prefs = await request(app).put(`${base()}/notification-preferences`).set(auth(T.member)).send({ preferences: [{ type: 'TASK_COMMENTED', inApp: false, email: false }] });
    expect(prefs.body.data.find((p: { type: string }) => p.type === 'TASK_COMMENTED')).toMatchObject({ inApp: false });
    expect((await request(app).post(`${base()}/notifications/read-all`).set(auth(T.member))).status).toBe(200);
  });
});

describe('e-mail development adapter', () => {
  it('writes one idempotent file per logical e-mail', async () => {
    const { FileEmailProvider } = await import('../../src/integrations/email');
    const dir = path.resolve(__dirname, '../../var/test-mail-adapter');
    fs.rmSync(dir, { recursive: true, force: true });
    const p = new FileEmailProvider(dir);
    const msg = { to: 'a@example.test', subject: 'Hi', text: 't', html: '<p>t</p>', idempotencyKey: 'notification:abc' };
    await p.send(msg);
    await p.send(msg);
    expect(fs.readdirSync(dir)).toEqual(['notification_abc.json']);
  });
});
