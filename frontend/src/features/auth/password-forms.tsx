'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import { authService } from '@/services';
import { errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormError, FormField } from '@/components/forms/form-field';
import { forgotSchema, resetSchema } from './schemas';

export function ForgotPasswordForm() {
  const [sent, setSent] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(forgotSchema), defaultValues: { email: '' } });

  if (sent) {
    return (
      <div role="status" className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto size-8 text-success" aria-hidden />
        <p className="text-sm">{sent}</p>
        <Link href="/login" className="text-sm font-medium text-accent hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={handleSubmit(async ({ email }) => {
        setServerError(null);
        try {
          setSent((await authService.forgotPassword(email)).message);
        } catch (err) {
          setServerError(errorMessage(err));
        }
      })}
    >
      <FormError message={serverError} />
      <FormField label="E-mail" error={formState.errors.email?.message} required>
        <Input type="email" autoComplete="email" autoFocus {...register('email')} />
      </FormField>
      <Button type="submit" className="w-full" loading={formState.isSubmitting}>
        Send reset link
      </Button>
      <p className="text-center text-sm">
        <Link href="/login" className="text-accent hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

export function ResetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get('token') ?? '';
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(resetSchema), defaultValues: { password: '', confirmPassword: '' } });

  if (!token) {
    return <FormError message="This reset link is missing its token. Request a new link from the sign-in page." />;
  }
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={handleSubmit(async ({ password }) => {
        setServerError(null);
        try {
          await authService.resetPassword({ token, password });
          router.replace('/login?reset=1');
        } catch (err) {
          setServerError(errorMessage(err));
        }
      })}
    >
      <FormError message={serverError} />
      <FormField label="New password" error={formState.errors.password?.message} hint="At least 10 characters with a letter and a number." required>
        <Input type="password" autoComplete="new-password" autoFocus {...register('password')} />
      </FormField>
      <FormField label="Confirm new password" error={formState.errors.confirmPassword?.message} required>
        <Input type="password" autoComplete="new-password" {...register('confirmPassword')} />
      </FormField>
      <Button type="submit" className="w-full" loading={formState.isSubmitting}>
        Update password
      </Button>
    </form>
  );
}
