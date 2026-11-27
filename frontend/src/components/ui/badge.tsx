import type { HTMLAttributes } from 'react';
import { ArrowDown, ArrowUp, ChevronsUp, Minus } from 'lucide-react';
import type { OrgRole, ProjectStatus, TaskPriority, TaskStatus } from '@worksphere/shared';
import { cn, humanize } from '@/lib/utils';

const tones = {
  neutral: 'bg-surface-2 text-muted border-border',
  accent: 'bg-accent-soft text-accent border-accent/20',
  success: 'bg-success-soft text-success border-success/20',
  warning: 'bg-warning-soft text-warning border-warning/20',
  danger: 'bg-danger-soft text-danger border-danger/20',
  info: 'bg-info-soft text-info border-info/20',
} as const;
export type Tone = keyof typeof tones;

export function Badge({ tone = 'neutral', className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone], className)} {...props} />;
}

const TASK_TONE: Record<TaskStatus, Tone> = { TODO: 'neutral', IN_PROGRESS: 'info', IN_REVIEW: 'accent', BLOCKED: 'danger', DONE: 'success', CANCELLED: 'neutral' };
export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <Badge tone={TASK_TONE[status]}>{humanize(status)}</Badge>;
}

const PRIORITY: Record<TaskPriority, { tone: Tone; Icon: typeof ArrowUp }> = {
  LOW: { tone: 'neutral', Icon: ArrowDown },
  MEDIUM: { tone: 'info', Icon: Minus },
  HIGH: { tone: 'warning', Icon: ArrowUp },
  URGENT: { tone: 'danger', Icon: ChevronsUp },
};
export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const { tone, Icon } = PRIORITY[priority];
  return (
    <Badge tone={tone}>
      <Icon className="size-3" aria-hidden />
      {humanize(priority)}
    </Badge>
  );
}

const PROJECT_TONE: Record<ProjectStatus, Tone> = { PLANNING: 'neutral', ACTIVE: 'info', ON_HOLD: 'warning', COMPLETED: 'success', ARCHIVED: 'neutral' };
export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return <Badge tone={PROJECT_TONE[status]}>{humanize(status)}</Badge>;
}

const ROLE_TONE: Record<OrgRole, Tone> = { OWNER: 'accent', PROJECT_MANAGER: 'info', MEMBER: 'neutral', AUDITOR: 'warning' };
export function RoleBadge({ role }: { role: OrgRole }) {
  return <Badge tone={ROLE_TONE[role]}>{humanize(role)}</Badge>;
}
