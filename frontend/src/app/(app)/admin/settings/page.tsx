/* eslint-disable @typescript-eslint/no-unused-vars */

'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService } from '@/services';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { formatDate, formatDateTime, humanize, timeAgo } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardBody, CardHeader, StatCard } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Pagination, SearchInput, Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';

import { useEffect } from 'react';
import type { PlatformSettings } from '@/services';
export default function AdminSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: adminService.settings });
  const [s, setS] = useState<PlatformSettings | null>(null);
  useEffect(() => { if (q.data) setS(q.data); }, [q.data]); // eslint-disable-line react-hooks/set-state-in-effect
  const save = useMutation({ mutationFn: (v: PlatformSettings) => adminService.updateSettings(v), onSuccess: (d) => { qc.setQueryData(['admin', 'settings'], d); toast.success('Platform settings saved'); }, onError: (e) => toast.error('Save failed', errorMessage(e)) });
  if (!s) return <QueryState query={q}>{() => null}</QueryState>;
  return (
    <>
      <PageHeader title="Platform settings" description="Enforced by the API; changes are audited." />
      <Card className="max-w-xl">
        <CardBody>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(s); }}>
            <Checkbox label="Allow self-service registration" checked={s.allowRegistrations} onChange={(e) => setS({ ...s, allowRegistrations: e.target.checked })} />
            <label className="block text-sm"><span className="mb-1 block font-medium">Max organizations a user may own</span><Input type="number" min={1} max={100} value={s.maxOrganizationsPerUser} onChange={(e) => setS({ ...s, maxOrganizationsPerUser: Number(e.target.value) })} className="w-32" /></label>
            <label className="block text-sm"><span className="mb-1 block font-medium">Maintenance banner</span><Input value={s.maintenanceBanner} maxLength={300} onChange={(e) => setS({ ...s, maintenanceBanner: e.target.value })} /></label>
            <Button type="submit" loading={save.isPending}>Save settings</Button>
          </form>
        </CardBody>
      </Card>
    </>
  );
}
