/**
 * Shared WorkSphere contracts.
 *
 * Single source of truth for roles, permissions, enum values and the task
 * state machine. The backend uses these for *enforcement*; the frontend uses
 * the same tables only for *rendering decisions* (hiding buttons a user cannot
 * use). The server never trusts the client's view of permissions.
 */

export const ORG_ROLES = ['OWNER', 'PROJECT_MANAGER', 'MEMBER', 'AUDITOR'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PLATFORM_ROLES = ['USER', 'PLATFORM_ADMIN'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const PROJECT_STATUSES = ['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_ROLES = ['MANAGER', 'CONTRIBUTOR', 'VIEWER'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED', 'DONE', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const NOTIFICATION_TYPES = [
  'TASK_ASSIGNED',
  'TASK_UPDATED',
  'TASK_COMMENTED',
  'TASK_DUE_SOON',
  'TASK_OVERDUE',
  'PROJECT_UPDATED',
  'MEMBERSHIP',
  'WORKFLOW',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const WORKFLOW_TRIGGERS = [
  'TASK_CREATED',
  'TASK_STATUS_CHANGED',
  'TASK_ASSIGNED',
  'TASK_PRIORITY_CHANGED',
  'TASK_OVERDUE',
] as const;
export type WorkflowTrigger = (typeof WORKFLOW_TRIGGERS)[number];

export const WORKFLOW_ACTION_TYPES = ['SET_STATUS', 'SET_PRIORITY', 'ASSIGN_USER', 'ADD_COMMENT', 'NOTIFY_USERS'] as const;
export type WorkflowActionType = (typeof WORKFLOW_ACTION_TYPES)[number];

/**
 * Explicit task state machine. Any transition not listed is rejected by the
 * API with 422 INVALID_STATE_TRANSITION.
 */
export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  TODO: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['TODO', 'IN_REVIEW', 'BLOCKED', 'DONE', 'CANCELLED'],
  IN_REVIEW: ['IN_PROGRESS', 'DONE', 'BLOCKED'],
  BLOCKED: ['TODO', 'IN_PROGRESS', 'CANCELLED'],
  DONE: ['IN_PROGRESS'],
  CANCELLED: ['TODO'],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return from === to || TASK_TRANSITIONS[from].includes(to);
}

/** Organization-scoped permissions. */
export const PERMISSIONS = [
  'org:read',
  'org:update',
  'members:read',
  'members:manage',
  'invitations:manage',
  'teams:read',
  'teams:manage',
  'projects:read',
  'projects:create',
  'projects:manage',
  'tasks:read',
  'tasks:create',
  'tasks:update',
  'tasks:assign',
  'tasks:delete',
  'comments:create',
  'attachments:create',
  'activity:read',
  'workflows:read',
  'workflows:manage',
  'analytics:read',
  'audit:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const READ_ONLY: Permission[] = [
  'org:read',
  'members:read',
  'teams:read',
  'projects:read',
  'tasks:read',
  'activity:read',
  'workflows:read',
  'analytics:read',
];

export const ROLE_PERMISSIONS: Record<OrgRole, readonly Permission[]> = {
  OWNER: PERMISSIONS,
  PROJECT_MANAGER: [
    ...READ_ONLY,
    'projects:create',
    'projects:manage',
    'tasks:create',
    'tasks:update',
    'tasks:assign',
    'tasks:delete',
    'comments:create',
    'attachments:create',
    'workflows:manage',
  ],
  MEMBER: [
    'org:read',
    'members:read',
    'teams:read',
    'projects:read',
    'tasks:read',
    'tasks:create',
    'tasks:update',
    'comments:create',
    'attachments:create',
    'activity:read',
  ],
  // Auditors can read everything they are entitled to, including the audit
  // log, but hold no mutating permission at all.
  AUDITOR: [...READ_ONLY, 'audit:read'],
};

export function roleHas(role: OrgRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Roles a given role may grant through invitations / role changes (prevents escalation). */
export const ASSIGNABLE_ROLES: Record<OrgRole, readonly OrgRole[]> = {
  OWNER: ['OWNER', 'PROJECT_MANAGER', 'MEMBER', 'AUDITOR'],
  PROJECT_MANAGER: [],
  MEMBER: [],
  AUDITOR: [],
};

/** Roles that see every project in the organization rather than only the ones they belong to. */
export const ORG_WIDE_PROJECT_VISIBILITY: readonly OrgRole[] = ['OWNER', 'AUDITOR'];

/** Standard API envelope. */
export interface ApiSuccess<T> {
  data: T;
  meta?: PaginationMeta;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
    details?: unknown;
  };
}

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  RATE_LIMITED: 'RATE_LIMITED',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = keyof typeof ERROR_CODES;

/** Real-time event names emitted over Socket.IO. */
export const REALTIME_EVENTS = {
  TASK_CREATED: 'task.created',
  TASK_UPDATED: 'task.updated',
  TASK_DELETED: 'task.deleted',
  COMMENT_CREATED: 'comment.created',
  PROJECT_UPDATED: 'project.updated',
  NOTIFICATION_CREATED: 'notification.created',
} as const;

export const ATTACHMENT_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  allowedContentTypes: [
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/json',
    'application/zip',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
} as const;
