import { z } from 'zod';
import { env } from '../config/env';
import * as authS from '../modules/auth/auth.schemas';
import * as orgS from '../modules/organizations/organizations.schemas';
import * as teamS from '../modules/teams/teams.schemas';
import * as projS from '../modules/projects/projects.schemas';
import * as msS from '../modules/milestones/milestones.schemas';
import * as taskS from '../modules/tasks/tasks.schemas';
import * as wfS from '../modules/workflows/workflows.schemas';
import { createSubtaskBody, updateSubtaskBody } from '../modules/subtasks/subtasks.module';
import { commentBody } from '../modules/comments/comments.module';
import { listActivityQuery } from '../modules/activity/activity.controller';
import { listAuditQuery } from '../modules/audit/audit.controller';
import { platformSettingsSchema } from '../modules/admin/platformSettings';
import { paginationQuery } from '../lib/pagination';
import { examples } from './examples';

/**
 * OpenAPI 3.1 document generated from the SAME zod schemas the controllers use
 * for validation (zod 4 native JSON-Schema conversion), so documentation and
 * enforcement cannot drift apart. Served at /api/v1/openapi.json and /docs.
 */

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
interface Endpoint {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  description?: string;
  auth?: 'bearer' | 'none' | 'cookie' | 'signature' | 'optional';
  permission?: string;
  body?: z.ZodType;
  multipart?: boolean;
  query?: z.ZodObject;
  success?: number;
  successExample?: unknown;
  paginated?: boolean;
  errors?: number[];
}

function jsonSchema(schema: z.ZodType) {
  return z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any', target: 'draft-2020-12' }) as Record<string, unknown>;
}

function queryParams(schema: z.ZodObject) {
  const js = jsonSchema(schema) as { properties?: Record<string, unknown>; required?: string[] };
  return Object.entries(js.properties ?? {}).map(([name, s]) => ({
    name,
    in: 'query',
    required: (js.required ?? []).includes(name) && !(s as { default?: unknown }).default,
    schema: s,
  }));
}

const ORG = '/api/v1/organizations/{orgId}';
const E: Endpoint[] = [
  // Auth
  { method: 'post', path: '/api/v1/auth/register', tag: 'Auth', summary: 'Register a user (optionally creating an organization)', auth: 'none', body: authS.registerBody, success: 201, successExample: examples.authResponse, errors: [400, 403, 409, 429] },
  { method: 'post', path: '/api/v1/auth/login', tag: 'Auth', summary: 'Log in with e-mail and password', description: 'Returns a 15-minute access token. The refresh token is set as an httpOnly cookie (`ws_refresh`, path /api/v1/auth). Send `X-Token-Transport: body` to also receive it in the body (API clients). 5 failed attempts lock the account for 15 minutes.', auth: 'none', body: authS.loginBody, successExample: examples.authResponse, errors: [400, 401, 403, 429] },
  { method: 'post', path: '/api/v1/auth/refresh', tag: 'Auth', summary: 'Rotate the refresh token and obtain a new access token', description: 'Single-use refresh tokens. Re-presenting a consumed token is treated as theft and revokes the whole session.', auth: 'cookie', body: authS.refreshBody, successExample: examples.authResponse, errors: [401, 403] },
  { method: 'post', path: '/api/v1/auth/logout', tag: 'Auth', summary: 'Revoke the current session', auth: 'cookie', success: 204 },
  { method: 'post', path: '/api/v1/auth/logout-all', tag: 'Auth', summary: 'Revoke every session of the current user', success: 200 },
  { method: 'get', path: '/api/v1/auth/me', tag: 'Auth', summary: 'Current user and organization memberships' },
  { method: 'patch', path: '/api/v1/auth/me', tag: 'Auth', summary: 'Update profile', body: authS.updateProfileBody },
  { method: 'post', path: '/api/v1/auth/change-password', tag: 'Auth', summary: 'Change password (signs out other sessions)', body: authS.changePasswordBody, errors: [400, 401] },
  { method: 'get', path: '/api/v1/auth/sessions', tag: 'Auth', summary: 'List active sessions' },
  { method: 'delete', path: '/api/v1/auth/sessions/{sessionId}', tag: 'Auth', summary: 'Revoke one of my sessions', success: 204, errors: [404] },
  { method: 'post', path: '/api/v1/auth/forgot-password', tag: 'Auth', summary: 'Request a password-reset e-mail (always 200)', auth: 'none', body: authS.forgotPasswordBody },
  { method: 'post', path: '/api/v1/auth/reset-password', tag: 'Auth', summary: 'Reset password with a token (revokes all sessions)', auth: 'none', body: authS.resetPasswordBody, errors: [400] },

  // Invitations (public)
  { method: 'get', path: '/api/v1/invitations/{token}', tag: 'Invitations', summary: 'Preview an invitation', auth: 'none', errors: [404] },
  { method: 'post', path: '/api/v1/invitations/{token}/accept', tag: 'Invitations', summary: 'Accept an invitation (signed in, or create an account with name+password)', auth: 'optional', body: orgS.acceptInvitationBody, errors: [400, 401, 403, 404, 409, 410] },

  // Organizations
  { method: 'get', path: '/api/v1/organizations', tag: 'Organizations', summary: 'Organizations I belong to' },
  { method: 'post', path: '/api/v1/organizations', tag: 'Organizations', summary: 'Create an organization (caller becomes OWNER)', body: orgS.createOrganizationBody, success: 201, errors: [400, 422] },
  { method: 'get', path: ORG, tag: 'Organizations', summary: 'Organization details and stats', permission: 'org:read', errors: [404] },
  { method: 'patch', path: ORG, tag: 'Organizations', summary: 'Update organization name/settings', permission: 'org:update', body: orgS.updateOrganizationBody },
  { method: 'get', path: `${ORG}/members`, tag: 'Members', summary: 'List members', permission: 'members:read', query: orgS.listMembersQuery, paginated: true },
  { method: 'patch', path: `${ORG}/members/{membershipId}`, tag: 'Members', summary: "Change a member's role", description: 'Cannot change your own role; the last OWNER cannot be demoted.', permission: 'members:manage', body: orgS.updateMemberBody, errors: [403, 404, 422] },
  { method: 'delete', path: `${ORG}/members/{membershipId}`, tag: 'Members', summary: 'Remove a member (soft; releases open assignments)', permission: 'members:manage', success: 204 },
  { method: 'delete', path: `${ORG}/members/me`, tag: 'Members', summary: 'Leave the organization', success: 204 },
  { method: 'get', path: `${ORG}/invitations`, tag: 'Invitations', summary: 'List invitations', permission: 'invitations:manage', query: orgS.listInvitationsQuery, paginated: true },
  { method: 'post', path: `${ORG}/invitations`, tag: 'Invitations', summary: 'Invite by e-mail', permission: 'invitations:manage', body: orgS.createInvitationBody, success: 201, errors: [403, 409] },
  { method: 'delete', path: `${ORG}/invitations/{invitationId}`, tag: 'Invitations', summary: 'Revoke a pending invitation', permission: 'invitations:manage', success: 204 },
  { method: 'post', path: `${ORG}/invitations/{invitationId}/resend`, tag: 'Invitations', summary: 'Re-issue token and resend', permission: 'invitations:manage' },

  // Teams
  { method: 'get', path: `${ORG}/teams`, tag: 'Teams', summary: 'List teams', permission: 'teams:read', query: teamS.listQuery, paginated: true },
  { method: 'post', path: `${ORG}/teams`, tag: 'Teams', summary: 'Create team', permission: 'teams:manage', body: teamS.teamBody, success: 201, errors: [409] },
  { method: 'get', path: `${ORG}/teams/{teamId}`, tag: 'Teams', summary: 'Team with members and projects', permission: 'teams:read' },
  { method: 'patch', path: `${ORG}/teams/{teamId}`, tag: 'Teams', summary: 'Update team', permission: 'teams:manage', body: teamS.teamBody.partial() },
  { method: 'delete', path: `${ORG}/teams/{teamId}`, tag: 'Teams', summary: 'Delete team', permission: 'teams:manage', success: 204 },
  { method: 'post', path: `${ORG}/teams/{teamId}/members`, tag: 'Teams', summary: 'Add member to team', permission: 'teams:manage', body: teamS.addMemberBody, success: 201, errors: [409, 422] },
  { method: 'delete', path: `${ORG}/teams/{teamId}/members/{userId}`, tag: 'Teams', summary: 'Remove member from team', permission: 'teams:manage', success: 204 },

  // Projects
  { method: 'get', path: `${ORG}/projects`, tag: 'Projects', summary: 'List visible projects with progress', permission: 'projects:read', query: projS.listProjectsQuery, paginated: true },
  { method: 'post', path: `${ORG}/projects`, tag: 'Projects', summary: 'Create project (creator becomes project MANAGER)', permission: 'projects:create', body: projS.createProjectBody, success: 201, errors: [409, 422] },
  { method: 'get', path: `${ORG}/projects/{projectId}`, tag: 'Projects', summary: 'Project overview', permission: 'projects:read', errors: [404] },
  { method: 'patch', path: `${ORG}/projects/{projectId}`, tag: 'Projects', summary: 'Update project', permission: 'projects:manage', body: projS.updateProjectBody },
  { method: 'post', path: `${ORG}/projects/{projectId}/archive`, tag: 'Projects', summary: 'Archive project', permission: 'projects:manage' },
  { method: 'get', path: `${ORG}/projects/{projectId}/members`, tag: 'Projects', summary: 'Project members', permission: 'projects:read' },
  { method: 'post', path: `${ORG}/projects/{projectId}/members`, tag: 'Projects', summary: 'Add project member', permission: 'projects:manage', body: projS.addProjectMemberBody, success: 201 },
  { method: 'patch', path: `${ORG}/projects/{projectId}/members/{userId}`, tag: 'Projects', summary: 'Change project role', permission: 'projects:manage', body: projS.updateProjectMemberBody, success: 204 },
  { method: 'delete', path: `${ORG}/projects/{projectId}/members/{userId}`, tag: 'Projects', summary: 'Remove project member', permission: 'projects:manage', success: 204 },
  { method: 'get', path: `${ORG}/projects/{projectId}/milestones`, tag: 'Milestones', summary: 'Milestones with progress', permission: 'projects:read' },
  { method: 'post', path: `${ORG}/projects/{projectId}/milestones`, tag: 'Milestones', summary: 'Create milestone', permission: 'projects:manage', body: msS.createMilestoneBody, success: 201 },
  { method: 'patch', path: `${ORG}/projects/{projectId}/milestones/{milestoneId}`, tag: 'Milestones', summary: 'Update / complete milestone', permission: 'projects:manage', body: msS.updateMilestoneBody },
  { method: 'delete', path: `${ORG}/projects/{projectId}/milestones/{milestoneId}`, tag: 'Milestones', summary: 'Delete milestone (tasks are detached)', permission: 'projects:manage', success: 204 },

  // Tasks
  { method: 'get', path: `${ORG}/projects/{projectId}/tasks`, tag: 'Tasks', summary: 'List project tasks (filter, search, sort, paginate)', permission: 'tasks:read', query: taskS.listTasksQuery, paginated: true },
  { method: 'post', path: `${ORG}/projects/{projectId}/tasks`, tag: 'Tasks', summary: 'Create task', permission: 'tasks:create', body: taskS.createTaskBody, success: 201, successExample: examples.task, errors: [400, 403, 404, 422] },
  { method: 'get', path: `${ORG}/tasks`, tag: 'Tasks', summary: 'Search tasks across visible projects (e.g. assigneeId=me)', permission: 'tasks:read', query: taskS.listTasksQuery, paginated: true },
  { method: 'get', path: `${ORG}/tasks/{taskId}`, tag: 'Tasks', summary: 'Task details (ETag = version)', permission: 'tasks:read', successExample: examples.task, errors: [404] },
  {
    method: 'patch',
    path: `${ORG}/tasks/{taskId}`,
    tag: 'Tasks',
    summary: 'Update task with optimistic concurrency',
    description: 'Send the `version` you loaded (body field or `If-Match: "<version>"`). If the task changed since, the server responds **409 VERSION_CONFLICT** with the current task in `error.details.current`; nothing is overwritten. Status changes follow the state machine (422 INVALID_STATE_TRANSITION).',
    permission: 'tasks:update',
    body: taskS.updateTaskBody,
    successExample: examples.task,
    errors: [400, 403, 404, 409, 422],
  },
  { method: 'delete', path: `${ORG}/tasks/{taskId}`, tag: 'Tasks', summary: 'Soft-delete task (optional ?version= guard)', permission: 'tasks:update', success: 204, errors: [403, 404, 409] },
  { method: 'get', path: `${ORG}/tasks/{taskId}/activity`, tag: 'Tasks', summary: 'Task activity history (incl. rejected stale updates)', permission: 'activity:read' },
  { method: 'get', path: `${ORG}/tasks/{taskId}/subtasks`, tag: 'Subtasks', summary: 'List subtasks', permission: 'tasks:read' },
  { method: 'post', path: `${ORG}/tasks/{taskId}/subtasks`, tag: 'Subtasks', summary: 'Create subtask', permission: 'tasks:update', body: createSubtaskBody, success: 201 },
  { method: 'patch', path: `${ORG}/tasks/{taskId}/subtasks/{subtaskId}`, tag: 'Subtasks', summary: 'Update / complete subtask', permission: 'tasks:update', body: updateSubtaskBody },
  { method: 'delete', path: `${ORG}/tasks/{taskId}/subtasks/{subtaskId}`, tag: 'Subtasks', summary: 'Delete subtask', permission: 'tasks:update', success: 204 },
  { method: 'get', path: `${ORG}/tasks/{taskId}/comments`, tag: 'Comments', summary: 'List comments', permission: 'tasks:read', query: paginationQuery, paginated: true },
  { method: 'post', path: `${ORG}/tasks/{taskId}/comments`, tag: 'Comments', summary: 'Add comment (notifies assignee/reporter)', permission: 'comments:create', body: commentBody, success: 201 },
  { method: 'patch', path: `${ORG}/tasks/{taskId}/comments/{commentId}`, tag: 'Comments', summary: 'Edit own comment', permission: 'comments:create', body: commentBody },
  { method: 'delete', path: `${ORG}/tasks/{taskId}/comments/{commentId}`, tag: 'Comments', summary: 'Delete comment', permission: 'comments:create', success: 204 },
  { method: 'get', path: `${ORG}/tasks/{taskId}/attachments`, tag: 'Attachments', summary: 'List attachments', permission: 'tasks:read' },
  { method: 'post', path: `${ORG}/tasks/{taskId}/attachments`, tag: 'Attachments', summary: 'Upload attachment (multipart field "file", ≤10 MB, allow-listed types, content sniffed)', permission: 'attachments:create', multipart: true, success: 201, errors: [400, 413, 415, 503] },
  { method: 'get', path: `${ORG}/tasks/{taskId}/attachments/{attachmentId}/download`, tag: 'Attachments', summary: 'Get a short-lived signed download URL', permission: 'tasks:read' },
  { method: 'delete', path: `${ORG}/tasks/{taskId}/attachments/{attachmentId}`, tag: 'Attachments', summary: 'Delete attachment', permission: 'attachments:create', success: 204 },

  // Activity / audit / notifications
  { method: 'get', path: `${ORG}/activity`, tag: 'Activity', summary: 'Activity timeline', permission: 'activity:read', query: listActivityQuery, paginated: true },
  { method: 'get', path: `${ORG}/audit-logs`, tag: 'Audit', summary: 'Audit log (OWNER, AUDITOR)', permission: 'audit:read', query: listAuditQuery, paginated: true },
  { method: 'get', path: `${ORG}/audit-logs/{auditId}`, tag: 'Audit', summary: 'Audit entry', permission: 'audit:read' },
  { method: 'get', path: `${ORG}/notifications`, tag: 'Notifications', summary: 'My notifications (meta.unread included)', query: paginationQuery, paginated: true },
  { method: 'get', path: `${ORG}/notifications/unread-count`, tag: 'Notifications', summary: 'Unread count' },
  { method: 'post', path: `${ORG}/notifications/{notificationId}/read`, tag: 'Notifications', summary: 'Mark read', success: 204 },
  { method: 'post', path: `${ORG}/notifications/read-all`, tag: 'Notifications', summary: 'Mark all read' },
  { method: 'get', path: `${ORG}/notification-preferences`, tag: 'Notifications', summary: 'My notification preferences' },
  { method: 'put', path: `${ORG}/notification-preferences`, tag: 'Notifications', summary: 'Update notification preferences' },

  // Workflows
  { method: 'get', path: `${ORG}/workflows`, tag: 'Workflows', summary: 'List workflow rules', permission: 'workflows:read', query: wfS.listRulesQuery, paginated: true },
  { method: 'post', path: `${ORG}/workflows`, tag: 'Workflows', summary: 'Create workflow rule', permission: 'workflows:manage', body: wfS.createRuleBody, success: 201, successExample: examples.workflowRule },
  { method: 'get', path: `${ORG}/workflows/executions`, tag: 'Workflows', summary: 'Automation execution history', permission: 'workflows:read', query: wfS.listExecutionsQuery, paginated: true },
  { method: 'get', path: `${ORG}/workflows/{ruleId}`, tag: 'Workflows', summary: 'Get rule', permission: 'workflows:read' },
  { method: 'patch', path: `${ORG}/workflows/{ruleId}`, tag: 'Workflows', summary: 'Update rule', permission: 'workflows:manage', body: wfS.updateRuleBody },
  { method: 'delete', path: `${ORG}/workflows/{ruleId}`, tag: 'Workflows', summary: 'Delete rule', permission: 'workflows:manage', success: 204 },
  { method: 'get', path: `${ORG}/workflows/{ruleId}/executions`, tag: 'Workflows', summary: 'Executions of a rule', permission: 'workflows:read', paginated: true },

  // Analytics
  ...(['project-health', 'workload', 'cycle-time', 'delivery', 'overdue', 'productivity'] as const).map(
    (k): Endpoint => ({
      method: 'get',
      path: `${ORG}/analytics/${k}`,
      tag: 'Analytics',
      summary: `Analytics: ${k} (computed by the FastAPI analytics service)`,
      permission: 'analytics:read',
      query: z.object({ projectId: z.string().uuid().optional() }),
      errors: [403, 503],
    }),
  ),
  { method: 'get', path: `${ORG}/analytics/snapshots/latest`, tag: 'Analytics', summary: 'Latest scheduled analytics snapshot', permission: 'analytics:read' },
  { method: 'post', path: `${ORG}/analytics/snapshots/refresh`, tag: 'Analytics', summary: 'Queue a snapshot recomputation', permission: 'org:update', success: 202 },

  // Calendar
  { method: 'get', path: `${ORG}/calendar-feeds`, tag: 'Calendar', summary: 'My calendar feeds' },
  { method: 'post', path: `${ORG}/calendar-feeds`, tag: 'Calendar', summary: 'Create private iCalendar feed URL (shown once)', success: 201 },
  { method: 'delete', path: `${ORG}/calendar-feeds/{feedId}`, tag: 'Calendar', summary: 'Revoke feed', success: 204 },
  { method: 'get', path: '/api/v1/calendar/{token}.ics', tag: 'Calendar', summary: 'iCalendar feed of my assigned tasks (token auth)', auth: 'none' },

  // Webhooks
  {
    method: 'post',
    path: '/api/v1/webhooks/{provider}',
    tag: 'Webhooks',
    summary: 'Inbound signed webhook (provider: calendar)',
    description:
      'Header `X-WorkSphere-Signature: t=<unix>,v1=<hex HMAC-SHA256(WEBHOOK_SECRET, "<t>.<raw body>")>`; timestamp tolerance 300 s. Body `{ id, type, createdAt, organizationId, data }`. Each `(provider, id)` is processed once; redeliveries return `{ duplicate: true }`. Supported type: `calendar.event.rescheduled` with `data: { taskId, dueDate }`.',
    auth: 'signature',
    body: z.object({ id: z.string(), type: z.string(), createdAt: z.string(), organizationId: z.string().uuid(), data: z.record(z.string(), z.unknown()) }),
    successExample: { data: { duplicate: false, status: 'PROCESSED' } },
    errors: [400, 401, 404, 422],
  },

  // Platform admin
  { method: 'get', path: '/api/v1/admin/overview', tag: 'Platform admin', summary: 'Platform statistics', permission: 'PLATFORM_ADMIN' },
  { method: 'get', path: '/api/v1/admin/organizations', tag: 'Platform admin', summary: 'All organizations', permission: 'PLATFORM_ADMIN', paginated: true },
  { method: 'get', path: '/api/v1/admin/organizations/{id}', tag: 'Platform admin', summary: 'Organization details', permission: 'PLATFORM_ADMIN' },
  { method: 'patch', path: '/api/v1/admin/organizations/{id}', tag: 'Platform admin', summary: 'Suspend / reactivate organization', permission: 'PLATFORM_ADMIN', body: z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }) },
  { method: 'get', path: '/api/v1/admin/users', tag: 'Platform admin', summary: 'All users', permission: 'PLATFORM_ADMIN', paginated: true },
  { method: 'patch', path: '/api/v1/admin/users/{id}', tag: 'Platform admin', summary: 'Suspend user / change platform role', permission: 'PLATFORM_ADMIN' },
  { method: 'get', path: '/api/v1/admin/audit-logs', tag: 'Platform admin', summary: 'Platform-wide audit trail', permission: 'PLATFORM_ADMIN', query: listAuditQuery, paginated: true },
  { method: 'get', path: '/api/v1/admin/settings', tag: 'Platform admin', summary: 'Platform settings', permission: 'PLATFORM_ADMIN' },
  { method: 'put', path: '/api/v1/admin/settings', tag: 'Platform admin', summary: 'Update platform settings', permission: 'PLATFORM_ADMIN', body: platformSettingsSchema.partial() },
  { method: 'get', path: '/api/v1/admin/queues', tag: 'Platform admin', summary: 'Queue depth per BullMQ queue', permission: 'PLATFORM_ADMIN' },
  { method: 'get', path: '/api/v1/admin/jobs', tag: 'Platform admin', summary: 'Failed / dead-lettered jobs', permission: 'PLATFORM_ADMIN', paginated: true },
  { method: 'post', path: '/api/v1/admin/jobs/{id}/requeue', tag: 'Platform admin', summary: 'Controlled re-queue of a failed job', permission: 'PLATFORM_ADMIN' },
];

const ERROR_DESCRIPTIONS: Record<number, string> = {
  400: 'Validation error',
  401: 'Missing, invalid or expired credentials',
  403: 'Authenticated but not permitted',
  404: 'Not found (also returned for resources in other organizations)',
  409: 'Conflict (duplicate or stale version)',
  410: 'Gone (expired/used invitation)',
  413: 'Payload too large',
  415: 'Unsupported media type',
  422: 'Business rule violation',
  429: 'Rate limited',
  503: 'Dependency unavailable',
};

export function buildOpenApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of E) {
    const pathParams = [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
    const security =
      e.auth === 'none' || e.auth === 'signature' ? [] : e.auth === 'cookie' ? [{ refreshCookie: [] }] : e.auth === 'optional' ? [{}, { bearerAuth: [] }] : [{ bearerAuth: [] }];
    const success = e.success ?? 200;
    const responses: Record<string, unknown> = {
      [success]: {
        description: success === 204 ? 'No content' : 'Success',
        ...(success === 204
          ? {}
          : {
              content: {
                'application/json': {
                  schema: e.paginated ? { $ref: '#/components/schemas/PaginatedEnvelope' } : { $ref: '#/components/schemas/Envelope' },
                  ...(e.successExample ? { example: e.successExample } : {}),
                },
              },
            }),
      },
    };
    const errs = new Set([...(e.errors ?? []), ...(e.body ? [400] : []), ...(security.length ? [401] : []), ...(e.permission ? [403] : []), 429]);
    for (const code of [...errs].sort()) {
      responses[code] = {
        description: ERROR_DESCRIPTIONS[code] ?? 'Error',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' }, example: (examples.errors as Record<number, unknown>)[code] } },
      };
    }
    paths[e.path] ??= {};
    paths[e.path]![e.method] = {
      tags: [e.tag],
      summary: e.summary,
      description: [e.description, e.permission ? `**Required permission:** \`${e.permission}\`` : undefined].filter(Boolean).join('\n\n') || undefined,
      security,
      parameters: [...pathParams, ...(e.query ? queryParams(e.query) : [])],
      ...(e.body
        ? { requestBody: { required: true, content: { 'application/json': { schema: jsonSchema(e.body), ...((examples.requests as Record<string, unknown>)[`${e.method} ${e.path}`] ? { example: (examples.requests as Record<string, unknown>)[`${e.method} ${e.path}`] } : {}) } } } }
        : {}),
      ...(e.multipart
        ? { requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } }, required: ['file'] } } } } }
        : {}),
      responses,
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'WorkSphere Core API',
      version: '1.0.0',
      description: [
        'Multi-tenant project management & workflow automation API.',
        '',
        '**Versioning:** URI-based (`/api/v1`). Breaking changes ship under a new prefix; additive changes are made in place.',
        '',
        '**Envelope:** success `{ data, meta? }`; error `{ error: { code, message, requestId, details? } }`. Every response carries `X-Request-Id`.',
        '',
        '**Pagination:** `page` (≥1, default 1) and `pageSize` (1–100, default 20); responses include `meta: { page, pageSize, total, totalPages }`.',
        '',
        '**Filtering & sorting:** list endpoints accept documented filters; `sort=field` ascending or `sort=-field` descending, restricted to an allow-list. Multi-value filters are comma-separated (`status=TODO,IN_PROGRESS`).',
        '',
        '**Rate limits:** 300 requests/min per user (per IP when anonymous); credential endpoints 10/min per IP. Responses include `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; a 429 includes `Retry-After`.',
        '',
        '**Tenancy:** every tenant route is under `/organizations/{orgId}`; non-members receive 404.',
      ].join('\n'),
    },
    servers: [{ url: env.API_PUBLIC_URL, description: 'This server' }],
    tags: [...new Set(E.map((e) => e.tag))].map((name) => ({ name })),
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from /auth/login or /auth/refresh (15 min TTL).' },
        refreshCookie: { type: 'apiKey', in: 'cookie', name: 'ws_refresh', description: 'httpOnly refresh-token cookie (path /api/v1/auth).' },
      },
      schemas: {
        Envelope: { type: 'object', properties: { data: {} }, required: ['data'] },
        PaginatedEnvelope: {
          type: 'object',
          properties: {
            data: { type: 'array', items: {} },
            meta: { type: 'object', properties: { page: { type: 'integer' }, pageSize: { type: 'integer' }, total: { type: 'integer' }, totalPages: { type: 'integer' } } },
          },
        },
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: { code: { type: 'string' }, message: { type: 'string' }, requestId: { type: 'string' }, details: {} },
              required: ['code', 'message'],
            },
          },
        },
      },
    },
    paths,
  };
}

export const endpointCount = E.length;
