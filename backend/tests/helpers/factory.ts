import request from 'supertest';
import type { OrgRole, ProjectRole } from '@prisma/client';
import { createApp } from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { hashPassword } from '../../src/modules/auth/password';

export const app = createApp();
export const PASSWORD = 'CorrectHorse42!';

let seq = 0;
const unique = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Remove every row between test files (TRUNCATE bypasses the append-only row triggers). */
export async function resetDb() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export interface TestUser {
  id: string;
  email: string;
  name: string;
  token: string;
  refreshToken: string;
}

let cachedHash: Promise<string> | undefined;
const passwordHash = () => (cachedHash ??= hashPassword(PASSWORD));

export async function login(email: string, password = PASSWORD) {
  const res = await request(app).post('/api/v1/auth/login').set('X-Token-Transport', 'body').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.data.accessToken as string, refreshToken: res.body.data.refreshToken as string, res };
}

/** Create a user directly (fast) and log in through the real API. */
export async function createUser(opts: { name?: string; platformRole?: 'USER' | 'PLATFORM_ADMIN' } = {}): Promise<TestUser> {
  const id = unique();
  const email = `user-${id}@example.test`;
  const user = await prisma.user.create({
    data: { email, name: opts.name ?? `User ${id}`, passwordHash: await passwordHash(), platformRole: opts.platformRole ?? 'USER' },
  });
  const { token, refreshToken } = await login(email);
  return { id: user.id, email, name: user.name, token, refreshToken };
}

export async function createOrg(owner: TestUser, name = `Org ${unique()}`) {
  const res = await request(app).post('/api/v1/organizations').set(auth(owner)).send({ name });
  if (res.status !== 201) throw new Error(`create org failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; name: string; slug: string };
}

export async function addMember(orgId: string, role: OrgRole, name?: string) {
  const user = await createUser({ name });
  await prisma.organizationMembership.create({ data: { organizationId: orgId, userId: user.id, role } });
  return user;
}

export async function createProject(user: TestUser, orgId: string, key = `P${Math.floor(Math.random() * 1e6)}`.slice(0, 8)) {
  const res = await request(app).post(`/api/v1/organizations/${orgId}/projects`).set(auth(user)).send({ key, name: `Project ${key}` });
  if (res.status !== 201) throw new Error(`create project failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; key: string };
}

export async function addProjectMember(manager: TestUser, orgId: string, projectId: string, userId: string, role: ProjectRole = 'CONTRIBUTOR') {
  const res = await request(app).post(`/api/v1/organizations/${orgId}/projects/${projectId}/members`).set(auth(manager)).send({ userId, role });
  if (res.status !== 201) throw new Error(`add project member failed: ${res.status} ${JSON.stringify(res.body)}`);
}

export async function createTask(user: TestUser, orgId: string, projectId: string, body: Record<string, unknown> = {}) {
  const res = await request(app)
    .post(`/api/v1/organizations/${orgId}/projects/${projectId}/tasks`)
    .set(auth(user))
    .send({ title: 'A task', ...body });
  if (res.status !== 201) throw new Error(`create task failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; version: number; key: string; number: number };
}

export const auth = (u: { token: string }) => ({ Authorization: `Bearer ${u.token}` });

/**
 * A complete tenant: owner, project manager, member and auditor, with a
 * project managed by the PM in which the member is a contributor.
 */
export async function tenant(label = 'A') {
  const owner = await createUser({ name: `Owner ${label}` });
  const org = await createOrg(owner, `Tenant ${label} ${unique()}`);
  const pm = await addMember(org.id, 'PROJECT_MANAGER', `PM ${label}`);
  const member = await addMember(org.id, 'MEMBER', `Member ${label}`);
  const auditor = await addMember(org.id, 'AUDITOR', `Auditor ${label}`);
  const project = await createProject(pm, org.id, `K${label}${Math.floor(Math.random() * 1000)}`.toUpperCase().slice(0, 8));
  await addProjectMember(pm, org.id, project.id, member.id, 'CONTRIBUTOR');
  return { owner, org, pm, member, auditor, project };
}

export { request, prisma };
