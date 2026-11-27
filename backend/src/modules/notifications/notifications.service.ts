import type { NotificationType, Prisma } from '@prisma/client';
import { NOTIFICATION_TYPES, REALTIME_EVENTS } from '@worksphere/shared';
import { prisma } from '../../lib/prisma';
import { metrics } from '../../lib/metrics';
import { logger } from '../../lib/logger';
import { buildMeta, toSkipTake, type Pagination } from '../../lib/pagination';
import { notFound } from '../../lib/errors';
import { emitTo, rooms } from '../../realtime/emitter';
import { enqueueEmail } from '../../jobs/queues';

/** Defaults used when a user has no stored preference row for a type. */
export const DEFAULT_PREFERENCES: Record<NotificationType, { inApp: boolean; email: boolean }> = {
  TASK_ASSIGNED: { inApp: true, email: true },
  TASK_UPDATED: { inApp: true, email: false },
  TASK_COMMENTED: { inApp: true, email: false },
  TASK_DUE_SOON: { inApp: true, email: true },
  TASK_OVERDUE: { inApp: true, email: true },
  PROJECT_UPDATED: { inApp: true, email: false },
  MEMBERSHIP: { inApp: true, email: true },
  WORKFLOW: { inApp: true, email: false },
};

export interface NotificationDraft {
  organizationId: string;
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
  entityType?: string;
  entityId?: string;
  /** Deterministic idempotency key, e.g. `evt:<eventId>:<userId>:<type>`. */
  dedupeKey: string;
}

async function preferencesFor(organizationId: string, userIds: string[], type: NotificationType) {
  const rows = await prisma.notificationPreference.findMany({ where: { organizationId, userId: { in: userIds }, type } });
  const map = new Map(rows.map((r) => [r.userId, { inApp: r.inApp, email: r.email }]));
  return (userId: string) => map.get(userId) ?? DEFAULT_PREFERENCES[type];
}

/**
 * Idempotent notification fan-out.
 *  - Recipients who are no longer active members are skipped.
 *  - `INSERT … ON CONFLICT (dedupe_key) DO NOTHING` (createManyAndReturn +
 *    skipDuplicates) returns only the rows actually inserted, so a retried
 *    job re-running this function creates nothing new and sends nothing twice.
 *  - Only newly inserted rows are pushed over WebSocket and queued for e-mail.
 */
export async function deliverNotifications(drafts: NotificationDraft[]) {
  if (drafts.length === 0) return [];
  const byType = new Map<NotificationType, NotificationDraft[]>();
  for (const d of drafts) byType.set(d.type, [...(byType.get(d.type) ?? []), d]);

  const inserted: Prisma.NotificationGetPayload<object>[] = [];
  for (const [type, group] of byType) {
    const organizationId = group[0]!.organizationId;
    const activeMembers = new Set(
      (
        await prisma.organizationMembership.findMany({
          where: { organizationId, userId: { in: group.map((g) => g.userId) }, status: 'ACTIVE' },
          select: { userId: true },
        })
      ).map((m) => m.userId),
    );
    const pref = await preferencesFor(organizationId, group.map((g) => g.userId), type);
    const rows = group
      .filter((d) => activeMembers.has(d.userId) && pref(d.userId).inApp)
      .map((d) => ({
        organizationId: d.organizationId,
        userId: d.userId,
        type: d.type,
        title: d.title,
        body: d.body ?? null,
        link: d.link ?? null,
        entityType: d.entityType ?? null,
        entityId: d.entityId ?? null,
        dedupeKey: d.dedupeKey,
        emailStatus: pref(d.userId).email ? ('PENDING' as const) : ('NOT_REQUIRED' as const),
      }));
    if (rows.length === 0) continue;
    const created = await prisma.notification.createManyAndReturn({ data: rows, skipDuplicates: true });
    const skipped = rows.length - created.length;
    if (skipped > 0) {
      metrics.notificationsDeduplicated.inc(skipped);
      logger.info({ skipped, type }, 'duplicate notifications suppressed by dedupe key');
    }
    inserted.push(...created);
  }

  // Real-time push only for rows created by THIS run.
  for (const n of inserted) emitTo(rooms.user(n.userId), REALTIME_EVENTS.NOTIFICATION_CREATED, n);

  // E-mail: (re-)enqueue every still-PENDING notification for these keys, not
  // only the newly inserted ones. If an earlier attempt inserted the rows but
  // crashed before enqueueing, the retry still delivers the e-mail. Safe from
  // duplicates: the jobId is derived from the notification id and the e-mail
  // handler is a no-op once the notification is SENT.
  const pending = await prisma.notification.findMany({
    where: { dedupeKey: { in: drafts.map((d) => d.dedupeKey) }, emailStatus: 'PENDING' },
    select: { id: true },
  });
  for (const n of pending) await enqueueEmail({ kind: 'notification', notificationId: n.id }, `notification:${n.id}`);
  return inserted;
}

export const notificationsService = {
  async list(organizationId: string, userId: string, q: Pagination & { unread?: boolean; type?: NotificationType }) {
    const where: Prisma.NotificationWhereInput = {
      organizationId,
      userId,
      ...(q.unread ? { readAt: null } : {}),
      ...(q.type ? { type: q.type } : {}),
    };
    const [items, total, unread] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: { id: true, type: true, title: true, body: true, link: true, entityType: true, entityId: true, readAt: true, createdAt: true },
        ...toSkipTake(q),
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { organizationId, userId, readAt: null } }),
    ]);
    return { items, meta: { ...buildMeta(q, total), unread } };
  },

  unreadCount(organizationId: string, userId: string) {
    return prisma.notification.count({ where: { organizationId, userId, readAt: null } });
  },

  async markRead(organizationId: string, userId: string, notificationId: string) {
    const r = await prisma.notification.updateMany({
      where: { id: notificationId, organizationId, userId },
      data: { readAt: new Date() },
    });
    if (r.count === 0) throw notFound('Notification');
  },

  async markAllRead(organizationId: string, userId: string) {
    const r = await prisma.notification.updateMany({ where: { organizationId, userId, readAt: null }, data: { readAt: new Date() } });
    return r.count;
  },

  async preferences(organizationId: string, userId: string) {
    const rows = await prisma.notificationPreference.findMany({ where: { organizationId, userId } });
    const stored = new Map(rows.map((r) => [r.type, r]));
    return NOTIFICATION_TYPES.map((type) => ({
      type,
      inApp: stored.get(type)?.inApp ?? DEFAULT_PREFERENCES[type].inApp,
      email: stored.get(type)?.email ?? DEFAULT_PREFERENCES[type].email,
    }));
  },

  async updatePreferences(organizationId: string, userId: string, prefs: { type: NotificationType; inApp: boolean; email: boolean }[]) {
    await prisma.$transaction(
      prefs.map((p) =>
        prisma.notificationPreference.upsert({
          where: { userId_organizationId_type: { userId, organizationId, type: p.type } },
          create: { organizationId, userId, type: p.type, inApp: p.inApp, email: p.email },
          update: { inApp: p.inApp, email: p.email },
        }),
      ),
    );
    return this.preferences(organizationId, userId);
  },
};
