'use client';
import { Fragment } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { auditService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { RequireOrg } from '@/components/layout/guards';
import { Card, CardBody } from '@/components/ui/card';
import { QueryState } from '@/components/feedback/states';

export default function AuditDetailPage() {
  const { orgId, path } = useOrg();
  const { auditId } = useParams<{ auditId: string }>();
  const q = useQuery({ queryKey: ['audit', orgId, auditId], queryFn: () => auditService.get(orgId, auditId) });
  return (
    <RequireOrg permission="audit:read">
      <QueryState query={q}>
        {(a) => {
          const rows: [string, string][] = [
            ['Actor', a.actor ? a.actor.name + ' (' + (a.actor.email ?? '') + ')' : 'System'],
            ['Entity', a.entityType + ' ' + (a.entityId ?? '')],
            ['IP address', a.ipAddress ?? '-'],
            ['User agent', a.userAgent ?? '-'],
            ['Request ID', a.requestId ?? '-'],
          ];
          return (
            <>
              <PageHeader crumbs={[{ label: 'Audit log', href: path('/audit') }, { label: a.action }]} title={a.action} description={formatDateTime(a.createdAt)} />
              <Card>
                <CardBody>
                  <dl className="grid gap-3 text-sm sm:grid-cols-[10rem_1fr]">
                    {rows.map(([k, v]) => (
                      <Fragment key={k}>
                        <dt className="text-muted">{k}</dt>
                        <dd className="font-mono text-xs break-all">{v}</dd>
                      </Fragment>
                    ))}
                    <dt className="text-muted">Metadata</dt>
                    <dd><pre className="overflow-x-auto rounded bg-surface-2 p-3 text-xs">{JSON.stringify(a.metadata, null, 2)}</pre></dd>
                  </dl>
                </CardBody>
              </Card>
            </>
          );
        }}
      </QueryState>
    </RequireOrg>
  );
}
