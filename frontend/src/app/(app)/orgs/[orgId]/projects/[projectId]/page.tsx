'use client';

import Link from 'next/link';
import { TASK_STATUSES } from '@worksphere/shared';
import { useOrg } from '@/hooks/use-org';
import { useProject } from '@/features/projects/use-project';
import { formatDate, humanize } from '@/lib/utils';
import { Card, CardBody, CardHeader, ProgressBar, StatCard } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { UserChip } from '@/components/ui/avatar';
import { ProjectActivity } from '@/features/activity/activity-feed';

export default function ProjectOverviewPage() {
  const { path } = useOrg();
  const { project } = useProject();
  if (!project) return null;
  const by = project.progress.byStatus;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Progress" value={`${project.progress.percent}%`} hint={`${project.progress.done} of ${project.progress.total} tasks done`} />
        <StatCard label="Overdue" value={project.overdueTasks} tone={project.overdueTasks ? 'danger' : 'success'} />
        <StatCard label="Blocked" value={by.BLOCKED ?? 0} tone={by.BLOCKED ? 'warning' : 'default'} />
        <StatCard label="Due date" value={<span className="text-lg">{formatDate(project.dueDate)}</span>} hint={project.startDate ? `Started ${formatDate(project.startDate)}` : undefined} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Tasks by status" />
          <CardBody className="space-y-3">
            {TASK_STATUSES.map((s) => (
              <div key={s} className="flex items-center gap-3 text-sm">
                <span className="w-28 text-muted">{humanize(s)}</span>
                <ProgressBar value={project.progress.total ? ((by[s] ?? 0) / project.progress.total) * 100 : 0} className="flex-1" label={`${humanize(s)} share`} />
                <span className="w-8 text-right tabular-nums">{by[s] ?? 0}</span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Milestones" actions={<Link href={path(`/projects/${project.id}/milestones`)} className="text-sm text-accent hover:underline">Manage</Link>} />
          <ul className="divide-y divide-border">
            {project.milestones.length === 0 && <li className="px-5 py-4 text-sm text-muted">No milestones yet.</li>}
            {project.milestones.map((m) => (
              <li key={m.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <span>{m.name}</span>
                <span className="flex items-center gap-2 text-xs text-muted">
                  {formatDate(m.dueDate)} <Badge tone={m.status === 'COMPLETED' ? 'success' : 'neutral'}>{humanize(m.status)}</Badge>
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Team" description={project.team?.name ?? 'No team linked'} />
          <ul className="divide-y divide-border">
            {project.members.map((m) => (
              <li key={m.id} className="flex items-center justify-between px-5 py-2.5">
                <UserChip user={m.membership.user} />
                <Badge>{humanize(m.role)}</Badge>
              </li>
            ))}
          </ul>
        </Card>
        <div className="lg:col-span-2">
          <ProjectActivity projectId={project.id} limit={10} />
        </div>
      </div>
    </div>
  );
}
