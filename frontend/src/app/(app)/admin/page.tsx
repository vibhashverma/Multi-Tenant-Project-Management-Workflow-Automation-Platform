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

export default function AdminOverview() {
  const q = useQuery({ queryKey: ['admin', 'overview'], queryFn: adminService.overview });
  const queues = useQuery({ queryKey: ['admin', 'queues'], queryFn: adminService.queues, refetchInterval: 15000 });
  return (
    <>
      <PageHeader title="Platform overview" description="Live statistics across all organizations." />
      <QueryState query={q}>
        {(o) => (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Organizations" value={o.organizations} hint={o.suspendedOrganizations + ' suspended'} />
              <StatCard label="Users" value={o.users} hint={o.activeUsers30d + ' active in 30 days'} />
              <StatCard label="Projects" value={o.projects} hint={o.openTasks + ' open of ' + o.tasks + ' tasks'} />
              <StatCard label="Failed jobs" value={o.failedJobs} tone={o.failedJobs ? 'danger' : 'success'} />
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title="Sign-ups (14 days)" />
                <CardBody>
                  {o.signupsLast14Days.length === 0 ? <p className="text-sm text-muted">No sign-ups.</p> : (
                    <ul className="space-y-1 text-sm">{o.signupsLast14Days.map((s) => <li key={s.day} className="flex justify-between"><span className="text-muted">{s.day}</span><span>{s.count}</span></li>)}</ul>
                  )}
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Background queues" description="Refreshes every 15 s" />
                <QueryState query={queues}>
                  {(qs) => (
                    <Table>
                      <THead><tr><Th>Queue</Th><Th>Waiting</Th><Th>Active</Th><Th>Delayed</Th><Th>Failed</Th></tr></THead>
                      <tbody>{qs.map((x) => <Tr key={x.queue}><Td className="font-mono text-xs">{x.queue}</Td>{x.error ? <Td colSpan={4} className="text-danger">{x.error}</Td> : <><Td>{x.waiting}</Td><Td>{x.active}</Td><Td>{x.delayed}</Td><Td>{x.failed}</Td></>}</Tr>)}</tbody>
                    </Table>
                  )}
                </QueryState>
              </Card>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}
