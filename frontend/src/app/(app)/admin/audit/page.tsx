'use client';
import { adminService } from '@/services';
import { PageHeader } from '@/components/layout/page-header';
import { AuditTable } from '@/features/audit/audit-table';

export default function AdminAudit() {
  return (
    <>
      <PageHeader title="Platform audit & activity" description="Audit trail across every organization plus platform-level actions." />
      <AuditTable load={(q) => adminService.audit(q)} keyPrefix={['admin', 'audit']} showOrg />
    </>
  );
}
