import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { canTransition, roleHas, ROLE_PERMISSIONS, ASSIGNABLE_ROLES, PERMISSIONS } from '@worksphere/shared';
import { errorHandler, notFoundHandler } from '../../src/middleware/errorHandler';
import { requestId } from '../../src/middleware/requestContext';
import { requirePermission } from '../../src/middleware/authorize';
import { verifyOrigin } from '../../src/middleware/origin';
import { AppError } from '../../src/lib/errors';
import { buildMeta, csvEnum, sortQuery, paginationQuery } from '../../src/lib/pagination';
import { safeEqual, sha256 } from '../../src/lib/crypto';
import { deterministicUuid } from '../../src/utils/deterministicId';
import { signPayload, verifySignature } from '../../src/modules/webhooks/webhooks.service';
import { validateFile } from '../../src/modules/attachments/attachments.service';
import { buildIcs } from '../../src/modules/calendar/calendar.routes';
import { signAccessToken, verifyAccessToken } from '../../src/modules/auth/tokens';

function appWith(handler: express.RequestHandler, before: express.RequestHandler[] = []) {
  const app = express();
  app.use(requestId);
  app.use((req, _res, next) => {
    req.log = { warn: () => undefined, error: () => undefined, child: () => req.log } as never;
    next();
  });
  app.use(express.json());
  before.forEach((b) => app.use(b));
  app.get('/x', handler);
  app.post('/x', handler);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

describe('error handler middleware', () => {
  it('maps AppError, ZodError and unknown errors to the envelope without leaking internals', async () => {
    const r1 = await request(appWith(() => { throw new AppError(409, 'VERSION_CONFLICT', 'stale', { v: 1 }); })).get('/x');
    expect(r1.status).toBe(409);
    expect(r1.body.error).toMatchObject({ code: 'VERSION_CONFLICT', message: 'stale', details: { v: 1 } });
    const r2 = await request(appWith(() => { z.object({ a: z.string() }).parse({}); })).get('/x');
    expect(r2.status).toBe(400);
    expect(r2.body.error.details[0].path).toBe('a');
    const r3 = await request(appWith(() => { throw new Error('SELECT * FROM secrets'); })).get('/x');
    expect(r3.status).toBe(500);
    expect(r3.body.error.message).toBe('An unexpected error occurred');
    expect(JSON.stringify(r3.body)).not.toContain('secrets');
    const r4 = await request(appWith(() => undefined)).get('/nope');
    expect(r4.status).toBe(404);
  });

  it('rejects malformed request ids and generates a fresh one', async () => {
    const r = await request(appWith((_q, s) => void s.json({}))).get('/x').set('X-Request-Id', 'bad id with spaces <script>');
    expect(r.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('authorization middleware', () => {
  const withRole = (role: 'OWNER' | 'MEMBER' | 'AUDITOR'): express.RequestHandler => (req, _res, next) => {
    req.tenant = { organizationId: 'o', membershipId: 'm', role };
    next();
  };
  it('allows and denies by permission table', async () => {
    const ok = (_: express.Request, res: express.Response) => void res.json({ ok: true });
    expect((await request(appWith(ok, [withRole('OWNER'), requirePermission('audit:read')])).get('/x')).status).toBe(200);
    expect((await request(appWith(ok, [withRole('MEMBER'), requirePermission('audit:read')])).get('/x')).status).toBe(403);
    expect((await request(appWith(ok, [withRole('AUDITOR'), requirePermission('tasks:update')])).get('/x')).status).toBe(403);
  });
  it('origin check allows same-site and server clients only', async () => {
    const ok = (_: express.Request, res: express.Response) => void res.json({ ok: true });
    const app = appWith(ok, [verifyOrigin]);
    expect((await request(app).post('/x')).status).toBe(200);
    expect((await request(app).post('/x').set('Origin', 'http://localhost:3000')).status).toBe(200);
    expect((await request(app).post('/x').set('Origin', 'https://evil.example')).status).toBe(403);
  });
});

describe('RBAC table (shared contracts)', () => {
  it('auditors hold no mutating permission', () => {
    const mutating = PERMISSIONS.filter((p) => !p.endsWith(':read'));
    expect(ROLE_PERMISSIONS.AUDITOR.filter((p) => mutating.includes(p))).toEqual([]);
    expect(roleHas('AUDITOR', 'audit:read')).toBe(true);
  });
  it('only owners can grant roles', () => {
    expect(ASSIGNABLE_ROLES.PROJECT_MANAGER).toEqual([]);
    expect(ASSIGNABLE_ROLES.OWNER).toContain('OWNER');
    expect(roleHas('MEMBER', 'members:manage')).toBe(false);
  });
  it('task state machine', () => {
    expect(canTransition('TODO', 'IN_PROGRESS')).toBe(true);
    expect(canTransition('TODO', 'DONE')).toBe(false);
    expect(canTransition('DONE', 'IN_PROGRESS')).toBe(true);
    expect(canTransition('CANCELLED', 'DONE')).toBe(false);
    expect(canTransition('BLOCKED', 'BLOCKED')).toBe(true);
  });
});

describe('pagination & query helpers', () => {
  it('bounds page sizes and builds meta', () => {
    expect(paginationQuery.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(() => paginationQuery.parse({ pageSize: '500' })).toThrow();
    expect(buildMeta({ page: 2, pageSize: 10 }, 25)).toEqual({ page: 2, pageSize: 10, total: 25, totalPages: 3 });
    expect(buildMeta({ page: 1, pageSize: 10 }, 0).totalPages).toBe(1);
  });
  it('restricts sort fields to an allow-list', () => {
    const s = sortQuery(['name', 'createdAt'] as const, '-createdAt');
    expect(s.parse(undefined)).toEqual({ field: 'createdAt', direction: 'desc' });
    expect(s.parse('name')).toEqual({ field: 'name', direction: 'asc' });
    expect(() => s.parse('passwordHash')).toThrow();
  });
  it('parses comma-separated enums', () => {
    const e = csvEnum(['A', 'B'] as const);
    expect(e.parse('A,B')).toEqual(['A', 'B']);
    expect(() => e.parse('A,C')).toThrow();
  });
});

describe('crypto, ids and tokens', () => {
  it('hashes, compares in constant time and derives stable ids', () => {
    expect(sha256('abc')).toHaveLength(64);
    expect(safeEqual('a', 'a')).toBe(true);
    expect(safeEqual('a', 'ab')).toBe(false);
    expect(deterministicUuid('overdue:t1:2026')).toBe(deterministicUuid('overdue:t1:2026'));
    expect(deterministicUuid('x')).not.toBe(deterministicUuid('y'));
    expect(deterministicUuid('x')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('access tokens round-trip and carry no sensitive data', () => {
    const { token } = signAccessToken({ sub: 'u1', sid: 's1', prole: 'USER' });
    expect(verifyAccessToken(token)).toEqual({ sub: 'u1', sid: 's1', prole: 'USER' });
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
    expect(Object.keys(payload).sort()).toEqual(['aud', 'exp', 'iat', 'iss', 'prole', 'sid', 'sub']);
  });
  it('webhook signatures', () => {
    const body = Buffer.from('{"a":1}');
    expect(() => verifySignature(signPayload(body.toString()), body)).not.toThrow();
    expect(() => verifySignature(signPayload('{"a":2}'), body)).toThrow();
    expect(() => verifySignature('garbage', body)).toThrow();
  });
});

describe('attachment validation', () => {
  it('sanitises names and checks types', () => {
    const ok = validateFile({ originalname: 'C:\\Users\\x\\report\u0007.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('%PDF-1.7') });
    expect(ok).toEqual({ fileName: 'report.pdf', contentType: 'application/pdf' });
    expect(() => validateFile({ originalname: 'a.pdf', mimetype: 'application/pdf', size: 0, buffer: Buffer.alloc(0) })).toThrow(/empty/);
    expect(() => validateFile({ originalname: 'a.svg', mimetype: 'image/svg+xml', size: 5, buffer: Buffer.from('<svg>') })).toThrow(/not allowed/);
  });
});

describe('iCalendar builder', () => {
  it('escapes text and formats UTC times', () => {
    const ics = buildIcs([{ id: 't', organizationId: 'o', title: 'a,b;c\nd', dueDate: new Date('2026-01-02T03:04:05Z'), status: 'TODO', key: 'K-1', projectName: 'P', updatedAt: new Date('2026-01-01T00:00:00Z') }]);
    expect(ics).toContain('SUMMARY:[K-1] a\\,b\\;c\\nd');
    expect(ics).toContain('DTSTART:20260102T030405Z');
    expect(ics.split('\r\n').at(-2)).toBe('END:VCALENDAR');
  });
});
