'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { workflowService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { formatDateTime, humanize } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/input';
import { Pagination, Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';

const TONE = { SUCCEEDED: 'success', FAILED: 'danger', SKIPPED: 'neutral' } as const;

export function ExecutionsTable({ ruleId }: { ruleId?: string }) {
  const { orgId, path } = useOrg();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['workflows', orgId, 'executions', ruleId, status, page], queryFn: () => workflowService.executions(orgId, { ruleId, status, page }) });
  return (
    <Card>
      <div className="border-b border-border p-4">
        <Select aria-label="Filter by outcome" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} className="w-auto">
          <option value="">All outcomes</option>
          <option value="SUCCEEDED">Succeeded</option>
          <option value="SKIPPED">Skipped</option>
          <option value="FAILED">Failed</option>
        </Select>
      </div>
      <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState title="No executions yet" />}>
        {(r) => (
          <>
            <Table>
              <THead>
                <tr>
                  <Th>When</Th>
                  <Th>Rule</Th>
                  <Th>Outcome</Th>
                  <Th>Details</Th>
                  <Th>Task</Th>
                </tr>
              </THead>
              <tbody>
                {r.data.map((e) => (
                  <Tr key={e.id}>
                    <Td className="whitespace-nowrap text-muted">{formatDateTime(e.startedAt)}</Td>
                    <Td>
                      {e.rule.name}
                      <span className="block text-xs text-muted">{humanize(e.rule.trigger)}</span>
                    </Td>
                    <Td>
                      <Badge tone={TONE[e.status]}>{humanize(e.status)}</Badge>
                    </Td>
                    <Td className="max-w-sm text-xs text-muted">
                      {e.error ?? (Array.isArray(e.result.applied) ? `Applied: ${(e.result.applied as string[]).join(', ')}` : String(e.result.reason ?? '').replace(/_/g, ' '))}
                    </Td>
                    <Td>
                      {e.taskId && (
                        <Link href={path(`/tasks/${e.taskId}`)} className="text-sm text-accent hover:underline">
                          Open task
                        </Link>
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
  );
}
