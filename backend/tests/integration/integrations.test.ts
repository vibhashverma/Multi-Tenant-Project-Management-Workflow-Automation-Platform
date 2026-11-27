/** Assessment 08: webhooks (signature + idempotency), object storage, calendar, analytics service failure. */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app, auth, createTask, prisma, request, resetDb, tenant } from '../helpers/factory';
import { signPayload } from '../../src/modules/webhooks/webhooks.service';

let T: Awaited<ReturnType<typeof tenant>>;
const base = () => `/api/v1/organizations/${T.org.id}`;

beforeAll(async () => {
  await resetDb();
  T = await tenant('I');
});

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex');

describe('inbound webhooks', () => {
  const send = (raw: string, signature?: string) => {
    const r = request(app).post('/api/v1/webhooks/calendar').set('content-type', 'application/json');
    return (signature ? r.set('X-WorkSphere-Signature', signature) : r).send(raw);
  };

  it('processes a correctly signed event and updates the task with optimistic concurrency', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id, { title: 'Meeting prep' });
    const raw = JSON.stringify({ id: 'evt_100', type: 'calendar.event.rescheduled', createdAt: new Date().toISOString(), organizationId: T.org.id, data: { taskId: task.id, dueDate: '2026-12-24T10:00:00Z' } });
    const res = await send(raw, signPayload(raw));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ duplicate: false, status: 'PROCESSED' });
    const row = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(row.dueDate?.toISOString()).toBe('2026-12-24T10:00:00.000Z');
    expect(row.version).toBe(2);

    // Provider redelivers the same event: acknowledged, not re-applied.
    const again = await send(raw, signPayload(raw));
    expect(again.body.data).toEqual({ duplicate: true, status: 'PROCESSED' });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: task.id } })).version).toBe(2);
    expect(await prisma.webhookEvent.count({ where: { externalId: 'evt_100' } })).toBe(1);
  });

  it('rejects missing, invalid, tampered and replayed (stale) signatures', async () => {
    const raw = JSON.stringify({ id: 'evt_bad', type: 'calendar.event.rescheduled', createdAt: new Date().toISOString(), organizationId: T.org.id, data: {} });
    expect((await send(raw)).status).toBe(401);
    expect((await send(raw, 't=1,v1=deadbeef')).status).toBe(401);
    expect((await send(raw.replace('evt_bad', 'evt_evil'), signPayload(raw))).status).toBe(401);
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect((await send(raw, signPayload(raw, old))).status).toBe(401);
    expect((await send(raw, signPayload(raw, undefined, 'wrong-secret-wrong-secret-wrong-secret'))).status).toBe(401);
    expect(await prisma.webhookEvent.count({ where: { externalId: { in: ['evt_bad', 'evt_evil'] } } })).toBe(0);
  });

  it('validates the event body and records processing failures for retry', async () => {
    const bad = JSON.stringify({ id: 'evt_x', type: 'calendar.event.rescheduled' });
    expect((await send(bad, signPayload(bad))).status).toBe(400);
    const notJson = 'hello';
    expect((await send(notJson, signPayload(notJson))).status).toBe(400);
    const raw = JSON.stringify({ id: 'evt_fail', type: 'calendar.event.rescheduled', createdAt: new Date().toISOString(), organizationId: T.org.id, data: { taskId: '00000000-0000-4000-8000-000000000000', dueDate: null } });
    expect((await send(raw, signPayload(raw))).status).toBe(422);
    const rec = await prisma.webhookEvent.findFirstOrThrow({ where: { externalId: 'evt_fail' } });
    expect(rec.status).toBe('FAILED');
    expect((await send(raw, signPayload(raw))).status).toBe(422); // re-processed on redelivery
    expect((await prisma.webhookEvent.findFirstOrThrow({ where: { externalId: 'evt_fail' } })).attempts).toBe(2);
  });

  it('ignores unknown event types but records them; unknown providers are 404', async () => {
    const raw = JSON.stringify({ id: 'evt_other', type: 'calendar.event.created', createdAt: new Date().toISOString(), organizationId: T.org.id, data: {} });
    expect((await send(raw, signPayload(raw))).body.data.status).toBe('IGNORED');
    expect((await request(app).post('/api/v1/webhooks/stripe').send('{}')).status).toBe(404);
  });
});

describe('attachments (object storage)', () => {
  it('uploads, lists, downloads via a signed URL, and deletes', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id, { assigneeId: T.member.id });
    const up = await request(app).post(`${base()}/tasks/${task.id}/attachments`).set(auth(T.member)).attach('file', PNG, { filename: '../../etc/passwd.png', contentType: 'image/png' });
    expect(up.status).toBe(201);
    expect(up.body.data.fileName).toBe('passwd.png'); // path stripped
    const storageKey = (await prisma.attachment.findUniqueOrThrow({ where: { id: up.body.data.id } })).storageKey;
    expect(storageKey).toMatch(new RegExp(`^orgs/${T.org.id}/tasks/${task.id}/`));

    const list = await request(app).get(`${base()}/tasks/${task.id}/attachments`).set(auth(T.auditor));
    expect(list.body.data).toHaveLength(1);

    const link = await request(app).get(`${base()}/tasks/${task.id}/attachments/${up.body.data.id}/download`).set(auth(T.auditor));
    const url = new URL(link.body.data.url);
    const file = await request(app).get(url.pathname + url.search);
    expect(file.status).toBe(200);
    expect(Buffer.from(file.body).equals(PNG)).toBe(true);
    expect(file.headers['content-disposition']).toMatch(/attachment; filename="passwd.png"/);

    // Tampering with the signed URL fails.
    url.searchParams.set('name', 'other.png');
    expect((await request(app).get(url.pathname + url.search)).status).toBe(403);

    expect((await request(app).delete(`${base()}/tasks/${task.id}/attachments/${up.body.data.id}`).set(auth(T.auditor))).status).toBe(403);
    expect((await request(app).delete(`${base()}/tasks/${task.id}/attachments/${up.body.data.id}`).set(auth(T.member))).status).toBe(204);
    expect((await request(app).get(`${base()}/tasks/${task.id}/attachments/${up.body.data.id}/download`).set(auth(T.member))).status).toBe(404);
  });

  it('validates type, content signature, size and presence', async () => {
    const task = await createTask(T.pm, T.org.id, T.project.id);
    const post = () => request(app).post(`${base()}/tasks/${task.id}/attachments`).set(auth(T.pm));
    expect((await post().attach('file', Buffer.from('MZ fake exe'), { filename: 'x.exe', contentType: 'application/x-msdownload' })).status).toBe(415);
    expect((await post().attach('file', Buffer.from('not really a png'), { filename: 'x.png', contentType: 'image/png' })).status).toBe(415);
    expect((await post().attach('file', Buffer.from([0, 1, 2, 0]), { filename: 'x.txt', contentType: 'text/plain' })).status).toBe(415);
    expect((await post().attach('file', Buffer.alloc(10 * 1024 * 1024 + 1, 'a'), { filename: 'big.txt', contentType: 'text/plain' })).status).toBe(413);
    expect((await post().send()).status).toBe(400);
    expect((await post().attach('file', Buffer.from('hello'), { filename: 'notes.txt', contentType: 'text/plain' })).status).toBe(201);
  });
});

describe('calendar feed', () => {
  it('serves an iCalendar feed of assigned tasks via a revocable token', async () => {
    await createTask(T.pm, T.org.id, T.project.id, { title: 'Quarterly, review; prep', assigneeId: T.member.id, dueDate: '2026-12-20T09:00:00Z' });
    const feed = await request(app).post(`${base()}/calendar-feeds`).set(auth(T.member));
    expect(feed.status).toBe(201);
    const path = new URL(feed.body.data.url).pathname;
    const ics = await request(app).get(path);
    expect(ics.status).toBe(200);
    expect(ics.headers['content-type']).toMatch(/text\/calendar/);
    expect(ics.text).toContain('BEGIN:VCALENDAR');
    expect(ics.text).toContain('Quarterly\\, review\\; prep');
    expect(ics.text).toContain('DTSTART:20261220T090000Z');
    expect((await request(app).delete(`${base()}/calendar-feeds/${feed.body.data.id}`).set(auth(T.member))).status).toBe(204);
    expect((await request(app).get(path)).status).toBe(404);
  });
});

describe('analytics service integration', () => {
  let server: http.Server;
  let calls: { auth?: string; body: Record<string, unknown> }[] = [];
  let mode: 'ok' | 'down' = 'ok';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        calls.push({ auth: req.headers.authorization, body: JSON.parse(body || '{}') });
        if (mode === 'down') {
          res.writeHead(503).end();
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ asOf: 'x', members: [] }));
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    const { env } = await import('../../src/config/env');
    (env as { ANALYTICS_SERVICE_URL: string }).ANALYTICS_SERVICE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('sends the service token and only tenant-scoped, minimal data', async () => {
    calls = [];
    await createTask(T.pm, T.org.id, T.project.id, { title: 'Confidential title' });
    const res = await request(app).get(`${base()}/analytics/workload`).set(auth(T.owner));
    expect(res.status).toBe(200);
    expect(calls[0]!.auth).toBe(`Bearer ${process.env.ANALYTICS_SERVICE_TOKEN}`);
    const sent = JSON.stringify(calls[0]!.body);
    expect(sent).not.toContain('Confidential title');
    expect(sent).not.toContain('@example.test');
    expect((calls[0]!.body as { organizationId: string }).organizationId).toBe(T.org.id);
  });

  it('retries a failing analytics service and then returns 503 DEPENDENCY_UNAVAILABLE', async () => {
    mode = 'down';
    calls = [];
    const res = await request(app).get(`${base()}/analytics/delivery`).set(auth(T.owner));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(calls).toHaveLength(3);
    mode = 'ok';
  });

  it('requires analytics permission and project access', async () => {
    const other = await request(app).post(`${base()}/projects`).set(auth(T.owner)).send({ key: 'PRIV', name: 'Private' });
    expect((await request(app).get(`${base()}/analytics/overdue`).query({ projectId: other.body.data.id }).set(auth(T.member))).status).toBe(403);
  });
});
