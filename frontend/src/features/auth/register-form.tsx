'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/providers/auth-provider';
import { errorMessage, fieldErrors } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormError, FormField } from '@/components/forms/form-field';
import { registerSchema, type RegisterValues } from './schemas';

export function RegisterForm() {
  const { register: signUp } = useAuth();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState, setError } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', confirmPassword: '', organizationName: '' },
  });

  const onSubmit = handleSubmit(async (v) => {
    setServerError(null);
    try {
      const me = await signUp({ name: v.name, email: v.email, password: v.password, organizationName: v.organizationName || undefined });
      const org = me.memberships[0]?.organization;
      router.replace(org ? `/orgs/${org.id}` : '/orgs');
    } catch (err) {
      const fields = fieldErrors(err);
      for (const [path, message] of Object.entries(fields)) setError(path as keyof RegisterValues, { message });
      if (!Object.keys(fields).length) setServerError(errorMessage(err));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormError message={serverError} />
      <FormField label="Full name" error={formState.errors.name?.message} required>
        <Input autoComplete="name" autoFocus {...register('name')} />
      </FormField>
      <FormField label="Work e-mail" error={formState.errors.email?.message} required>
        <Input type="email" autoComplete="email" {...register('email')} />
      </FormField>
      <FormField label="Password" error={formState.errors.password?.message} hint="At least 10 characters with a letter and a number." required>
        <Input type="password" autoComplete="new-password" {...register('password')} />
      </FormField>
      <FormField label="Confirm password" error={formState.errors.confirmPassword?.message} required>
        <Input type="password" autoComplete="new-password" {...register('confirmPassword')} />
      </FormField>
      <FormField label="Organization name" error={formState.errors.organizationName?.message} hint="Optional — you'll become its owner. You can also join one by invitation.">
        <Input autoComplete="organization" {...register('organizationName')} />
      </FormField>
      <Button type="submit" className="w-full" loading={formState.isSubmitting}>
        Create account
      </Button>
      <p className="text-center text-sm text-muted">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
