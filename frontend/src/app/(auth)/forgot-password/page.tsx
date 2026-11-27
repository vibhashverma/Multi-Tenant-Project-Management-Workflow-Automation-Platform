import type { Metadata } from 'next';
import { ForgotPasswordForm } from '@/features/auth/password-forms';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">Reset your password</h1>
      <p className="mt-1 mb-6 text-sm text-muted">We&apos;ll e-mail you a link that is valid for one hour.</p>
      <ForgotPasswordForm />
    </>
  );
}
