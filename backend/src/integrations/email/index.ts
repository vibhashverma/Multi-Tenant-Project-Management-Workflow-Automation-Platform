import fs from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Stable key for this logical e-mail; providers that support it dedupe on it. */
  idempotencyKey: string;
}

export interface EmailResult {
  provider: string;
  messageId: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<EmailResult>;
}

/** Thrown for failures worth retrying (timeouts, 4xx-transient/5xx SMTP, connection errors). */
export class TransientEmailError extends Error {
  override name = 'TransientEmailError';
}
/** Thrown for failures that will never succeed on retry (invalid recipient, auth misconfiguration). */
export class PermanentEmailError extends Error {
  override name = 'PermanentEmailError';
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TransientEmailError(`${what} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * DEVELOPMENT ADAPTER — writes each e-mail as a JSON file under EMAIL_FILE_DIR
 * instead of delivering it. Used when no SMTP server is configured. It is not
 * a live integration and is labelled as such in the documentation.
 */
export class FileEmailProvider implements EmailProvider {
  readonly name = 'file (development adapter)';
  constructor(private readonly dir: string) {}
  async send(message: EmailMessage): Promise<EmailResult> {
    await fs.mkdir(this.dir, { recursive: true });
    const safeKey = message.idempotencyKey.replace(/[^A-Za-z0-9_-]/g, '_');
    const file = path.join(this.dir, `${safeKey}.json`);
    // Writing to a key-derived filename makes repeated sends of the same logical e-mail idempotent.
    await fs.writeFile(file, JSON.stringify({ from: env.EMAIL_FROM, ...message, sentAt: new Date().toISOString() }, null, 2));
    return { provider: this.name, messageId: safeKey };
  }
}

/**
 * SMTP provider (nodemailer). Works with any SMTP service — Mailpit in Docker
 * Compose for local/staging capture, or a real relay (SES, SendGrid, Mailgun,
 * Postmark SMTP) in production via environment variables.
 */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = 'smtp';
  private readonly transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } : undefined,
    connectionTimeout: env.EMAIL_TIMEOUT_MS,
    greetingTimeout: env.EMAIL_TIMEOUT_MS,
    socketTimeout: env.EMAIL_TIMEOUT_MS,
  });

  async send(message: EmailMessage): Promise<EmailResult> {
    try {
      const info = await withTimeout(
        this.transport.sendMail({
          from: env.EMAIL_FROM,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
          headers: { 'X-Idempotency-Key': message.idempotencyKey },
          messageId: `<${message.idempotencyKey.replace(/[^A-Za-z0-9._-]/g, '.')}@worksphere>`,
        }),
        env.EMAIL_TIMEOUT_MS,
        'SMTP send',
      );
      return { provider: this.name, messageId: info.messageId };
    } catch (err) {
      if (err instanceof TransientEmailError) throw err;
      const e = err as { responseCode?: number; code?: string; message?: string };
      // 5xx permanent rejections (bad mailbox, auth failure) are not retried.
      if (e.responseCode && e.responseCode >= 500 && e.responseCode !== 554 && e.code !== 'ECONNECTION') {
        throw new PermanentEmailError(`SMTP rejected message (${e.responseCode})`);
      }
      throw new TransientEmailError(`SMTP error: ${e.code ?? e.message ?? 'unknown'}`);
    }
  }
}

/**
 * INCIDENT-DRILL ADAPTER — simulates a provider outage: waits past the timeout
 * and then fails. Selected with EMAIL_PROVIDER=failing (Assessment 15, incident 4).
 */
export class FailingEmailProvider implements EmailProvider {
  readonly name = 'failing (incident drill)';
  async send(): Promise<EmailResult> {
    return withTimeout(new Promise<EmailResult>(() => undefined), Math.min(env.EMAIL_TIMEOUT_MS, 2000), 'Simulated provider');
  }
}

let provider: EmailProvider | undefined;
export function getEmailProvider(): EmailProvider {
  if (!provider) {
    provider =
      env.EMAIL_PROVIDER === 'smtp'
        ? new SmtpEmailProvider()
        : env.EMAIL_PROVIDER === 'failing'
          ? new FailingEmailProvider()
          : new FileEmailProvider(path.resolve(env.EMAIL_FILE_DIR));
    logger.info({ provider: provider.name }, 'email provider configured');
  }
  return provider;
}

/** Test/drill hook to swap the provider at runtime. */
export function setEmailProvider(p: EmailProvider | undefined) {
  provider = p;
}
