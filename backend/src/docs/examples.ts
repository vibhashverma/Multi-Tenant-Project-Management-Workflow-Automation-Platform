/** Request/response examples embedded in the OpenAPI document (synthetic data). */
const task = {
  id: '6f1c2a0e-5b7d-4f43-9c2e-2b0d0c1a9e11',
  key: 'WEB-42',
  number: 42,
  title: 'Implement password reset e-mail',
  description: 'Use the e-mail queue; link expires in 1 hour.',
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  dueDate: '2026-12-05T17:00:00.000Z',
  version: 4,
  isOverdue: false,
  project: { id: '0b9b7b49-1d7f-4c1f-8b6a-1b0f6a1e2c33', key: 'WEB', name: 'Website relaunch' },
  assignee: { id: '3d1c...', name: 'Dana Developer', email: 'dana@example.test' },
  reporter: { id: '9a2e...', name: 'Priya PM' },
  milestone: { id: 'c1f0...', name: 'Beta' },
  _count: { subtasks: 3, comments: 2, attachments: 1 },
};

export const examples = {
  task: { data: task },
  authResponse: {
    data: {
      user: { id: '9a2e…', email: 'priya@example.test', name: 'Priya PM', platformRole: 'USER' },
      accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.…',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
  },
  workflowRule: {
    data: {
      id: 'f3c1…',
      name: 'Escalate blocked urgent work',
      trigger: 'TASK_STATUS_CHANGED',
      conditions: [
        { field: 'toStatus', operator: 'equals', value: 'BLOCKED' },
        { field: 'priority', operator: 'in', value: ['HIGH', 'URGENT'] },
      ],
      actions: [{ type: 'NOTIFY_USERS', target: 'project_managers', message: 'An urgent task is blocked' }],
      isEnabled: true,
    },
  },
  requests: {
    'post /api/v1/auth/register': { name: 'Priya PM', email: 'priya@example.test', password: 'CorrectHorse42', organizationName: 'Acme Corp' },
    'post /api/v1/auth/login': { email: 'priya@example.test', password: 'CorrectHorse42' },
    'post /api/v1/organizations/{orgId}/projects/{projectId}/tasks': {
      title: 'Implement password reset e-mail',
      priority: 'HIGH',
      assigneeId: '3d1c2b9e-0f7a-4a3e-bf55-6a5c4c3b2a10',
      dueDate: '2026-12-05T17:00:00Z',
    },
    'patch /api/v1/organizations/{orgId}/tasks/{taskId}': { status: 'IN_REVIEW', version: 4 },
    'post /api/v1/organizations/{orgId}/invitations': { email: 'new.member@example.test', role: 'MEMBER' },
    'post /api/v1/organizations/{orgId}/projects': { key: 'WEB', name: 'Website relaunch', startDate: '2026-11-01', dueDate: '2027-01-31' },
  },
  errors: {
    400: {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        requestId: '2f9d6c1e-…',
        details: [{ path: 'title', message: 'Title must be at least 2 characters', code: 'too_small' }],
      },
    },
    401: { error: { code: 'UNAUTHENTICATED', message: 'Authentication required', requestId: '…' } },
    403: { error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action', requestId: '…' } },
    404: { error: { code: 'NOT_FOUND', message: 'Task not found', requestId: '…' } },
    409: {
      error: {
        code: 'VERSION_CONFLICT',
        message: 'This task was changed by someone else after you loaded it. Review the latest version and re-apply your change.',
        requestId: '…',
        details: { attemptedVersion: 3, currentVersion: 4, current: task },
      },
    },
    422: { error: { code: 'INVALID_STATE_TRANSITION', message: 'Cannot move a task from DONE to BLOCKED', requestId: '…', details: { from: 'DONE', to: 'BLOCKED' } } },
    429: { error: { code: 'RATE_LIMITED', message: 'Too many requests, please retry later', requestId: '…' } },
    503: { error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Analytics service is temporarily unavailable. Please retry shortly.', requestId: '…' } },
  },
};
