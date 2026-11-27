import type { AccountStatus, JobStatus, PlatformRole, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { buildMeta, toSkipTake, type Pagination } from '../../lib/pagination';
import { forbidden, notFound, unprocessable } from '../../lib/errors';
import { recordAudit, type RequestMeta } from '../audit/audit.service';
import { getQueue, toJobId, type QueueName, QUEUES } from '../../jobs/queues';
import { authRepository } from '../auth/auth.repository';
import { invalidateMembershipCache } from '../../middleware/tenant';

export const adminService = {
  async overview() {
    const since30 = new Date(Date.now() - 30 * 86400_000);
    const since14 = new Date(Date.now() - 14 * 86400_000);
    const [organizations, suspendedOrganizations, users, activeUsers30d, projects, tasks, openTasks, failedJobs, signups] = await Promise.all([
      prisma.organization.count(),
      prisma.organization.count({ where: { status: 'SUSPENDED' } }),
      prisma.user.count(),
      prisma.user.count({ where: { lastLoginAt: { gte: since30 } } }),
      prisma.project.count({ where: { archivedAt: null } }),
      prisma.task.count({ where: { deletedAt: null } }),
      prisma.task.count({ where: { deletedAt: null, status: { notIn: ['DONE', 'CANCELLED'] } } }),
      prisma.jobRecord.count({ where: { status: { in: ['FAILED', 'DEAD_LETTERED'] } } }),
      prisma.$queryRaw<{ day: Date; count: bigint }[]>`
        SELECT date_trunc('day', created_at) AS day, count(*)::bigint AS count
        FROM users WHERE created_at >= ${since14} GROUP BY 1 ORDER BY 1`,
    ]);
    return {
      organizations,
      suspendedOrganizations,
      users,
      activeUsers30d,
      projects,
      tasks,
      openTasks,
      failedJobs,
      signupsLast14Days: signups.map((s) => ({ day: s.day.toISOString().slice(0, 10), count: Number(s.count) })),
    };
  },

  async listOrganizations(q: Pagination & { search?: string; status?: AccountStatus }) {
    const where: Prisma.OrganizationWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { slug: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.organization.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
          _count: { select: { memberships: { where: { status: 'ACTIVE' } }, projects: true, tasks: { where: { deletedAt: null } } } },
        },
        ...toSkipTake(q),
      }),
      prisma.organization.count({ where }),
    ]);
    return { items, meta: buildMeta(q, total) };
  },

  async getOrganization(id: string) {
    const org = await prisma.organization.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        settings: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { memberships: { where: { status: 'ACTIVE' } }, teams: true, projects: true, tasks: { where: { deletedAt: null } } } },
        memberships: {
          where: { status: 'ACTIVE', role: 'OWNER' },
          select: { user: { select: { id: true, name: true, email: true } } },
        },
      },
    });
    if (!org) throw notFound('Organization');
    const recentAudit = await prisma.auditLog.findMany({
      where: { organizationId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, action: true, entityType: true, createdAt: true, actor: { select: { id: true, name: true } } },
    });
    return { ...org, owners: org.memberships.map((m) => m.user), memberships: undefined, recentAudit };
  },

  async setOrganizationStatus(actorId: string, id: string, status: AccountStatus, meta: RequestMeta) {
    const org = await prisma.organization.findUnique({ where: { id } });
    if (!org) throw notFound('Organization');
    const updated = await prisma.organization.update({ where: { id }, data: { status } });
    invalidateMembershipCache(id);
    await recordAudit({ organizationId: null, actorId, action: `platform.organization_${status === 'SUSPENDED' ? 'suspended' : 'reactivated'}`, entityType: 'organization', entityId: id }, meta);
    return updated;
  },

  async listUsers(q: Pagination & { search?: string; status?: AccountStatus; platformRole?: PlatformRole }) {
    const where: Prisma.UserWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.platformRole ? { platformRole: q.platformRole } : {}),
      ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, email: true, platformRole: true, status: true, lastLoginAt: true, createdAt: true, _count: { select: { memberships: { where: { status: 'ACTIVE' } } } } },
        ...toSkipTake(q),
      }),
      prisma.user.count({ where }),
    ]);
    return { items, meta: buildMeta(q, total) };
  },

  /** Suspending a user also revokes all of their sessions immediately. */
  async updateUser(actorId: string, id: string, patch: { status?: AccountStatus; platformRole?: PlatformRole }, meta: RequestMeta) {
    if (id === actorId) throw forbidden('You cannot change your own platform role or status');
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw notFound('User');
    if (user.platformRole === 'PLATFORM_ADMIN' && patch.platformRole === 'USER') {
      const admins = await prisma.user.count({ where: { platformRole: 'PLATFORM_ADMIN', status: 'ACTIVE' } });
      if (admins <= 1) throw unprocessable('VALIDATION_ERROR', 'The platform must keep at least one administrator');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id }, data: patch, select: { id: true, name: true, email: true, platformRole: true, status: true } });
      if (patch.status === 'SUSPENDED') await authRepository.revokeAllSessions(id, 'suspended', tx);
      await recordAudit({ organizationId: null, actorId, action: 'platform.user_updated', entityType: 'user', entityId: id, metadata: patch }, meta, tx);
      return u;
    });
    return updated;
  },

  async listJobs(q: Pagination & { status?: JobStatus; queue?: string }) {
    const where: Prisma.JobRecordWhereInput = {
      ...(q.status ? { status: q.status } : { status: { in: ['FAILED', 'DEAD_LETTERED'] } }),
      ...(q.queue ? { queue: q.queue } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.jobRecord.findMany({ where, orderBy: { updatedAt: 'desc' }, ...toSkipTake(q) }),
      prisma.jobRecord.count({ where }),
    ]);
    return { items, meta: buildMeta(q, total) };
  },

  /**
   * Controlled recovery of a dead-lettered/failed job: re-enqueue the
   * original payload under a new attempt-suffixed jobId. Safe because every
   * handler is idempotent (dedupe keys / unique constraints).
   */
  async requeueJob(actorId: string, recordId: string, meta: RequestMeta) {
    const rec = await prisma.jobRecord.findUnique({ where: { id: recordId } });
    if (!rec) throw notFound('Job');
    if (!['FAILED', 'DEAD_LETTERED'].includes(rec.status)) throw unprocessable('VALIDATION_ERROR', 'Only failed or dead-lettered jobs can be re-queued');
    if (!(Object.values(QUEUES) as string[]).includes(rec.queue) || rec.queue === QUEUES.DEAD_LETTER) throw unprocessable('VALIDATION_ERROR', 'Unknown queue');
    const original = await getQueue(rec.queue as QueueName).getJob(rec.jobId);
    const data = original?.data ?? rec.payload;
    const newJobId = toJobId(`${rec.jobId}:requeue:${Date.now()}`);
    await getQueue(rec.queue as QueueName).add(rec.name, data, { jobId: newJobId });
    await prisma.jobRecord.update({ where: { id: rec.id }, data: { status: 'REQUEUED' } });
    await recordAudit({ organizationId: null, actorId, action: 'platform.job_requeued', entityType: 'job', entityId: rec.id, metadata: { queue: rec.queue, jobId: rec.jobId, newJobId } }, meta);
    return { requeued: true, jobId: newJobId };
  },

  async queueStats() {
    const names = Object.values(QUEUES);
    const stats = await Promise.all(
      names.map(async (n) => {
        try {
          return { queue: n, ...(await getQueue(n).getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed')) };
        } catch {
          return { queue: n, error: 'unavailable' };
        }
      }),
    );
    return stats;
  },
};
