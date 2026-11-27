import { z } from 'zod';

/**
 * Client-side validation mirrors the API rules for immediate feedback. It is a
 * UX convenience only: the API validates every request independently.
 */
export const emailField = z.string().trim().min(1, 'E-mail is required').email('Enter a valid e-mail address');
export const passwordField = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Include at least one letter and one number');

export const loginSchema = z.object({ email: emailField, password: z.string().min(1, 'Password is required') });

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter your full name'),
    email: emailField,
    password: passwordField,
    confirmPassword: z.string(),
    organizationName: z.string().trim().max(120).optional().or(z.literal('')),
  })
  .refine((v) => v.password === v.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] })
  .refine((v) => !v.organizationName || v.organizationName.length >= 2, { message: 'Use at least 2 characters', path: ['organizationName'] });

export const forgotSchema = z.object({ email: emailField });

export const resetSchema = z
  .object({ password: passwordField, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });

export const acceptSchema = z.object({ name: z.string().trim().min(2, 'Enter your full name'), password: passwordField });

export type LoginValues = z.infer<typeof loginSchema>;
export type RegisterValues = z.infer<typeof registerSchema>;

/** Only allow same-site relative redirects after login (prevents open redirects). */
export function safeNext(next: string | null | undefined, fallback = '/orgs') {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  return next;
}
