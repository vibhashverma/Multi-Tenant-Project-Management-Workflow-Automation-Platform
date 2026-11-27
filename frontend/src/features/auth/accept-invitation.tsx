'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { invitationService } from '@/services';
import { errorMessage } from '@/lib/api';
import { humanize } from '@/lib/utils';
import { useAuth } from '@/providers/auth-provider';
import { Button, buttonClasses } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormError, FormField } from '@/components/forms/form-field';
import { ErrorState, Spinner } from '@/components/feedback/states';
import { acceptSchema } from './schemas';

export function AcceptInvitation({ token }: { token: string }) {
  const { status, user, adoptToken, reload } = useAuth();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = useQuery({ queryKey: ['invitation', token], queryFn: () => invitationService.preview(token), retry: false });
  const form = useForm({ resolver: zodResolver(acceptSchema), defaultValues: { name: '', password: '' } });

  if (preview.isPending || status === 'loading') return <Spinner />;
  if (preview.isError) return <ErrorState error={preview.error} title="Invitation not found" />;
  const inv = preview.data;

  const finish = async (organizationId: string) => {
    await reload();
    router.replace(`/orgs/${organizationId}`);
  };
  const acceptSignedIn = async () => {
    setBusy(true);
    setServerError(null);
    try {
      const r = await invitationService.accept(token, {});
      await finish(r.organizationId);
    } catch (err) {
      setServerError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <div className="mb-6">
      <h1 className="text-xl font-semibold">Join {inv.organizationName}</h1>
      <p className="mt-1 text-sm text-muted">
        {inv.inviterName} invited <strong className="text-foreground">{inv.email}</strong> to join as <strong className="text-foreground">{humanize(inv.role)}</strong>.
      </p>
    </div>
  );

  if (inv.status !== 'PENDING' || new Date(inv.expiresAt) < new Date()) {
    return (
      <>
        {header}
        <FormError message={`This invitation is no longer valid (${humanize(inv.status === 'PENDING' ? 'EXPIRED' : inv.status)}). Ask for a new invitation.`} />
      </>
    );
  }

  if (status === 'authenticated') {
    const matches = user?.email === inv.email;
    return (
      <>
        {header}
        <FormError message={serverError} />
        {matches ? (
          <Button className="w-full" onClick={acceptSignedIn} loading={busy}>
            Accept invitation
          </Button>
        ) : (
          <FormError message={`You are signed in as ${user?.email}. Sign out and sign in as ${inv.email} to accept.`} />
        )}
      </>
    );
  }

  if (inv.accountExists) {
    return (
      <>
        {header}
        <p className="mb-4 text-sm text-muted">You already have a WorkSphere account. Sign in to accept.</p>
        <Link href={`/login?next=${encodeURIComponent(`/invitations/${token}`)}`} className={buttonClasses('primary', 'md', 'w-full')}>
          Sign in to accept
        </Link>
      </>
    );
  }

  return (
    <>
      {header}
      <form
        noValidate
        className="space-y-4"
        onSubmit={form.handleSubmit(async (v) => {
          setServerError(null);
          try {
            const r = await invitationService.accept(token, v);
            if (r.accessToken) await adoptToken(r.accessToken);
            await finish(r.organizationId);
          } catch (err) {
            setServerError(errorMessage(err));
          }
        })}
      >
        <FormError message={serverError} />
        <FormField label="E-mail">
          <Input value={inv.email} readOnly disabled />
        </FormField>
        <FormField label="Full name" error={form.formState.errors.name?.message} required>
          <Input autoComplete="name" autoFocus {...form.register('name')} />
        </FormField>
        <FormField label="Choose a password" error={form.formState.errors.password?.message} hint="At least 10 characters with a letter and a number." required>
          <Input type="password" autoComplete="new-password" {...form.register('password')} />
        </FormField>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          Create account & join
        </Button>
      </form>
    </>
  );
}
