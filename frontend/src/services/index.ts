/**
 * API service layer — one function per backend endpoint. Components never
 * call fetch directly; they use these through TanStack Query hooks.
 */
import type { OrgRole, ProjectRole, TaskPriority, TaskStatus, NotificationType } from '@worksphere/shared';
import { api, request, type AuthPayload, type Query } from '@/lib/api';
import type * as T from '@/types/api';

const org = (orgId: string) => `/organizations/${orgId}`;

export const authService = {
  login: (body: { email: string; password: string }) => api<AuthPayload>('/auth/login', { method: 'POST', body, noRetry: true }),
  register: (body: { name: string; email: string; password: string; organizationName?: string }) =>
    api<AuthPayload>('/auth/register', { method: 'POST', body, noRetry: true }),
  logout: () => api<null>('/auth/logout', { method: 'POST', body: {}, noRetry: true }),
  logoutAll: () => api<{ revokedSessions: number }>('/auth/logout-all', { method: 'POST' }),
  me: () => api<T.Me>('/auth/me'),
  updateMe: (name: string) => api<T.Me>('/auth/me', { method: 'PATCH', body: { name } }),
  changePassword: (body: { currentPassword: string; newPassword: string }) => api<{ message: string }>('/auth/change-password', { method: 'POST', body }),
  forgotPassword: (email: string) => api<{ message: string }>('/auth/forgot-password', { method: 'POST', body: { email }, noRetry: true }),
  resetPassword: (body: { token: string; password: string }) => api<{ message: string }>('/auth/reset-password', { method: 'POST', body, noRetry: true }),
  sessions: () => api<T.SessionInfo[]>('/auth/sessions'),
  revokeSession: (id: string) => api<null>(`/auth/sessions/${id}`, { method: 'DELETE' }),
};

export const invitationService = {
  preview: (token: string) => api<T.InvitationPreview>(`/invitations/${encodeURIComponent(token)}`, { noRetry: true }),
  accept: (token: string, body: { name?: string; password?: string }) =>
    api<{ organizationId: string; role: OrgRole; createdUser: boolean; accessToken?: string; user?: AuthPayload['user'] }>(
      `/invitations/${encodeURIComponent(token)}/accept`,
      { method: 'POST', body },
    ),
  list: (orgId: string, q?: Query) => request<T.Invitation[]>(`${org(orgId)}/invitations`, { query: q }),
  create: (orgId: string, body: { email: string; role: OrgRole }) => api<T.Invitation>(`${org(orgId)}/invitations`, { method: 'POST', body }),
  revoke: (orgId: string, id: string) => api<null>(`${org(orgId)}/invitations/${id}`, { method: 'DELETE' }),
  resend: (orgId: string, id: string) => api<{ message: string }>(`${org(orgId)}/invitations/${id}/resend`, { method: 'POST' }),
};

export const orgService = {
  mine: () => api<(T.OrganizationRef & { role: OrgRole })[]>('/organizations'),
  create: (name: string) => api<T.OrganizationRef & { role: OrgRole }>('/organizations', { method: 'POST', body: { name } }),
  get: (orgId: string) => api<T.Organization>(org(orgId)),
  update: (orgId: string, body: { name?: string; settings?: Partial<T.OrgSettings> }) => api<T.Organization>(org(orgId), { method: 'PATCH', body }),
  members: (orgId: string, q?: Query) => request<T.Member[]>(`${org(orgId)}/members`, { query: q }),
  changeRole: (orgId: string, membershipId: string, role: OrgRole) => api<null>(`${org(orgId)}/members/${membershipId}`, { method: 'PATCH', body: { role } }),
  removeMember: (orgId: string, membershipId: string) => api<null>(`${org(orgId)}/members/${membershipId}`, { method: 'DELETE' }),
  leave: (orgId: string) => api<null>(`${org(orgId)}/members/me`, { method: 'DELETE' }),
};

export const teamService = {
  list: (orgId: string, q?: Query) => request<T.Team[]>(`${org(orgId)}/teams`, { query: q }),
  get: (orgId: string, id: string) => api<T.Team>(`${org(orgId)}/teams/${id}`),
  create: (orgId: string, body: { name: string; description?: string | null }) => api<T.Team>(`${org(orgId)}/teams`, { method: 'POST', body }),
  update: (orgId: string, id: string, body: { name?: string; description?: string | null }) => api<T.Team>(`${org(orgId)}/teams/${id}`, { method: 'PATCH', body }),
  remove: (orgId: string, id: string) => api<null>(`${org(orgId)}/teams/${id}`, { method: 'DELETE' }),
  addMember: (orgId: string, id: string, userId: string) => api<unknown>(`${org(orgId)}/teams/${id}/members`, { method: 'POST', body: { userId } }),
  removeMember: (orgId: string, id: string, userId: string) => api<null>(`${org(orgId)}/teams/${id}/members/${userId}`, { method: 'DELETE' }),
};

export interface ProjectInput {
  key?: string;
  name?: string;
  description?: string | null;
  status?: T.Project['status'];
  teamId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
}

export const projectService = {
  list: (orgId: string, q?: Query) => request<T.Project[]>(`${org(orgId)}/projects`, { query: q }),
  get: (orgId: string, id: string) => api<T.ProjectDetail>(`${org(orgId)}/projects/${id}`),
  create: (orgId: string, body: ProjectInput) => api<T.Project>(`${org(orgId)}/projects`, { method: 'POST', body }),
  update: (orgId: string, id: string, body: ProjectInput) => api<T.Project>(`${org(orgId)}/projects/${id}`, { method: 'PATCH', body }),
  archive: (orgId: string, id: string) => api<T.Project>(`${org(orgId)}/projects/${id}/archive`, { method: 'POST' }),
  addMember: (orgId: string, id: string, body: { userId: string; role: ProjectRole }) => api<unknown>(`${org(orgId)}/projects/${id}/members`, { method: 'POST', body }),
  updateMember: (orgId: string, id: string, userId: string, role: ProjectRole) =>
    api<null>(`${org(orgId)}/projects/${id}/members/${userId}`, { method: 'PATCH', body: { role } }),
  removeMember: (orgId: string, id: string, userId: string) => api<null>(`${org(orgId)}/projects/${id}/members/${userId}`, { method: 'DELETE' }),
  milestones: (orgId: string, id: string) => api<T.Milestone[]>(`${org(orgId)}/projects/${id}/milestones`),
  createMilestone: (orgId: string, id: string, body: { name: string; description?: string | null; dueDate?: string | null }) =>
    api<T.Milestone>(`${org(orgId)}/projects/${id}/milestones`, { method: 'POST', body }),
  updateMilestone: (orgId: string, id: string, mid: string, body: Partial<{ name: string; description: string | null; dueDate: string | null; status: 'OPEN' | 'COMPLETED' }>) =>
    api<T.Milestone>(`${org(orgId)}/projects/${id}/milestones/${mid}`, { method: 'PATCH', body }),
  deleteMilestone: (orgId: string, id: string, mid: string) => api<null>(`${org(orgId)}/projects/${id}/milestones/${mid}`, { method: 'DELETE' }),
};

export interface TaskInput {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string | null;
  milestoneId?: string | null;
  dueDate?: string | null;
  estimateHours?: number | null;
  position?: number;
}

export const taskService = {
  listForProject: (orgId: string, projectId: string, q?: Query) => request<T.Task[]>(`${org(orgId)}/projects/${projectId}/tasks`, { query: q }),
  list: (orgId: string, q?: Query) => request<T.Task[]>(`${org(orgId)}/tasks`, { query: q }),
  get: (orgId: string, id: string) => api<T.Task>(`${org(orgId)}/tasks/${id}`),
  create: (orgId: string, projectId: string, body: TaskInput) => api<T.Task>(`${org(orgId)}/projects/${projectId}/tasks`, { method: 'POST', body }),
  update: (orgId: string, id: string, body: TaskInput & { version: number }) => api<T.Task>(`${org(orgId)}/tasks/${id}`, { method: 'PATCH', body }),
  remove: (orgId: string, id: string, version?: number) => api<null>(`${org(orgId)}/tasks/${id}`, { method: 'DELETE', query: { version } }),
  activity: (orgId: string, id: string) => api<T.ActivityEvent[]>(`${org(orgId)}/tasks/${id}/activity`),
  subtasks: (orgId: string, id: string) => api<T.Subtask[]>(`${org(orgId)}/tasks/${id}/subtasks`),
  createSubtask: (orgId: string, id: string, title: string) => api<T.Subtask>(`${org(orgId)}/tasks/${id}/subtasks`, { method: 'POST', body: { title } }),
  updateSubtask: (orgId: string, id: string, sid: string, body: Partial<{ title: string; isCompleted: boolean }>) =>
    api<T.Subtask>(`${org(orgId)}/tasks/${id}/subtasks/${sid}`, { method: 'PATCH', body }),
  deleteSubtask: (orgId: string, id: string, sid: string) => api<null>(`${org(orgId)}/tasks/${id}/subtasks/${sid}`, { method: 'DELETE' }),
  comments: (orgId: string, id: string) => request<T.Comment[]>(`${org(orgId)}/tasks/${id}/comments`, { query: { pageSize: 100 } }),
  addComment: (orgId: string, id: string, body: string) => api<T.Comment>(`${org(orgId)}/tasks/${id}/comments`, { method: 'POST', body: { body } }),
  editComment: (orgId: string, id: string, cid: string, body: string) => api<T.Comment>(`${org(orgId)}/tasks/${id}/comments/${cid}`, { method: 'PATCH', body: { body } }),
  deleteComment: (orgId: string, id: string, cid: string) => api<null>(`${org(orgId)}/tasks/${id}/comments/${cid}`, { method: 'DELETE' }),
  attachments: (orgId: string, id: string) => api<T.Attachment[]>(`${org(orgId)}/tasks/${id}/attachments`),
  upload: (orgId: string, id: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api<T.Attachment>(`${org(orgId)}/tasks/${id}/attachments`, { method: 'POST', body: fd });
  },
  downloadUrl: (orgId: string, id: string, aid: string) => api<{ url: string; expiresAt: string }>(`${org(orgId)}/tasks/${id}/attachments/${aid}/download`),
  deleteAttachment: (orgId: string, id: string, aid: string) => api<null>(`${org(orgId)}/tasks/${id}/attachments/${aid}`, { method: 'DELETE' }),
};

export const activityService = {
  list: (orgId: string, q?: Query) => request<T.ActivityEvent[]>(`${org(orgId)}/activity`, { query: q }),
};

export const auditService = {
  list: (orgId: string, q?: Query) => request<T.AuditEntry[]>(`${org(orgId)}/audit-logs`, { query: q }),
  get: (orgId: string, id: string) => api<T.AuditEntry>(`${org(orgId)}/audit-logs/${id}`),
};

export const notificationService = {
  list: (orgId: string, q?: Query) => request<T.Notification[]>(`${org(orgId)}/notifications`, { query: q }),
  unreadCount: (orgId: string) => api<{ unread: number }>(`${org(orgId)}/notifications/unread-count`),
  markRead: (orgId: string, id: string) => api<null>(`${org(orgId)}/notifications/${id}/read`, { method: 'POST' }),
  markAllRead: (orgId: string) => api<{ updated: number }>(`${org(orgId)}/notifications/read-all`, { method: 'POST' }),
  preferences: (orgId: string) => api<T.NotificationPreference[]>(`${org(orgId)}/notification-preferences`),
  updatePreferences: (orgId: string, preferences: { type: NotificationType; inApp: boolean; email: boolean }[]) =>
    api<T.NotificationPreference[]>(`${org(orgId)}/notification-preferences`, { method: 'PUT', body: { preferences } }),
};

export const workflowService = {
  list: (orgId: string, q?: Query) => request<T.WorkflowRule[]>(`${org(orgId)}/workflows`, { query: q }),
  get: (orgId: string, id: string) => api<T.WorkflowRule>(`${org(orgId)}/workflows/${id}`),
  create: (orgId: string, body: unknown) => api<T.WorkflowRule>(`${org(orgId)}/workflows`, { method: 'POST', body }),
  update: (orgId: string, id: string, body: unknown) => api<T.WorkflowRule>(`${org(orgId)}/workflows/${id}`, { method: 'PATCH', body }),
  remove: (orgId: string, id: string) => api<null>(`${org(orgId)}/workflows/${id}`, { method: 'DELETE' }),
  executions: (orgId: string, q?: Query) => request<T.WorkflowExecution[]>(`${org(orgId)}/workflows/executions`, { query: q }),
};

export type AnalyticsKind = 'project-health' | 'workload' | 'cycle-time' | 'delivery' | 'overdue' | 'productivity';
export const analyticsService = {
  get: <R>(orgId: string, kind: AnalyticsKind, projectId?: string) => api<R>(`${org(orgId)}/analytics/${kind}`, { query: { projectId } }),
};

export const calendarService = {
  list: (orgId: string) => api<T.CalendarFeed[]>(`${org(orgId)}/calendar-feeds`),
  create: (orgId: string) => api<T.CalendarFeed>(`${org(orgId)}/calendar-feeds`, { method: 'POST' }),
  revoke: (orgId: string, id: string) => api<null>(`${org(orgId)}/calendar-feeds/${id}`, { method: 'DELETE' }),
};

export const adminService = {
  overview: () => api<AdminOverview>('/admin/overview'),
  organizations: (q?: Query) => request<AdminOrganization[]>('/admin/organizations', { query: q }),
  organization: (id: string) => api<AdminOrganizationDetail>(`/admin/organizations/${id}`),
  setOrganizationStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED') => api<unknown>(`/admin/organizations/${id}`, { method: 'PATCH', body: { status } }),
  users: (q?: Query) => request<AdminUser[]>('/admin/users', { query: q }),
  updateUser: (id: string, body: { status?: 'ACTIVE' | 'SUSPENDED'; platformRole?: 'USER' | 'PLATFORM_ADMIN' }) => api<unknown>(`/admin/users/${id}`, { method: 'PATCH', body }),
  audit: (q?: Query) => request<T.AuditEntry[]>('/admin/audit-logs', { query: q }),
  settings: () => api<PlatformSettings>('/admin/settings'),
  updateSettings: (body: Partial<PlatformSettings>) => api<PlatformSettings>('/admin/settings', { method: 'PUT', body }),
  queues: () => api<QueueStat[]>('/admin/queues'),
  jobs: (q?: Query) => request<JobRecord[]>('/admin/jobs', { query: q }),
  requeue: (id: string) => api<{ requeued: boolean; jobId: string }>(`/admin/jobs/${id}/requeue`, { method: 'POST' }),
};

export interface AdminOverview {
  organizations: number;
  suspendedOrganizations: number;
  users: number;
  activeUsers30d: number;
  projects: number;
  tasks: number;
  openTasks: number;
  failedJobs: number;
  signupsLast14Days: { day: string; count: number }[];
}
export interface AdminOrganization {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  _count: { memberships: number; projects: number; tasks: number };
}
export interface AdminOrganizationDetail extends AdminOrganization {
  settings: Record<string, unknown>;
  owners: T.UserRef[];
  _count: { memberships: number; teams: number; projects: number; tasks: number };
  recentAudit: { id: string; action: string; entityType: string; createdAt: string; actor: T.UserRef | null }[];
}
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  platformRole: 'USER' | 'PLATFORM_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  lastLoginAt: string | null;
  createdAt: string;
  _count: { memberships: number };
}
export interface PlatformSettings {
  allowRegistrations: boolean;
  maxOrganizationsPerUser: number;
  maintenanceBanner: string;
}
export interface QueueStat {
  queue: string;
  waiting?: number;
  active?: number;
  delayed?: number;
  failed?: number;
  completed?: number;
  error?: string;
}
export interface JobRecord {
  id: string;
  queue: string;
  jobId: string;
  name: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  updatedAt: string;
}
