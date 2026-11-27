import { hash, verify } from '@node-rs/argon2';

/** `Algorithm.Argon2id` from @node-rs/argon2 (an ambient const enum, so referenced by value under isolatedModules). */
const ARGON2ID = 2;

/**
 * Argon2id with OWASP-recommended parameters (19 MiB memory, 2 iterations,
 * parallelism 1). The hash string embeds its parameters and salt, so they can
 * be raised later without invalidating existing hashes.
 */
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(hashed: string, password: string): Promise<boolean> {
  try {
    return await verify(hashed, password);
  } catch {
    return false;
  }
}

/** Pre-computed hash used to equalise timing when the e-mail does not exist (prevents user enumeration). */
let dummy: Promise<string> | undefined;
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword('not-a-real-password-just-for-timing');
  return dummy;
}
