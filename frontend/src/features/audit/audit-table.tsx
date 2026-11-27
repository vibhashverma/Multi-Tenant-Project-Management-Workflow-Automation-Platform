'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ApiResult, Query } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination, SearchInput, Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';
import type { AuditEntry } from '@/types/api';

/** Shared audit table (organization audit log and platform admin view). */
export function AuditTable({ load, keyPrefix, detailHref, showOrg }: { load: (q: Query) => Promise<ApiResult<AuditEntry[]>>; keyPrefix: unknown[]; detailHref?: (a: AuditEntry) => string; showOrg?: boolean }) {
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: [...keyPrefix, 'list', search, from, page], queryFn: () => load({ search, from: from ? new Date(from).toISOString() : undefined, page, pageSize: 25 }) });
  return (
    <Card>
      <div className="flex flex-wrap gap-3 border-b border-border p-4">
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Action or actor" label="Search audit log" />
        <label className="flex items-center gap-2 text-sm text-muted">From <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="w-auto" /></label>
      </div>
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No audit entries" />}>
        {(r) => (
          <>
            <Table>
              <THead><tr><Th>When</Th><Th>Action</Th><Th>Actor</Th>{showOrg && <Th>Organization</Th>}<Th>Entity</Th><Th>IP</Th></tr></THead>
              <tbody>
                {r.data.map((a) => (
                  <Tr key={a.id}>
                    <Td className="whitespace-nowrap text-muted">{formatDateTime(a.createdAt)}</Td>
                    <Td>{detailHref ? <Link href={detailHref(a)} className="font-mono text-xs hover:underline">{a.action}</Link> : <code className="text-xs">{a.action}</code>}</Td>
                    <Td>{a.actor?.name ?? 'System'}</Td>
                    {showOrg && <Td className="text-muted">{a.organization?.name ?? 'Platform'}</Td>}
                    <Td className="text-muted">{a.entityType}</Td>
                    <Td className="font-mono text-xs text-muted">{a.ipAddress ?? '-'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination meta={r.meta} onPage={setPage} />
          </>
        )}
      </QueryState>
    </Card>
  );
}
