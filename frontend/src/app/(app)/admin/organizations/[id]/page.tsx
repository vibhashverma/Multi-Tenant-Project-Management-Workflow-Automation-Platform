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

import { useParams } from 'next/navigation';
export default function AdminOrganizationDetail() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin', 'org', id], queryFn: () => adminService.organization(id) });
  const toggle = useMutation({
    mutationFn: (status: 'ACTIVE' | 'SUSPENDED') => adminService.setOrganizationStatus(id, status),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin'] }); toast.success('Organization status updated'); },
    onError: (e) => toast.error('Update failed', errorMessage(e)),
  });
  return (
    <QueryState query={q}>
      {(o) => (
        <>
          <PageHeader
            crumbs={[{ label: 'Organizations', href: '/admin/organizations' }, { label: o.name }]}
            title={o.name}
            description={o.slug + ' - created ' + formatDate(o.createdAt)}
            actions={o.status === 'ACTIVE'
              ? <Button variant="danger" onClick={() => toggle.mutate('SUSPENDED')} loading={toggle.isPending}>Suspend</Button>
              : <Button onClick={() => toggle.mutate('ACTIVE')} loading={toggle.isPending}>Reactivate</Button>}
          />
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-4">
              <StatCard label="Members" value={o._count.memberships} /><StatCard label="Teams" value={o._count.teams} />
              <StatCard label="Projects" value={o._count.projects} /><StatCard label="Tasks" value={o._count.tasks} />
            </div>
            <Card><CardHeader title="Owners" /><ul className="divide-y divide-border">{o.owners.map((u) => <li key={u.id} className="px-5 py-2.5 text-sm">{u.name} <span className="text-muted">{u.email}</span></li>)}</ul></Card>
            <Card><CardHeader title="Recent audit events" /><ul className="divide-y divide-border">{o.recentAudit.map((a) => <li key={a.id} className="flex justify-between px-5 py-2.5 text-sm"><code className="text-xs">{a.action}</code><span className="text-muted">{a.actor?.name ?? 'System'} - {timeAgo(a.createdAt)}</span></li>)}</ul></Card>
          </div>
        </>
      )}
    </QueryState>
  );
}
