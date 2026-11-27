'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Plus, Workflow } from 'lucide-react';
import { workflowService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { humanize, timeAgo } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { buttonClasses, Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';
import type { WorkflowRule } from '@/types/api';

export default function WorkflowsPage() {
  const { orgId, path, can } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [deleting, setDeleting] = useState<WorkflowRule | null>(null);
  const q = useQuery({ queryKey: ['workflows', orgId], queryFn: () => workflowService.list(orgId, { pageSize: 100 }) });
  const manage = can('workflows:manage');
  const refresh = () => qc.invalidateQueries({ queryKey: ['workflows', orgId] });
  const toggle = useMutation({
    mutationFn: (r: WorkflowRule) => workflowService.update(orgId, r.id, { isEnabled: !r.isEnabled }),
    onSuccess: refresh,
    onError: (e) => toast.error('Could not update rule', errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (r: WorkflowRule) => workflowService.remove(orgId, r.id),
    onSuccess: () => {
      void refresh();
      setDeleting(null);
      toast.success('Rule deleted');
    },
  });

  return (
    <>
      <PageHeader
        title="Workflow automation"
        description="Rules react to task events and run once per event, even if a job is retried."
        actions={
          <>
            <Link href={path('/workflows/executions')} className={buttonClasses('secondary')}>
              <History className="size-4" /> Execution history
            </Link>
            {manage && (
              <Link href={path('/workflows/new')} className={buttonClasses('primary')}>
                <Plus className="size-4" /> New rule
              </Link>
            )}
          </>
        }
      />
      <Card>
        <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState icon={<Workflow className="size-5" />} title="No rules yet" description="Automate assignments, escalations and comments." />}>
          {(r) => (
            <Table>
              <THead>
                <tr>
                  <Th>Rule</Th>
                  <Th>Trigger</Th>
                  <Th>Scope</Th>
                  <Th>Runs</Th>
                  <Th>Status</Th>
                  {manage && (
                    <Th>
                      <span className="sr-only">Actions</span>
                    </Th>
                  )}
                </tr>
              </THead>
              <tbody>
                {r.data.map((rule) => (
                  <Tr key={rule.id}>
                    <Td>
                      {manage ? (
                        <Link href={path(`/workflows/${rule.id}`)} className="font-medium hover:underline">
                          {rule.name}
                        </Link>
                      ) : (
                        <span className="font-medium">{rule.name}</span>
                      )}
                      <span className="block text-xs text-muted">
                        {rule.conditions.length} condition(s) · {rule.actions.map((a) => humanize(a.type)).join(', ')} · updated {timeAgo(rule.updatedAt)}
                      </span>
                    </Td>
                    <Td>
                      <Badge tone="accent">{humanize(rule.trigger)}</Badge>
                    </Td>
                    <Td className="text-muted">{rule.project ? rule.project.key : 'All projects'}</Td>
                    <Td className="tabular-nums">{rule._count.executions}</Td>
                    <Td>
                      <Badge tone={rule.isEnabled ? 'success' : 'neutral'}>{rule.isEnabled ? 'Enabled' : 'Disabled'}</Badge>
                    </Td>
                    {manage && (
                      <Td className="text-right whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => toggle.mutate(rule)}>
                          {rule.isEnabled ? 'Disable' : 'Enable'}
                        </Button>
                        <Button variant="ghost" size="sm" className="text-danger" onClick={() => setDeleting(rule)}>
                          Delete
                        </Button>
                      </Td>
                    )}
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </QueryState>
      </Card>
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        loading={remove.isPending}
        destructive
        title="Delete rule?"
        description={`"${deleting?.name}" and its execution history will be deleted.`}
        confirmLabel="Delete"
      />
    </>
  );
}
