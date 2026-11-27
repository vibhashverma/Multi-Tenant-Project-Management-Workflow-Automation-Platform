'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { activityService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { PageHeader } from '@/components/layout/page-header';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Pagination } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';
import { ActivityList } from '@/features/activity/activity-feed';

export default function ActivityPage() {
  const { orgId } = useOrg();
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['activity', orgId, 'all', type, page], queryFn: () => activityService.list(orgId, { type, page, pageSize: 30 }) });
  return (
    <>
      <PageHeader title="Activity" description="Timeline of changes across projects you can see." />
      <Card>
        <div className="border-b border-border p-4">
          <Select aria-label="Filter by type" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} className="w-auto">
            <option value="">All activity</option>
            <option value="task">Tasks</option>
            <option value="comment">Comments</option>
            <option value="project">Projects</option>
            <option value="workflow">Automation</option>
            <option value="attachment">Attachments</option>
          </Select>
        </div>
        <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No activity" />}>
          {(r) => (<><ActivityList events={r.data} /><Pagination meta={r.meta} onPage={setPage} /></>)}
        </QueryState>
      </Card>
    </>
  );
}
