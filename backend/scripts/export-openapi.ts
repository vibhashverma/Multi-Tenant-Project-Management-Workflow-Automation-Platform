/**
 * Writes docs/api/openapi-core.json (from the zod-generated document) and
 * postman/worksphere-collection.json (derived from it, with environment
 * variables, auth script and example responses).
 *   npm run openapi:export
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildOpenApiDocument } from '../src/docs/openapi';

const root = path.resolve(import.meta.dirname, '../..');
const doc = buildOpenApiDocument() as unknown as { paths: Record<string, Record<string, Op>>; tags: { name: string }[] };
interface Op {
  tags: string[];
  summary: string;
  description?: string;
  security: unknown[];
  requestBody?: { content: Record<string, { example?: unknown; schema?: unknown }> };
  responses: Record<string, { description: string; content?: Record<string, { example?: unknown }> }>;
}
fs.mkdirSync(path.join(root, 'docs/api'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs/api/openapi-core.json'), JSON.stringify(doc, null, 2));

const VAR: Record<string, string> = { orgId: '{{orgId}}', projectId: '{{projectId}}', taskId: '{{taskId}}', token: '{{invitationToken}}', provider: 'calendar' };
const toPostmanPath = (p: string) => p.replace(/\{(\w+)\}/g, (_m, k: string) => VAR[k] ?? `{{${k}}}`);
const folders = new Map<string, unknown[]>();
for (const [p, methods] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    const raw = `{{baseUrl}}${toPostmanPath(p)}`;
    const json = op.requestBody?.content['application/json'];
    const isAuth = p.endsWith('/auth/login') || p.endsWith('/auth/register');
    const item = {
      name: op.summary,
      request: {
        method: method.toUpperCase(),
        header: [{ key: 'Content-Type', value: 'application/json' }, ...(isAuth ? [{ key: 'X-Token-Transport', value: 'body' }] : [])],
        url: { raw, host: ['{{baseUrl}}'], path: toPostmanPath(p).split('/').filter(Boolean) },
        ...(op.security.length === 0 ? { auth: { type: 'noauth' } } : {}),
        ...(json ? { body: { mode: 'raw', raw: JSON.stringify(json.example ?? {}, null, 2) } } : {}),
        ...(op.requestBody?.content['multipart/form-data'] ? { body: { mode: 'formdata', formdata: [{ key: 'file', type: 'file', src: '' }] } } : {}),
        description: op.description,
      },
      event: isAuth
        ? [{ listen: 'test', script: { exec: ["const d = pm.response.json().data; if (d && d.accessToken) { pm.collectionVariables.set('accessToken', d.accessToken); pm.collectionVariables.set('refreshToken', d.refreshToken || ''); }", "pm.test('status is 2xx', () => pm.response.to.be.success);"] } }]
        : [{ listen: 'test', script: { exec: ['pm.test("has request id", () => pm.expect(pm.response.headers.get("X-Request-Id")).to.be.ok);'] } }],
      response: Object.entries(op.responses)
        .filter(([, r]) => r.content?.['application/json']?.example)
        .map(([code, r]) => ({ name: `${code} ${r.description}`, code: Number(code), header: [{ key: 'Content-Type', value: 'application/json' }], body: JSON.stringify(r.content!['application/json']!.example, null, 2) })),
    };
    const tag = op.tags[0] ?? 'Other';
    folders.set(tag, [...(folders.get(tag) ?? []), item]);
  }
}
const analyticsDirect = {
  name: 'Analytics service (direct, service token)',
  item: ['project-health', 'workload', 'cycle-time', 'delivery', 'overdue', 'productivity'].map((k) => ({
    name: `POST /api/v1/analytics/${k}`,
    request: {
      method: 'POST',
      auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{analyticsServiceToken}}' }] },
      header: [{ key: 'Content-Type', value: 'application/json' }],
      url: { raw: `{{analyticsUrl}}/api/v1/analytics/${k}`, host: ['{{analyticsUrl}}'], path: ['api', 'v1', 'analytics', k] },
      body: { mode: 'raw', raw: JSON.stringify({ organizationId: '7d9c2a52-3c41-4b55-9d8e-6f1a2b3c4d5e', asOf: '2026-11-27T00:00:00Z', projects: [{ id: 'p1', key: 'WEB', name: 'Website', status: 'ACTIVE' }], members: [{ userId: 'u1', name: 'Ana' }], tasks: [{ id: 't1', projectId: 'p1', status: 'DONE', priority: 'HIGH', assigneeId: 'u1', createdAt: '2026-11-10T00:00:00Z', startedAt: '2026-11-11T00:00:00Z', completedAt: '2026-11-12T00:00:00Z', dueDate: '2026-11-15T00:00:00Z' }] }, null, 2) },
    },
  })),
};
const collection = {
  info: { name: 'WorkSphere API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json', description: 'Generated from the OpenAPI document (npm run openapi:export). Run "Auth → Log in" first; it stores {{accessToken}}.' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{accessToken}}' }] },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:4000' },
    { key: 'analyticsUrl', value: 'http://localhost:8000' },
    { key: 'accessToken', value: '' },
    { key: 'refreshToken', value: '' },
    { key: 'analyticsServiceToken', value: '' },
    { key: 'orgId', value: '' },
    { key: 'projectId', value: '' },
    { key: 'taskId', value: '' },
    { key: 'invitationToken', value: '' },
  ],
  item: [...[...folders.entries()].map(([name, item]) => ({ name, item })), analyticsDirect],
};
fs.mkdirSync(path.join(root, 'postman'), { recursive: true });
fs.writeFileSync(path.join(root, 'postman/worksphere-collection.json'), JSON.stringify(collection, null, 2));
fs.writeFileSync(
  path.join(root, 'postman/worksphere-local.postman_environment.json'),
  JSON.stringify({ name: 'WorkSphere local', values: [{ key: 'baseUrl', value: 'http://localhost:4000', enabled: true }, { key: 'analyticsUrl', value: 'http://localhost:8000', enabled: true }, { key: 'email', value: 'pm@acme.test', enabled: true }, { key: 'password', value: 'WorkSphere!2026', enabled: true }] }, null, 2),
);
console.log(`OpenAPI paths: ${Object.keys(doc.paths).length}; Postman requests: ${[...folders.values()].reduce((a, f) => a + f.length, 0) + 6}`);
