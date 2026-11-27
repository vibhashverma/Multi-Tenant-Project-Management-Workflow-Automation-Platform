'use client';

import { useOrg } from '@/hooks/use-org';
import { PageHeader } from '@/components/layout/page-header';
import { RequireOrg } from '@/components/layout/guards';
import { RuleForm } from '@/features/workflows/rule-form';

export default function NewRulePage() {
  const { path } = useOrg();
  return (
    <RequireOrg permission="workflows:manage">
      <PageHeader crumbs={[{ label: 'Workflows', href: path('/workflows') }, { label: 'New rule' }]} title="New workflow rule" />
      <RuleForm />
    </RequireOrg>
  );
}
