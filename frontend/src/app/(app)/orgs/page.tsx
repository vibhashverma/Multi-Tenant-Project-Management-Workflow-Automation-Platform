'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, ChevronRight, LogOut, Plus, Shield } from 'lucide-react';
import { useAuth } from '@/providers/auth-provider';
import { orgService } from '@/services';
import { errorMessage } from '@/lib/api';
import { Button, buttonClasses } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RoleBadge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { FormError, FormField } from '@/components/forms/form-field';
import { EmptyState } from '@/components/feedback/states';

const schema = z.object({ name: z.string().trim().min(2, 'Use at least 2 characters').max(120) });

/** Organization picker: lists memberships and lets any user create a new organization. */
export default function OrganizationsPage() {
  const { user, reload, logout } = useAuth();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '' } });
  const create = useMutation({
    mutationFn: (name: string) => orgService.create(name),
    onSuccess: async (org) => {
      await reload();
      router.push(`/orgs/${org.id}`);
    },
  });
  const memberships = user?.memberships ?? [];

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Your organizations</h1>
          <p className="mt-1 text-sm text-muted">Signed in as {user?.email}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={async () => (await logout(), router.replace('/login'))}>
          <LogOut className="size-4" /> Sign out
        </Button>
      </div>

      {user?.platformRole === 'PLATFORM_ADMIN' && (
        <Link href="/admin" className="mb-4 flex items-center gap-3 rounded-xl border border-accent/30 bg-accent-soft p-4 text-sm font-medium text-accent">
          <Shield className="size-5" aria-hidden /> Open platform administration <ChevronRight className="ml-auto size-4" aria-hidden />
        </Link>
      )}

      <Card>
        {memberships.length === 0 ? (
          <EmptyState icon={<Building2 className="size-5" />} title="No organizations yet" description="Create one below, or accept an invitation from an organization owner." />
        ) : (
          <ul className="divide-y divide-border">
            {memberships.map((m) => (
              <li key={m.organization.id}>
                <Link href={`/orgs/${m.organization.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-surface-2">
                  <span className="grid size-9 place-items-center rounded-lg bg-surface-2 font-semibold text-muted">{m.organization.name[0]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{m.organization.name}</span>
                    <span className="block text-xs text-muted">{m.organization.slug}</span>
                  </span>
                  <RoleBadge role={m.role} />
                  <ChevronRight className="size-4 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-6">
        {creating ? (
          <Card className="p-5">
            <form noValidate onSubmit={form.handleSubmit((v) => create.mutate(v.name))} className="space-y-4">
              <FormError message={create.error ? errorMessage(create.error) : null} />
              <FormField label="Organization name" error={form.formState.errors.name?.message} required>
                <Input autoFocus {...form.register('name')} />
              </FormField>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setCreating(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={create.isPending}>
                  Create organization
                </Button>
              </div>
            </form>
          </Card>
        ) : (
          <button type="button" onClick={() => setCreating(true)} className={buttonClasses('secondary', 'md', 'w-full')}>
            <Plus className="size-4" /> Create organization
          </button>
        )}
      </div>
    </div>
  );
}
