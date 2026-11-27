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

import { useAuth } from '@/providers/auth-provider';
export default function AdminUsers() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['admin', 'users', search, page], queryFn: () => adminService.users({ search, page }) });
  const update = useMutation({
    mutationFn: (v: { id: string; body: { status?: 'ACTIVE' | 'SUSPENDED'; platformRole?: 'USER' | 'PLATFORM_ADMIN' } }) => adminService.updateUser(v.id, v.body),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['admin', 'users'] }); toast.success('User updated'); },
    onError: (e) => toast.error('Update refused', errorMessage(e)),
  });
  return (
    <>
      <PageHeader title="Users" description="Suspending a user revokes all of their sessions immediately." />
      <Card>
        <div className="border-b border-border p-4"><SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} label="Search users" /></div>
        <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No users" />}>
          {(r) => (
            <>
              <Table>
                <THead><tr><Th>User</Th><Th>Platform role</Th><Th>Status</Th><Th>Orgs</Th><Th>Last login</Th><Th><span className="sr-only">Actions</span></Th></tr></THead>
                <tbody>
                  {r.data.map((u) => (
                    <Tr key={u.id}>
                      <Td><span className="font-medium">{u.name}</span><span className="block text-xs text-muted">{u.email}</span></Td>
                      <Td><Badge tone={u.platformRole === 'PLATFORM_ADMIN' ? 'accent' : 'neutral'}>{humanize(u.platformRole)}</Badge></Td>
                      <Td><Badge tone={u.status === 'ACTIVE' ? 'success' : 'danger'}>{humanize(u.status)}</Badge></Td>
                      <Td>{u._count.memberships}</Td>
                      <Td className="text-muted">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'Never'}</Td>
                      <Td className="text-right whitespace-nowrap">
                        {u.id !== user?.id && (
                          <Button variant="ghost" size="sm" onClick={() => update.mutate({ id: u.id, body: { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' } })}>
                            {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                          </Button>
                        )}
                      </Td>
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
