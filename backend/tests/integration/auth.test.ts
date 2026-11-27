import jwt from 'jsonwebtoken';
import { beforeAll, describe, expect, it } from 'vitest';
import { app, auth, createUser, login, PASSWORD, prisma, request, resetDb } from '../helpers/factory';

beforeAll(resetDb);

describe('registration', () => {
  it('registers a user, optionally with an organization, and never stores the plaintext password', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'Priya PM', email: 'Priya@Example.test', password: 'CorrectHorse42', organizationName: 'Acme Corp' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.email).toBe('priya@example.test');
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeUndefined(); // browsers only get it as a cookie
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const refresh = cookies.find((c) => c.startsWith('ws_refresh='))!;
    expect(refresh).toMatch(/HttpOnly/i);
    expect(refresh).toMatch(/Path=\/api\/v1\/auth/);
    expect(refresh).toMatch(/SameSite=Lax/i);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'priya@example.test' }, include: { memberships: true } });
    expect(user.passwordHash).not.toContain('CorrectHorse42');
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.memberships[0]?.role).toBe('OWNER');
  });

  it('rejects duplicate e-mail (case-insensitive) with 409', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'Dup', email: 'PRIYA@example.test', password: 'CorrectHorse42' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('validates input and reports field errors', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'x', email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password']));
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('honours the platform "allowRegistrations" setting', async () => {
    await prisma.platformSetting.create({ data: { key: 'platform', value: { allowRegistrations: false } } });
    const res = await request(app).post('/api/v1/auth/register').send({ name: 'Late', email: 'late@example.test', password: 'CorrectHorse42' });
    expect(res.status).toBe(403);
    await prisma.platformSetting.delete({ where: { key: 'platform' } });
  });
});

describe('login', () => {
  it('logs in with valid credentials', async () => {
    const u = await createUser();
    const res = await request(app).post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD });
    expect(res.status).toBe(200);
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${res.body.data.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(u.email);
    expect(me.body.data.passwordHash).toBeUndefined();
  });

  it('returns the same generic error for wrong password and unknown e-mail', async () => {
    const u = await createUser();
    const wrong = await request(app).post('/api/v1/auth/login').send({ email: u.email, password: 'WrongPassword1' });
    const unknown = await request(app).post('/api/v1/auth/login').send({ email: 'nobody@example.test', password: 'WrongPassword1' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('locks the account after 5 failed attempts', async () => {
    const u = await createUser();
    for (let i = 0; i < 5; i++) await request(app).post('/api/v1/auth/login').send({ email: u.email, password: 'WrongPassword1' });
    const res = await request(app).post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD });
    expect(res.status).toBe(429);
    const audit = await prisma.auditLog.findFirst({ where: { actorId: u.id, action: 'auth.account_locked' } });
    expect(audit).toBeTruthy();
  });

  it('rejects suspended accounts', async () => {
    const u = await createUser();
    await prisma.user.update({ where: { id: u.id }, data: { status: 'SUSPENDED' } });
    expect((await request(app).post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD })).status).toBe(403);
    expect((await request(app).get('/api/v1/auth/me').set(auth(u))).status).toBe(403);
  });
});

describe('access tokens', () => {
  it('rejects missing, malformed, tampered and expired tokens', async () => {
    const u = await createUser();
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer garbage')).status).toBe(401);
    const tampered = u.token.slice(0, -2) + (u.token.endsWith('a') ? 'bb' : 'aa');
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${tampered}`)).status).toBe(401);

    const claims = jwt.decode(u.token) as jwt.JwtPayload;
    const expired = jwt.sign({ sid: claims.sid, prole: 'USER' }, process.env.JWT_ACCESS_SECRET!, {
      subject: u.id,
      issuer: 'worksphere-api',
      audience: 'worksphere-web',
      expiresIn: -10,
    });
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('does not accept a token signed with another secret or algorithm "none"', async () => {
    const u = await createUser();
    const forged = jwt.sign({ sid: 'x', prole: 'PLATFORM_ADMIN' }, 'attacker-secret-attacker-secret-1234', { subject: u.id, issuer: 'worksphere-api', audience: 'worksphere-web' });
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
    const none = jwt.sign({ sid: 'x' }, '', { algorithm: 'none', subject: u.id });
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${none}`)).status).toBe(401);
  });

  it('ignores a forged platform role claim: the role comes from the database', async () => {
    const u = await createUser();
    const claims = jwt.decode(u.token) as jwt.JwtPayload;
    const escalated = jwt.sign({ sid: claims.sid, prole: 'PLATFORM_ADMIN' }, process.env.JWT_ACCESS_SECRET!, { subject: u.id, issuer: 'worksphere-api', audience: 'worksphere-web', expiresIn: 60 });
    expect((await request(app).get('/api/v1/admin/overview').set('Authorization', `Bearer ${escalated}`)).status).toBe(403);
  });
});

describe('refresh-token rotation', () => {
  it('issues a new refresh token on every use and rejects the old one', async () => {
    const u = await createUser();
    const r1 = await request(app).post('/api/v1/auth/refresh').set('X-Token-Transport', 'body').send({ refreshToken: u.refreshToken });
    expect(r1.status).toBe(200);
    const next = r1.body.data.refreshToken as string;
    expect(next).toBeTruthy();
    expect(next).not.toBe(u.refreshToken);

    const r2 = await request(app).post('/api/v1/auth/refresh').set('X-Token-Transport', 'body').send({ refreshToken: next });
    expect(r2.status).toBe(200);
  });

  it('detects reuse of a consumed refresh token and revokes the whole session', async () => {
    const u = await createUser();
    const r1 = await request(app).post('/api/v1/auth/refresh').set('X-Token-Transport', 'body').send({ refreshToken: u.refreshToken });
    const stolenReplay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken });
    expect(stolenReplay.status).toBe(401);
    // The legitimate holder's newer token is now dead too, and so is the access token.
    const legit = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1.body.data.refreshToken });
    expect(legit.status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(auth(u))).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { actorId: u.id, action: 'auth.refresh_reuse_detected' } })).toBe(1);
  });

  it('works through the httpOnly cookie and rejects foreign origins', async () => {
    const u = await createUser();
    const agent = request.agent(app);
    const l = await agent.post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD });
    expect(l.status).toBe(200);
    expect((await agent.post('/api/v1/auth/refresh').set('Origin', 'http://localhost:3000').send({})).status).toBe(200);
    expect((await agent.post('/api/v1/auth/refresh').set('Origin', 'https://evil.example').send({})).status).toBe(403);
  });

  it('rejects unknown, missing and expired refresh tokens', async () => {
    expect((await request(app).post('/api/v1/auth/refresh').send({})).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: 'x'.repeat(43) })).status).toBe(401);
    const u = await createUser();
    await prisma.refreshToken.updateMany({ where: { session: { userId: u.id } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken })).status).toBe(401);
  });
});

describe('logout and sessions', () => {
  it('logout revokes the session immediately (access token stops working before expiry)', async () => {
    const u = await createUser();
    expect((await request(app).get('/api/v1/auth/me').set(auth(u))).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/logout').send({ refreshToken: u.refreshToken })).status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set(auth(u))).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken })).status).toBe(401);
  });

  it('lists sessions, revokes one, and logout-all revokes every session', async () => {
    const u = await createUser();
    const second = await login(u.email);
    const list = await request(app).get('/api/v1/auth/sessions').set(auth(u));
    expect(list.body.data).toHaveLength(2);
    const other = list.body.data.find((s: { current: boolean }) => !s.current);
    expect((await request(app).delete(`/api/v1/auth/sessions/${other.id}`).set(auth(u))).status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${second.token}`)).status).toBe(401);

    const intruder = await createUser();
    const mine = (await request(app).get('/api/v1/auth/sessions').set(auth(u))).body.data[0].id;
    expect((await request(app).delete(`/api/v1/auth/sessions/${mine}`).set(auth(intruder))).status).toBe(404);

    expect((await request(app).post('/api/v1/auth/logout-all').set(auth(u))).body.data.revokedSessions).toBe(1);
    expect((await request(app).get('/api/v1/auth/me').set(auth(u))).status).toBe(401);
  });

  it('change-password requires the current password and signs out other sessions', async () => {
    const u = await createUser();
    const other = await login(u.email);
    expect((await request(app).post('/api/v1/auth/change-password').set(auth(u)).send({ currentPassword: 'nope', newPassword: 'NewPassword99' })).status).toBe(400);
    expect((await request(app).post('/api/v1/auth/change-password').set(auth(u)).send({ currentPassword: PASSWORD, newPassword: 'NewPassword99' })).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${other.token}`)).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(auth(u))).status).toBe(200);
    await login(u.email, 'NewPassword99');
  });
});

describe('password reset', () => {
  it('does not reveal whether an account exists, and resets with a single-use token', async () => {
    const u = await createUser();
    const a = await request(app).post('/api/v1/auth/forgot-password').send({ email: u.email });
    const b = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'ghost@example.test' });
    expect(a.status).toBe(200);
    expect(b.body).toEqual(a.body);

    // The raw token only exists in the e-mail; tests mint one through the same code path.
    const { randomToken, sha256 } = await import('../../src/lib/crypto');
    const token = randomToken();
    await prisma.passwordResetToken.create({ data: { userId: u.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 60_000) } });
    expect((await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'BrandNewPass1' })).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'BrandNewPass2' })).status).toBe(400);
    expect((await request(app).get('/api/v1/auth/me').set(auth(u))).status).toBe(401); // all sessions revoked
    await login(u.email, 'BrandNewPass1');
  });
});
