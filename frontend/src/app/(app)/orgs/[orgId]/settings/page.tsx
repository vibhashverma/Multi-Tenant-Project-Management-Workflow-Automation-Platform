'use client';

import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { TASK_PRIORITIES } from '@worksphere/shared';
import { orgService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { humanize } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { RequireOrg } from '@/components/layout/guards';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { FormError, FormField } from '@/components/forms/form-field';
import { Spinner } from '@/components/feedback/states';

const schema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters').max(120),
  timezone: z.string().min(1).max(64),
  defaultTaskPriority: z.enum(TASK_PRIORITIES),
  description: z.string().max(500),
  weekStartsOn: z.enum(['MONDAY', 'SUNDAY']),
});
const TIMEZONES = ['UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney'];

function SettingsInner() {
  const { orgId } = useOrg();
  const { reload } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['org', orgId], queryFn: () => orgService.get(orgId) });
  const form = useForm({ resolver: zodResolver(schema) });
  useEffect(() => {
    if (q.data) form.reset({ name: q.data.name, ...q.data.settings });
  }, [q.data, form]);
  const save = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => orgService.update(orgId, { name: v.name, settings: { timezone: v.timezone, defaultTaskPriority: v.defaultTaskPriority, description: v.description, weekStartsOn: v.weekStartsOn } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['org', orgId] });
      await reload();
      toast.success('Settings saved');
    },
  });
  if (!q.data) return <Spinner />;
  const e = form.formState.errors;
  return (
    <>
      <PageHeader title="Organization settings" description={`Slug: ${q.data.slug}`} />
      <Card className="max-w-2xl">
        <CardHeader title="General" description="Changes are recorded in the audit log." />
        <CardBody>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => save.mutate(v))}>
            <FormError message={save.error ? errorMessage(save.error) : null} />
            <FormField label="Organization name" error={e.name?.message} required>
              <Input {...form.register('name')} />
            </FormField>
            <FormField label="Description" error={e.description?.message}>
              <Textarea rows={2} {...form.register('description')} />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Time zone">
                <Select {...form.register('timezone')}>
                  {TIMEZONES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Default task priority" hint="Used when a task is created without one.">
                <Select {...form.register('defaultTaskPriority')}>
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {humanize(p)}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Week starts on">
                <Select {...form.register('weekStartsOn')}>
                  <option value="MONDAY">Monday</option>
                  <option value="SUNDAY">Sunday</option>
                </Select>
              </FormField>
            </div>
            <div className="flex justify-end">
              <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
                Save changes
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </>
  );
}

export default function SettingsPage() {
  return (
    <RequireOrg permission="org:update">
      <SettingsInner />
    </RequireOrg>
  );
}
