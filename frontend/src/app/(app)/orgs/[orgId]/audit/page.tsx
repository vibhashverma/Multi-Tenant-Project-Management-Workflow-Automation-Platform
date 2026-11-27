'use client';
import { auditService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { PageHeader } from '@/components/layout/page-header';
import { RequireOrg } from '@/components/layout/guards';
import { AuditTable } from '@/features/audit/audit-table';

export default function AuditPage() {
  const { orgId, path } = useOrg();
  return (
    <RequireOrg permission="audit:read">
      <PageHeader title="Audit log" description="Append-only record of security-relevant actions. Entries cannot be modified or deleted." />
      <AuditTable load={(q) => auditService.list(orgId, q)} keyPrefix={['audit', orgId]} detailHref={(a) => path('/audit/' + a.id)} />
    </RequireOrg>
  );
}
