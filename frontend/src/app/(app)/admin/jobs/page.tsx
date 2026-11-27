/* eslint-disable @typescript-eslint/no-unused-vars */

'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService } from '@/services';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { formatDate, formatDateTime, humanize, timeAgo } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardBody, CardHeader, StatCard } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Pagination, SearchInput, Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';

export default function AdminJobs() {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['admin', 'jobs', status, page], queryFn: () => adminService.jobs({ status, page }) });
  const requeue = useMutation({
    mutationFn: (id: string) => adminService.requeue(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin', 'jobs'] }); toast.success('Job re-queued', 'Handlers are idempotent, so re-running is safe.'); },
    onError: (e) => toast.error('Re-queue failed', errorMessage(e)),
  });
  return (
    <>
      <PageHeader title="Background jobs" description="Failed and dead-lettered jobs, with controlled recovery." />
      <Card>
        <div className="border-b border-border p-4">
          <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-auto">
            <option value="">Failed + dead-lettered</option>
            {['DEAD_LETTERED', 'FAILED', 'REQUEUED', 'COMPLETED', 'ACTIVE'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </Select>
        </div>
        <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No jobs in this state" />}>
          {(r) => (
            <>
              <Table>
                <THead><tr><Th>Queue</Th><Th>Job</Th><Th>Status</Th><Th>Attempts</Th><Th>Last error</Th><Th>Updated</Th><Th><span className="sr-only">Actions</span></Th></tr></THead>
                <tbody>
                  {r.data.map((j) => (
                    <Tr key={j.id}>
                      <Td className="font-mono text-xs">{j.queue}</Td>
                      <Td className="font-mono text-xs">{j.name}<span className="block text-muted">{j.jobId}</span></Td>
                      <Td><Badge tone={j.status === 'DEAD_LETTERED' ? 'danger' : j.status === 'FAILED' ? 'warning' : 'neutral'}>{humanize(j.status)}</Badge></Td>
                      <Td>{j.attempts}/{j.maxAttempts}</Td>
                      <Td className="max-w-xs truncate text-xs text-muted" title={j.lastError ?? ''}>{j.lastError ?? '-'}</Td>
                      <Td className="text-muted">{formatDateTime(j.updatedAt)}</Td>
                      <Td>{['FAILED', 'DEAD_LETTERED'].includes(j.status) && <Button variant="secondary" size="sm" onClick={() => requeue.mutate(j.id)}>Re-queue</Button>}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <Pagination meta={r.meta} onPage={setPage} />
            </>
          )}
        </QueryState>
      </Card>
    </>
  );
}
