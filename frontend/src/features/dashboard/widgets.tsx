'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FolderKanban, ListTodo, Users } from 'lucide-react';
import { activityService, analyticsService, auditService, orgService, projectService, taskService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { formatDate, timeAgo } from '@/lib/utils';
import { Card, CardHeader, ProgressBar, StatCard } from '@/components/ui/card';
import { Badge, PriorityBadge, ProjectStatusBadge, TaskStatusBadge } from '@/components/ui/badge';
import { UserChip } from '@/components/ui/avatar';
import { EmptyState, QueryState, Skeleton } from '@/components/feedback/states';
import { describeActivity } from '@/features/activity/describe';

export function OrgStats() {
  const { orgId } = useOrg();
  const q = useQuery({ queryKey: ['org', orgId], queryFn: () => orgService.get(orgId) });
  if (!q.data) return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  const s = q.data.stats;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard label="Members" value={s.members} icon={<Users className="size-4" />} />
      <StatCard label="Active projects" value={s.projects} icon={<FolderKanban className="size-4" />} />
      <StatCard label="Open tasks" value={s.openTasks} icon={<ListTodo className="size-4" />} />
      <StatCard label="Overdue tasks" value={s.overdueTasks} tone={s.overdueTasks ? 'danger' : 'success'} icon={s.overdueTasks ? <AlertTriangle className="size-4" /> : <CheckCircle2 className="size-4" />} />
    </div>
  );
}

export function ProjectsPanel({ title = 'Projects' }: { title?: string }) {
  const { orgId, path } = useOrg();
  const q = useQuery({ queryKey: ['projects', orgId, 'dashboard'], queryFn: () => projectService.list(orgId, { pageSize: 6, sort: '-createdAt' }) });
  return (
    <Card>
      <CardHeader title={title} actions={<Link href={path('/projects')} className="text-sm text-accent hover:underline">View all</Link>} />
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No projects yet" />}>
        {(r) => (
          <ul className="divide-y divide-border">
            {r.data.map((p) => (
              <li key={p.id}>
                <Link href={path(`/projects/${p.id}`)} className="block px-5 py-3 hover:bg-surface-2/50">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-sm font-medium">
                      <span className="mr-1.5 font-mono text-xs text-muted">{p.key}</span>
                      {p.name}
                    </span>
                    <ProjectStatusBadge status={p.status} />
                  </div>
                  <ProgressBar value={p.progress.percent} className="mt-2" label={`${p.name} progress`} />
                  {p.overdueTasks > 0 && <p className="mt-1 text-xs text-danger">{p.overdueTasks} overdue</p>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

export function MyTasksPanel() {
  const { orgId, path } = useOrg();
  const q = useQuery({
    queryKey: ['tasks', orgId, 'mine-open'],
    queryFn: () => taskService.list(orgId, { assigneeId: 'me', status: 'TODO,IN_PROGRESS,IN_REVIEW,BLOCKED', sort: 'dueDate', pageSize: 8 }),
  });
  return (
    <Card>
      <CardHeader title="My open tasks" description="Sorted by due date" actions={<Link href={path('/my-tasks')} className="text-sm text-accent hover:underline">View all</Link>} />
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="You're all caught up" description="No open tasks are assigned to you." />}>
        {(r) => (
          <ul className="divide-y divide-border">
            {r.data.map((t) => (
              <li key={t.id}>
                <Link href={path(`/tasks/${t.id}`)} className="flex flex-wrap items-center gap-2 px-5 py-3 hover:bg-surface-2/50">
                  <span className="font-mono text-xs text-muted">{t.key}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                  <PriorityBadge priority={t.priority} />
                  <TaskStatusBadge status={t.status} />
                  <span className={`text-xs ${t.isOverdue ? 'font-medium text-danger' : 'text-muted'}`}>{t.dueDate ? formatDate(t.dueDate) : 'No due date'}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

export function OverduePanel() {
  const { orgId, path } = useOrg();
  const q = useQuery({ queryKey: ['tasks', orgId, 'overdue'], queryFn: () => taskService.list(orgId, { overdue: true, sort: 'dueDate', pageSize: 6 }) });
  return (
    <Card>
      <CardHeader title="Overdue work" />
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState icon={<CheckCircle2 className="size-5" />} title="Nothing overdue" />}>
        {(r) => (
          <ul className="divide-y divide-border">
            {r.data.map((t) => (
              <li key={t.id}>
                <Link href={path(`/tasks/${t.id}`)} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2/50">
                  <span className="font-mono text-xs text-muted">{t.key}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                  <UserChip user={t.assignee} />
                  <span className="text-xs font-medium text-danger">{formatDate(t.dueDate)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

interface Health {
  projects: { projectId: string; key: string; name: string; healthScore: number | null; health: string; reasons: string[] }[];
}
const HEALTH_TONE = { ON_TRACK: 'success', AT_RISK: 'warning', OFF_TRACK: 'danger', NO_DATA: 'neutral' } as const;

export function HealthPanel() {
  const { orgId, path } = useOrg();
  const q = useQuery({ queryKey: ['analytics', orgId, 'project-health'], queryFn: () => analyticsService.get<Health>(orgId, 'project-health') });
  return (
    <Card>
      <CardHeader title="Project health" description="Computed by the analytics service" actions={<Link href={path('/analytics')} className="text-sm text-accent hover:underline">Analytics</Link>} />
      <QueryState query={q} isEmpty={(d) => d.projects.length === 0} empty={<EmptyState title="No projects to analyse" />}>
        {(d) => (
          <ul className="divide-y divide-border">
            {d.projects.slice(0, 6).map((p) => (
              <li key={p.projectId} className="flex items-center gap-3 px-5 py-3">
                <span className="w-10 text-right text-lg font-semibold tabular-nums">{p.healthScore ?? '—'}</span>
                <span className="min-w-0 flex-1">
                  <Link href={path(`/projects/${p.projectId}`)} className="block truncate text-sm font-medium hover:underline">
                    {p.name}
                  </Link>
                  <span className="block truncate text-xs text-muted">{p.reasons.join(' · ') || 'No issues detected'}</span>
                </span>
                <Badge tone={HEALTH_TONE[p.health as keyof typeof HEALTH_TONE] ?? 'neutral'}>{p.health.replace('_', ' ').toLowerCase()}</Badge>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

export function ActivityPanel({ limit = 8 }: { limit?: number }) {
  const { orgId, path, can } = useOrg();
  const q = useQuery({ queryKey: ['activity', orgId, 'recent', limit], queryFn: () => activityService.list(orgId, { pageSize: limit }), enabled: can('activity:read') });
  return (
    <Card>
      <CardHeader title="Recent activity" actions={<Link href={path('/activity')} className="text-sm text-accent hover:underline">View all</Link>} />
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No activity yet" />}>
        {(r) => (
          <ul className="divide-y divide-border">
            {r.data.map((e) => (
              <li key={e.id} className="px-5 py-2.5 text-sm">
                <span className="font-medium">{e.actor?.name ?? 'Automation'}</span> <span className="text-muted">{describeActivity(e)}</span>
                <span className="block text-xs text-muted">{timeAgo(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

export function AuditPanel() {
  const { orgId, path } = useOrg();
  const q = useQuery({ queryKey: ['audit', orgId, 'recent'], queryFn: () => auditService.list(orgId, { pageSize: 8 }) });
  return (
    <Card>
      <CardHeader title="Latest audit events" actions={<Link href={path('/audit')} className="text-sm text-accent hover:underline">Audit log</Link>} />
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No audit events" />}>
        {(r) => (
          <ul className="divide-y divide-border">
            {r.data.map((a) => (
              <li key={a.id}>
                <Link href={path(`/audit/${a.id}`)} className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-surface-2/50">
                  <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs">{a.action}</code>
                  <span className="min-w-0 flex-1 truncate text-muted">{a.actor?.name ?? 'System'}</span>
                  <span className="text-xs text-muted">{timeAgo(a.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}
