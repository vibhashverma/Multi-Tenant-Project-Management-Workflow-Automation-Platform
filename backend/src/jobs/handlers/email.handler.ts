import { UnrecoverableError } from 'bullmq';
import { prisma } from '../../lib/prisma';
import { logger } from '../../lib/logger';
import { getEmailProvider, PermanentEmailError } from '../../integrations/email';
import { notificationEmail } from '../../integrations/email/templates';
import type { EmailJob } from '../queues';

/**
 * E-mail job. Idempotency:
 *  - Notification e-mails: the notification row's `email_status` is the
 *    source of truth. SENT ⇒ the job is a no-op, so a retry after a crash that
 *    happened *after* the status update never sends again.
 *  - Every message carries a stable idempotency key (used as Message-ID and
 *    X-Idempotency-Key; the file adapter writes to a key-named file).
 *  - Residual risk (documented): a crash between the provider accepting the
 *    message and the status update can cause one duplicate e-mail — the
 *    unavoidable at-least-once window without provider-side idempotency.
 * Failure policy: transient errors throw → BullMQ retries with exponential
 * backoff; permanent errors throw UnrecoverableError → no retry, recorded.
 */
export async function processEmail(job: EmailJob, attempt: number) {
  const provider = getEmailProvider();

  if (job.kind === 'direct') {
    try {
      const r = await provider.send({ to: job.to, subject: job.subject, text: job.text, html: job.html, idempotencyKey: job.idempotencyKey });
      return { sent: true, provider: r.provider };
    } catch (err) {
      if (err instanceof PermanentEmailError) throw new UnrecoverableError(err.message);
      throw err;
    }
  }

  const n = await prisma.notification.findUnique({ where: { id: job.notificationId }, include: { user: { select: { email: true, status: true } } } });
  if (!n || n.emailStatus === 'SENT' || n.emailStatus === 'NOT_REQUIRED') return { skipped: true, reason: n ? n.emailStatus : 'missing' };
  if (n.user.status !== 'ACTIVE') {
    await prisma.notification.update({ where: { id: n.id }, data: { emailStatus: 'NOT_REQUIRED' } });
    return { skipped: true, reason: 'user_inactive' };
  }

  const mail = notificationEmail({ title: n.title, body: n.body, link: n.link });
  try {
    const r = await provider.send({ to: n.user.email, ...mail, idempotencyKey: `notification:${n.id}` });
    await prisma.notification.update({ where: { id: n.id }, data: { emailStatus: 'SENT', emailSentAt: new Date(), emailAttempts: attempt } });
    return { sent: true, provider: r.provider };
  } catch (err) {
    const permanent = err instanceof PermanentEmailError;
    await prisma.notification.update({
      where: { id: n.id },
      data: { emailAttempts: attempt, ...(permanent ? { emailStatus: 'FAILED' } : {}) },
    });
    logger.warn({ notificationId: n.id, attempt, permanent, err: (err as Error).message }, 'notification e-mail failed');
    if (permanent) throw new UnrecoverableError((err as Error).message);
    throw err;
  }
}

/** Called when a notification e-mail job has exhausted its retries. */
export async function markEmailFailed(job: EmailJob) {
  if (job.kind === 'notification') {
    await prisma.notification.updateMany({ where: { id: job.notificationId, emailStatus: 'PENDING' }, data: { emailStatus: 'FAILED' } });
  }
}
