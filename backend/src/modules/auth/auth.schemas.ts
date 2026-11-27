import { z } from 'zod';

export const emailSchema = z
  .string()
  .trim()
  .max(254)
  .email('Enter a valid e-mail address')
  .transform((e) => e.toLowerCase());

/** Length-first policy (NIST SP 800-63B) plus a minimal character-class rule. */
export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Password must contain at least one letter and one number');

export const nameSchema = z.string().trim().min(2, 'Name must be at least 2 characters').max(120);

export const registerBody = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  /** Optional: create an organization (caller becomes OWNER) in the same transaction. */
  organizationName: z.string().trim().min(2).max(120).optional(),
});

export const loginBody = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});

export const refreshBody = z.object({ refreshToken: z.string().min(20).max(200).optional() }).default({});

export const forgotPasswordBody = z.object({ email: emailSchema });

export const resetPasswordBody = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const updateProfileBody = z.object({ name: nameSchema });
