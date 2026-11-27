'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { calendarService, notificationService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useToast } from '@/providers/toast-provider';
import { humanize } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, Td, Th, THead, Tr } from '@/components/data/table';
import { QueryState } from '@/components/feedback/states';
import type { NotificationPreference } from '@/types/api';

export default function PreferencesPage() {
  const { orgId, path } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [feedUrl, setFeedUrl] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['notifications', orgId, 'prefs'], queryFn: () => notificationService.preferences(orgId) });
  const save = useMutation({
    mutationFn: (p: NotificationPreference) => notificationService.updatePreferences(orgId, [p]),
    onSuccess: (d) => { qc.setQueryData(['notifications', orgId, 'prefs'], d); toast.success('Preferences saved'); },
  });
  const feed = useMutation({ mutationFn: () => calendarService.create(orgId), onSuccess: (f) => setFeedUrl(f.url ?? null) });
  return (
    <>
      <PageHeader crumbs={[{ label: 'Notifications', href: path('/notifications') }, { label: 'Preferences' }]} title="Notification preferences" />
      <Card className="mb-6">
        <QueryState query={q}>
          {(prefs) => (
            <Table>
              <THead><tr><Th>Type</Th><Th>In-app</Th><Th>E-mail</Th></tr></THead>
              <tbody>
                {prefs.map((p) => (
                  <Tr key={p.type}>
                    <Td>{humanize(p.type)}</Td>
                    <Td><input type="checkbox" className="size-4" aria-label={'In-app ' + humanize(p.type)} checked={p.inApp} onChange={(e) => save.mutate({ ...p, inApp: e.target.checked })} /></Td>
                    <Td><input type="checkbox" className="size-4" aria-label={'E-mail ' + humanize(p.type)} checked={p.email} onChange={(e) => save.mutate({ ...p, email: e.target.checked })} /></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </QueryState>
      </Card>
      <Card>
        <CardHeader title="Calendar subscription" description="Private iCalendar feed of your assigned tasks with due dates (Google, Outlook, Apple)." />
        <CardBody className="space-y-3">
          <Button onClick={() => feed.mutate()} loading={feed.isPending}>Create feed URL</Button>
          {feedUrl && <Input readOnly value={feedUrl} aria-label="Calendar feed URL" onFocus={(e) => e.target.select()} />}
          {feedUrl && <p className="text-xs text-muted">Shown once. Treat it like a password.</p>}
        </CardBody>
      </Card>
    </>
  );
}
