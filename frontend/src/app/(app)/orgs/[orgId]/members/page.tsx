'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal } from 'lucide-react';
import { ASSIGNABLE_ROLES, ORG_ROLES, type OrgRole } from '@worksphere/shared';
import { orgService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { formatDate, humanize, timeAgo } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { RoleBadge } from '@/components/ui/badge';
import { UserChip } from '@/components/ui/avatar';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Pagination, SearchInput, SortableTh, Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';
import type { Member } from '@/types/api';

export default function MembersPage() {
  const { orgId, role: myRole, can } = useOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [sort, setSort] = useState('name');
  const [page, setPage] = useState(1);
  const [removing, setRemoving] = useState<Member | null>(null);
  const q = useQuery({ queryKey: ['members', orgId, { search, role, sort, page }], queryFn: () => orgService.members(orgId, { search, role, sort, page }), placeholderData: (p) => p });
  const refresh = () => qc.invalidateQueries({ queryKey: ['members', orgId] });
  const change = useMutation({
    mutationFn: (v: { m: Member; role: OrgRole }) => orgService.changeRole(orgId, v.m.id, v.role),
    onSuccess: (_d, v) => (refresh(), toast.success('Role updated', `${v.m.user.name} is now ${humanize(v.role)}`)),
    onError: (e) => toast.error('Role change refused', errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (m: Member) => orgService.removeMember(orgId, m.id),
    onSuccess: () => (refresh(), setRemoving(null), toast.success('Member removed', 'Their open tasks were unassigned.')),
    onError: (e) => toast.error('Could not remove member', errorMessage(e)),
  });
  const manage = can('members:manage');
  const grantable = myRole ? ASSIGNABLE_ROLES[myRole] : [];

  return (
    <>
      <PageHeader title="Members" description="People in this organization and their roles." />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-border p-4">
          <SearchInput value={search} onChange={(v) => (setSearch(v), setPage(1))} placeholder="Search name or e-mail" label="Search members" />
          <Select aria-label="Filter by role" value={role} onChange={(e) => (setRole(e.target.value), setPage(1))} className="w-auto">
            <option value="">All roles</option>
            {ORG_ROLES.map((r) => (
              <option key={r} value={r}>
                {humanize(r)}
              </option>
            ))}
          </Select>
        </div>
        <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No members match" />}>
          {(r) => (
            <>
              <Table>
                <THead>
                  <tr>
                    <SortableTh field="name" sort={sort} onSort={setSort}>
                      Name
                    </SortableTh>
                    <SortableTh field="email" sort={sort} onSort={setSort}>
                      E-mail
                    </SortableTh>
                    <SortableTh field="role" sort={sort} onSort={setSort}>
                      Role
                    </SortableTh>
                    <Th>Last active</Th>
                    <SortableTh field="createdAt" sort={sort} onSort={setSort}>
                      Joined
                    </SortableTh>
                    {manage && (
                      <Th className="w-12">
                        <span className="sr-only">Actions</span>
                      </Th>
                    )}
                  </tr>
                </THead>
                <tbody>
                  {r.data.map((m) => {
                    const self = m.user.id === user?.id;
                    return (
                      <Tr key={m.id}>
                        <Td>
                          <UserChip user={m.user} />
                          {self && <span className="ml-2 text-xs text-muted">(you)</span>}
                        </Td>
                        <Td className="text-muted">{m.user.email}</Td>
                        <Td>
                          {manage && !self ? (
                            <Select aria-label={`Role for ${m.user.name}`} value={m.role} onChange={(e) => change.mutate({ m, role: e.target.value as OrgRole })} className="w-44">
                              {ORG_ROLES.filter((x) => grantable.includes(x) || x === m.role).map((x) => (
                                <option key={x} value={x}>
                                  {humanize(x)}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <RoleBadge role={m.role} />
                          )}
                        </Td>
                        <Td className="text-muted">{m.user.lastLoginAt ? timeAgo(m.user.lastLoginAt) : 'Never'}</Td>
                        <Td className="text-muted">{formatDate(m.createdAt)}</Td>
                        {manage && (
                          <Td>
                            {!self && (
                              <DropdownMenu
                                label={`Actions for ${m.user.name}`}
                                items={[{ label: 'Remove from organization', destructive: true, onSelect: () => setRemoving(m) }]}
                                trigger={() => (
                                  <span className="block rounded p-1.5 text-muted hover:bg-surface-2">
                                    <MoreHorizontal className="size-4" />
                                  </span>
                                )}
                              />
                            )}
                          </Td>
                        )}
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
              <Pagination meta={r.meta} onPage={setPage} />
            </>
          )}
        </QueryState>
      </Card>
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing)}
        loading={remove.isPending}
        destructive
        title={`Remove ${removing?.user.name}?`}
        description="They lose access immediately. Their open tasks become unassigned; their history and comments are kept."
        confirmLabel="Remove member"
      />
    </>
  );
}
