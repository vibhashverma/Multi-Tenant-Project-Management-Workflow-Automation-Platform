'use client';

import { useOrg } from '@/hooks/use-org';
import { PageHeader } from '@/components/layout/page-header';
import { ExecutionsTable } from '@/features/workflows/executions-table';

export default function ExecutionsPage() {
  const { path } = useOrg();
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Workflows', href: path('/workflows') }, { label: 'Executions' }]}
        title="Automation execution history"
        description="Each rule runs at most once per event. Skipped: conditions did not match. Failed: a business rule prevented the action (not retried)."
      />
      <ExecutionsTable />
    </>
  );
}
