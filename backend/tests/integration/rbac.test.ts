import { beforeAll, describe, expect, it } from 'vitest';
import { addMember, app, auth, createTask, createUser, prisma, request, resetDb, tenant } from '../helpers/factory';

let T: Awaited<ReturnType<typeof tenant>>;
let task: { id: string; version: number };
const base = () => `/api/v1/organizations/${T.org.id}`;

beforeAll(async () => {
  await resetDb();
  T = await tenant('R');
  task = await createTask(T.pm, T.org.id, T.project.id, { title: 'Role test', assigneeId: T.member.id });
});

describe('organization roles', () => {
  it('only owners manage members, invitations and settings', async () => {
    for (const u of [T.pm, T.member, T.auditor]) {
      expect((await request(app).patch(base()).set(auth(u)).send({ name: 'X' })).status).toBe(403);
      expect((await request(app).post(`${base()}/invitations`).set(auth(u)).send({ email: 'a@example.test', role: 'MEMBER' })).status).toBe(403);
      expect((await request(app).get(`${base()}/invitations`).set(auth(u))).status).toBe(403);
    }
    expect((await request(app).patch(base()).set(auth(T.owner)).send({ settings: { timezone: 'Asia/Kolkata' } })).status).toBe(200);
  });

  it('members and auditors cannot create projects; project managers can', async () => {
    expect((await request(app).post(`${base()}/projects`).set(auth(T.member)).send({ key: 'MEM', name: 'Nope' })).status).toBe(403);
    expect((await request(app).post(`${base()}/projects`).set(auth(T.auditor)).send({ key: 'AUD', name: 'Nope' })).status).toBe(403);
    expect((await request(app).post(`${base()}/projects`).set(auth(T.pm)).send({ key: 'PMX', name: 'Yes' })).status).toBe(201);
  });

  it('auditors read everything but cannot modify business records', async () => {
    expect((await request(app).get(`${base()}/projects/${T.project.id}`).set(auth(T.auditor))).status).toBe(200);
    expect((await request(app).get(`${base()}/tasks/${task.id}`).set(auth(T.auditor))).status).toBe(200);
    expect((await request(app).get(`${base()}/audit-logs`).set(auth(T.auditor))).status).toBe(200);
    expect((await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.auditor)).send({ title: 'Probe task', version: 1 })).status).toBe(403);
    expect((await request(app).post(`${base()}/tasks/${task.id}/comments`).set(auth(T.auditor)).send({ body: 'x' })).status).toBe(403);
    expect((await request(app).post(`${base()}/projects/${T.project.id}/tasks`).set(auth(T.auditor)).send({ title: 'Probe task' })).status).toBe(403);
    expect((await request(app).post(`${base()}/workflows`).set(auth(T.auditor)).send({})).status).toBe(403);
  });

  it('only owners and auditors read the audit log', async () => {
    expect((await request(app).get(`${base()}/audit-logs`).set(auth(T.member))).status).toBe(403);
    expect((await request(app).get(`${base()}/audit-logs`).set(auth(T.pm))).status).toBe(403);
    expect((await request(app).get(`${base()}/audit-logs`).set(auth(T.owner))).status).toBe(200);
  });
});

describe('privilege escalation is prevented', () => {
  it('nobody can change their own role, and non-owners cannot grant roles', async () => {
    const members = (await request(app).get(`${base()}/members`).set(auth(T.owner)).query({ pageSize: 100 })).body.data;
    const ownerM = members.find((m: { user: { id: string } }) => m.user.id === T.owner.id);
    const memberM = members.find((m: { user: { id: string } }) => m.user.id === T.member.id);
    expect((await request(app).patch(`${base()}/members/${ownerM.id}`).set(auth(T.owner)).send({ role: 'MEMBER' })).status).toBe(403);
    expect((await request(app).patch(`${base()}/members/${memberM.id}`).set(auth(T.pm)).send({ role: 'OWNER' })).status).toBe(403);
    expect((await request(app).patch(`${base()}/members/${memberM.id}`).set(auth(T.member)).send({ role: 'OWNER' })).status).toBe(403);
  });

  it('the last owner cannot be removed or demoted', async () => {
    const co = await addMember(T.org.id, 'OWNER');
    const members = (await request(app).get(`${base()}/members`).set(auth(T.owner)).query({ role: 'OWNER' })).body.data;
    const coM = members.find((m: { user: { id: string } }) => m.user.id === co.id);
    expect((await request(app).patch(`${base()}/members/${coM.id}`).set(auth(T.owner)).send({ role: 'MEMBER' })).status).toBe(200);
    // Now T.owner is the last owner: leaving is refused.
    expect((await request(app).delete(`${base()}/members/me`).set(auth(T.owner))).status).toBe(422);
  });

  it('normal users cannot reach platform administration', async () => {
    for (const path of ['/overview', '/organizations', '/users', '/audit-logs', '/settings', '/jobs']) {
      expect((await request(app).get(`/api/v1/admin${path}`).set(auth(T.owner))).status).toBe(403);
    }
    const admin = await createUser({ platformRole: 'PLATFORM_ADMIN' });
    expect((await request(app).get('/api/v1/admin/overview').set(auth(admin))).status).toBe(200);
    // Platform admins are not implicitly members of tenants.
    expect((await request(app).get(base()).set(auth(admin))).status).toBe(404);
  });
});

describe('project-level (resource) authorization', () => {
  it('members cannot see projects they do not belong to', async () => {
    const other = await request(app).post(`${base()}/projects`).set(auth(T.owner)).send({ key: 'SECR', name: 'Secret' });
    expect((await request(app).get(`${base()}/projects/${other.body.data.id}`).set(auth(T.member))).status).toBe(404);
    const list = await request(app).get(`${base()}/projects`).set(auth(T.member));
    expect(list.body.data.map((p: { key: string }) => p.key)).not.toContain('SECR');
  });

  it('members update tasks assigned to them but cannot reassign', async () => {
    const ok = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.member)).send({ status: 'IN_PROGRESS', version: 1 });
    expect(ok.status).toBe(200);
    const reassign = await request(app).patch(`${base()}/tasks/${task.id}`).set(auth(T.member)).send({ assigneeId: T.pm.id, version: 2 });
    expect(reassign.status).toBe(403);
    const someoneElses = await createTask(T.pm, T.org.id, T.project.id, { title: 'PM task', assigneeId: T.pm.id });
    expect((await request(app).patch(`${base()}/tasks/${someoneElses.id}`).set(auth(T.member)).send({ title: 'mine now', version: 1 })).status).toBe(403);
  });

  it('project viewers have read-only access', async () => {
    const viewer = await addMember(T.org.id, 'MEMBER');
    await request(app).post(`${base()}/projects/${T.project.id}/members`).set(auth(T.pm)).send({ userId: viewer.id, role: 'VIEWER' });
    expect((await request(app).get(`${base()}/projects/${T.project.id}`).set(auth(viewer))).status).toBe(200);
    expect((await request(app).post(`${base()}/projects/${T.project.id}/tasks`).set(auth(viewer)).send({ title: 'Probe task' })).status).toBe(403);
  });

  it('removed members immediately lose access and their open tasks are released', async () => {
    const temp = await addMember(T.org.id, 'MEMBER');
    await request(app).post(`${base()}/projects/${T.project.id}/members`).set(auth(T.pm)).send({ userId: temp.id });
    const t = await createTask(T.pm, T.org.id, T.project.id, { title: 'Temp work', assigneeId: temp.id });
    const m = await prisma.organizationMembership.findFirstOrThrow({ where: { organizationId: T.org.id, userId: temp.id } });
    expect((await request(app).delete(`${base()}/members/${m.id}`).set(auth(T.owner))).status).toBe(204);
    expect((await request(app).get(base()).set(auth(temp))).status).toBe(404);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).assigneeId).toBeNull();
    expect(await prisma.auditLog.count({ where: { organizationId: T.org.id, action: 'member.removed' } })).toBeGreaterThan(0);
  });
});
