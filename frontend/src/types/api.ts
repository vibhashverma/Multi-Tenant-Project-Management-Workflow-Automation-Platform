import type {
  NotificationType,
  OrgRole,
  PlatformRole,
  ProjectRole,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
  WorkflowTrigger,
} from '@worksphere/shared';

export interface UserRef {
  id: string;
  name: string;
  email?: string;
}

export interface Me {
  id: string;
  email: string;
  name: string;
  platformRole: PlatformRole;
  createdAt: string;
  memberships: { role: OrgRole; organization: OrganizationRef }[];
}

export interface OrganizationRef {
  id: string;
  name: string;
  slug: string;
}

export interface OrgSettings {
  timezone: string;
  defaultTaskPriority: TaskPriority;
  description: string;
  weekStartsOn: 'MONDAY' | 'SUNDAY';
}

export interface Organization extends OrganizationRef {
  status: 'ACTIVE' | 'SUSPENDED';
  settings: OrgSettings;
  createdAt: string;
  role: OrgRole;
  stats: { members: number; teams: number; projects: number; openTasks: number; overdueTasks: number };
}

export interface Member {
  id: string;
  role: OrgRole;
  status: string;
  createdAt: string;
  user: { id: string; name: string; email: string; lastLoginAt: string | null };
}

export interface Invitation {
  id: string;
  email: string;
  role: OrgRole;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
  invitedBy: UserRef;
}

export interface InvitationPreview {
  email: string;
  role: OrgRole;
  status: Invitation['status'];
  expiresAt: string;
  organizationName: string;
  inviterName: string;
  accountExists: boolean;
}

export interface Team {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  _count: { members: number; projects: number };
  members?: { id: string; createdAt: string; membership: { role: OrgRole; user: UserRef } }[];
  projects?: { id: string; key: string; name: string; status: ProjectStatus }[];
}

export interface Progress {
  total: number;
  done: number;
  percent: number;
  byStatus: Partial<Record<TaskStatus, number>>;
}

export interface Project {
  id: string;
  key: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  startDate: string | null;
  dueDate: string | null;
  archivedAt: string | null;
  createdAt: string;
  team: { id: string; name: string } | null;
  createdBy: UserRef;
  _count: { members: number; milestones: number };
  progress: Progress;
  overdueTasks: number;
}

export interface ProjectMember {
  id: string;
  role: ProjectRole;
  createdAt: string;
  membership: { role: OrgRole; user: UserRef };
}

export interface ProjectDetail extends Project {
  milestones: { id: string; name: string; status: 'OPEN' | 'COMPLETED'; dueDate: string | null }[];
  members: ProjectMember[];
  viewer: { projectRole: ProjectRole | null; canContribute: boolean; canManage: boolean };
}

export interface Milestone {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  dueDate: string | null;
  status: 'OPEN' | 'COMPLETED';
  completedAt: string | null;
  progress: { total: number; done: number; percent: number };
}

export interface Task {
  id: string;
  key: string;
  number: number;
  projectId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  startedAt: string | null;
  completedAt: string | null;
  estimateHours: number | null;
  position: number;
  version: number;
  isOverdue: boolean;
  createdAt: string;
  updatedAt: string;
  project: { id: string; key: string; name: string };
  milestone: { id: string; name: string } | null;
  assignee: UserRef | null;
  reporter: UserRef;
  _count: { subtasks: number; comments: number; attachments: number };
  viewer?: { canEdit: boolean; canAssign: boolean; canDelete: boolean };
}

export interface Subtask {
  id: string;
  title: string;
  isCompleted: boolean;
  position: number;
  completedAt: string | null;
  assignee: { user: UserRef } | null;
}

export interface Comment {
  id: string;
  body: string;
  editedAt: string | null;
  createdAt: string;
  author: UserRef;
}

export interface Attachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  uploader: UserRef;
}

export interface ActivityEvent {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  actor: UserRef | null;
  project?: { id: string; key: string; name: string } | null;
  task?: { id: string; number: number; title: string } | null;
  projectId?: string | null;
  taskId?: string | null;
}

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreference {
  type: NotificationType;
  inApp: boolean;
  email: boolean;
}

export interface AuditEntry {
  id: string;
  organizationId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: string;
  actor: UserRef | null;
  organization?: { id: string; name: string } | null;
}

export type WorkflowCondition = { field: string; operator: string; value?: string | string[] };
export type WorkflowAction =
  | { type: 'SET_STATUS'; status: TaskStatus }
  | { type: 'SET_PRIORITY'; priority: TaskPriority }
  | { type: 'ASSIGN_USER'; userId: string }
  | { type: 'ADD_COMMENT'; body: string }
  | { type: 'NOTIFY_USERS'; target: 'assignee' | 'reporter' | 'project_managers' | 'users'; userIds?: string[]; message: string };

export interface WorkflowRule {
  id: string;
  name: string;
  description: string | null;
  trigger: WorkflowTrigger;
  conditions: WorkflowCondition[];
  actions: WorkflowAction[];
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
  project: { id: string; key: string; name: string } | null;
  createdBy: UserRef;
  _count: { executions: number };
}

export interface WorkflowExecution {
  id: string;
  eventId: string;
  taskId: string | null;
  status: 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
  result: Record<string, unknown>;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  rule: { id: string; name: string; trigger: WorkflowTrigger };
}

export interface SessionInfo {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface CalendarFeed {
  id: string;
  createdAt: string;
  url?: string;
}
