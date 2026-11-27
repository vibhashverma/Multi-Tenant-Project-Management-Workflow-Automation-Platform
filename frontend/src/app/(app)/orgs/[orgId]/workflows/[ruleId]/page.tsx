'use client';

import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { workflowService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { PageHeader } from '@/components/layout/page-header';
import { RequireOrg } from '@/components/layout/guards';
import { QueryState } from '@/components/feedback/states';
import { RuleForm } from '@/features/workflows/rule-form';
import { ExecutionsTable } from '@/features/workflows/executions-table';

export default function EditRulePage() {
  const { orgId, path } = useOrg();
  const { ruleId } = useParams<{ ruleId: string }>();
  const q = useQuery({ queryKey: ['workflows', orgId, ruleId], queryFn: () => workflowService.get(orgId, ruleId) });
  return (
    <RequireOrg permission="workflows:manage">
      <QueryState query={q}>
        {(rule) => (
          <>
            <PageHeader crumbs={[{ label: 'Workflows', href: path('/workflows') }, { label: rule.name }]} title={`Edit rule: ${rule.name}`} />
            <RuleForm rule={rule} />
            <h2 className="mt-10 mb-3 text-sm font-semibold">Recent executions</h2>
            <ExecutionsTable ruleId={rule.id} />
          </>
        )}
      </QueryState>
    </RequireOrg>
  );
}
