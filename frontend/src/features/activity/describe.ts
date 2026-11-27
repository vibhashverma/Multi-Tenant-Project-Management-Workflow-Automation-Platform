import type { ActivityEvent } from '@/types/api';
import { humanize } from '@/lib/utils';

type Changes = Record<string, { from: unknown; to: unknown }>;

const FIELD_LABELS: Record<string, string> = { assigneeId: 'assignee', milestoneId: 'milestone', dueDate: 'due date', estimateHours: 'estimate' };

function fmt(v: unknown) {
  if (v === null || v === undefined || v === '') return 'none';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleDateString();
  if (typeof v === 'string' && /^[A-Z_]+$/.test(v)) return humanize(v);
  if (typeof v === 'string' && v.length > 40) return `${v.slice(0, 40)}…`;
  return String(v);
}

/** Human-readable sentence for an activity event (the actor name is prepended by the caller). */
export function describeActivity(e: Pick<ActivityEvent, 'type' | 'payload' | 'task'>): string {
  const p = e.payload ?? {};
  const target = e.task ? ` ${e.task.title}` : '';
  switch (e.type) {
    case 'task.created':
      return `created task ${String(p.key ?? '')}${target ? ` —${target}` : ''}`;
    case 'task.updated':
    case 'task.updated_by_automation': {
      const changes = (p.changes ?? {}) as Changes;
      const parts = Object.entries(changes).map(([k, c]) =>
        k === 'description' ? 'updated the description' : k === 'assigneeId' ? 'changed the assignee' : `changed ${FIELD_LABELS[k] ?? k} from ${fmt(c.from)} to ${fmt(c.to)}`,
      );
      const via = e.type === 'task.updated_by_automation' ? ' (automation)' : '';
      return `${parts.join(', ') || 'updated the task'}${via}${p.toVersion ? ` · v${String(p.toVersion)}` : ''}`;
    }
    case 'task.update_rejected':
      return `tried to update a stale copy (v${String(p.attemptedVersion)}; current v${String(p.currentVersion)}) — change rejected, nothing overwritten`;
    case 'task.deleted':
      return `deleted task ${String(p.key ?? '')}`;
    case 'comment.created':
      return `commented: “${String(p.excerpt ?? '')}”`;
    case 'comment.deleted':
      return 'deleted a comment';
    case 'subtask.created':
      return `added subtask “${String(p.title ?? '')}”`;
    case 'subtask.completed':
      return `completed subtask “${String(p.title ?? '')}”`;
    case 'subtask.reopened':
      return `reopened subtask “${String(p.title ?? '')}”`;
    case 'subtask.deleted':
      return 'removed a subtask';
    case 'attachment.uploaded':
      return `attached ${String(p.fileName ?? 'a file')}`;
    case 'attachment.deleted':
      return `removed attachment ${String(p.fileName ?? '')}`;
    case 'workflow.executed':
      return `ran automation “${String(p.ruleName ?? '')}”`;
    case 'webhook.calendar_rescheduled':
      return 'rescheduled via calendar integration';
    case 'project.created':
      return `created project ${String(p.name ?? '')}`;
    case 'project.updated':
      return 'updated the project';
    case 'project.member_added':
      return 'added a project member';
    case 'project.member_removed':
      return 'removed a project member';
    case 'milestone.created':
      return `created milestone ${String(p.name ?? '')}`;
    case 'milestone.completed':
      return 'completed a milestone';
    default:
      return humanize(e.type.replace('.', ' '));
  }
}
