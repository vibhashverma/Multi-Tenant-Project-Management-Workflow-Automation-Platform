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

export default function AdminOrganizations() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['admin', 'orgs', search, status, page], queryFn: () => adminService.organizations({ search, status, page }) });
  return (
    <>
      <PageHeader title="Organizations" />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-border p-4">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} label="Search organizations" />
          <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-auto"><option value="">All</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option></Select>
        </div>
        <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No organizations" />}>
          {(r) => (
            <>
              <Table>
                <THead><tr><Th>Name</Th><Th>Status</Th><Th>Members</Th><Th>Projects</Th><Th>Tasks</Th><Th>Created</Th></tr></THead>
                <tbody>
                  {r.data.map((o) => (
                    <Tr key={o.id}>
                      <Td><Link href={'/admin/organizations/' + o.id} className="font-medium hover:underline">{o.name}</Link><span className="block text-xs text-muted">{o.slug}</span></Td>
                      <Td><Badge tone={o.status === 'ACTIVE' ? 'success' : 'danger'}>{humanize(o.status)}</Badge></Td>
                      <Td>{o._count.memberships}</Td><Td>{o._count.projects}</Td><Td>{o._count.tasks}</Td>
                      <Td className="text-muted">{formatDate(o.createdAt)}</Td>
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
