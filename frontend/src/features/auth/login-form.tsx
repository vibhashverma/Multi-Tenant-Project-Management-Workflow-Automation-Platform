'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/providers/auth-provider';
import { errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormError, FormField } from '@/components/forms/form-field';
import { loginSchema, safeNext, type LoginValues } from './schemas';

export function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  const onSubmit = handleSubmit(async (v) => {
    setServerError(null);
    try {
      const me = await login(v.email, v.password);
      const fallback = me.memberships.length === 1 ? `/orgs/${me.memberships[0]!.organization.id}` : me.platformRole === 'PLATFORM_ADMIN' && me.memberships.length === 0 ? '/admin' : '/orgs';
      router.replace(safeNext(params.get('next'), fallback));
    } catch (err) {
      setServerError(errorMessage(err));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4" aria-describedby={serverError ? 'login-error' : undefined}>
      <div id="login-error">
        <FormError message={serverError} />
      </div>
      <FormField label="E-mail" error={formState.errors.email?.message} required>
        <Input type="email" autoComplete="email" autoFocus {...register('email')} />
      </FormField>
      <FormField label="Password" error={formState.errors.password?.message} required>
        <Input type="password" autoComplete="current-password" {...register('password')} />
      </FormField>
      <div className="flex justify-end">
        <Link href="/forgot-password" className="text-sm text-accent hover:underline">
          Forgot password?
        </Link>
      </div>
      <Button type="submit" className="w-full" loading={formState.isSubmitting}>
        Sign in
      </Button>
      <p className="text-center text-sm text-muted">
        New to WorkSphere?{' '}
        <Link href="/register" className="font-medium text-accent hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}
