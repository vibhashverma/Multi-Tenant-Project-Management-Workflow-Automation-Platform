'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { activityService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { formatDateTime, timeAgo } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/card';
import { Avatar } from '@/components/ui/avatar';
import { Pagination } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';
import type { ActivityEvent } from '@/types/api';
import { describeActivity } from './describe';

export function ActivityList({ events, showContext = true }: { events: ActivityEvent[]; showContext?: boolean }) {
  const { path } = useOrg();
  return (
    <ol className="divide-y divide-border">
      {events.map((e) => (
        <li key={e.id} className="flex gap-3 px-5 py-3">
          <Avatar name={e.actor?.name ?? 'Automation'} id={e.actor?.id ?? 'automation'} size="sm" className="mt-0.5" />
          <div className="min-w-0 flex-1 text-sm">
            <p className={e.type === 'task.update_rejected' ? 'text-warning' : undefined}>
              <span className="font-medium text-foreground">{e.actor?.name ?? 'Automation'}</span> <span className="text-muted">{describeActivity(e)}</span>
            </p>
            {showContext && e.task && e.taskId && (
              <Link href={path(`/tasks/${e.taskId}`)} className="text-xs text-accent hover:underline">
                {e.project?.key}-{e.task.number} {e.task.title}
              </Link>
            )}
            <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)} className="block text-xs text-muted">
              {timeAgo(e.createdAt)}
            </time>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ProjectActivity({ projectId, limit = 20, paginate }: { projectId: string; limit?: number; paginate?: boolean }) {
  const { orgId } = useOrg();
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['activity', orgId, projectId, page, limit], queryFn: () => activityService.list(orgId, { projectId, page, pageSize: limit }) });
  return (
    <Card>
      <CardHeader title="Activity" />
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No activity yet" />}>
        {(r) => (
          <>
            <ActivityList events={r.data} />
            {paginate && <Pagination meta={r.meta} onPage={setPage} />}
          </>
        )}
      </QueryState>
    </Card>
  );
}
