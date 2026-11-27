'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Settings } from 'lucide-react';
import { notificationService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { timeAgo } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { Card } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/input';
import { Pagination } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';

export default function NotificationsPage() {
  const { orgId, path } = useOrg();
  const qc = useQueryClient();
  const [unread, setUnread] = useState(false);
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['notifications', orgId, unread, page], queryFn: () => notificationService.list(orgId, { unread: unread || undefined, page }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications', orgId] });
  const read = useMutation({ mutationFn: (id: string) => notificationService.markRead(orgId, id), onSuccess: refresh });
  const all = useMutation({ mutationFn: () => notificationService.markAllRead(orgId), onSuccess: refresh });
  return (
    <>
      <PageHeader
        title="Notifications"
        description={q.data?.meta?.unread !== undefined ? q.data.meta.unread + ' unread' : undefined}
        actions={
          <>
            <Link href={path('/notifications/preferences')} className={buttonClasses('secondary')}>
              <Settings className="size-4" /> Preferences
            </Link>
            <Button onClick={() => all.mutate()} loading={all.isPending}>Mark all read</Button>
          </>
        }
      />
      <Card>
        <div className="border-b border-border p-4">
          <Checkbox label="Unread only" checked={unread} onChange={(e) => { setUnread(e.target.checked); setPage(1); }} />
        </div>
        <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState icon={<Bell className="size-5" />} title="No notifications" />}>
          {(r) => (
            <>
              <ul className="divide-y divide-border">
                {r.data.map((n) => (
                  <li key={n.id} className={'flex items-start gap-3 px-5 py-3 ' + (n.readAt ? '' : 'bg-accent-soft/40')} data-testid="notification">
                    {!n.readAt && <span className="mt-1.5 size-2 rounded-full bg-accent" aria-label="Unread" />}
                    <div className="min-w-0 flex-1">
                      {n.link ? (
                        <Link href={n.link} onClick={() => !n.readAt && read.mutate(n.id)} className="text-sm font-medium hover:underline">{n.title}</Link>
                      ) : (
                        <p className="text-sm font-medium">{n.title}</p>
                      )}
                      {n.body && <p className="text-sm text-muted">{n.body}</p>}
                      <p className="text-xs text-muted">{timeAgo(n.createdAt)}</p>
                    </div>
                    {!n.readAt && <Button variant="ghost" size="sm" onClick={() => read.mutate(n.id)}>Mark read</Button>}
                  </li>
                ))}
              </ul>
              <Pagination meta={r.meta} onPage={setPage} />
            </>
          )}
        </QueryState>
      </Card>
    </>
  );
}
