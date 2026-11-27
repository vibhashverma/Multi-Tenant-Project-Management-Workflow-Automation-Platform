import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { asyncHandler, ok, created, noContent } from '../../lib/http';
import { randomToken, sha256 } from '../../lib/crypto';
import { notFound } from '../../lib/errors';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { visibleProjectsWhere } from '../projects/project.access';

/**
 * Calendar integration: a private iCalendar (RFC 5545) subscription feed of
 * the caller's assigned tasks with due dates, consumable by Google Calendar,
 * Outlook and Apple Calendar. The feed URL embeds a random token that is
 * stored hashed and can be revoked at any time.
 */
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function buildIcs(tasks: { id: string; organizationId: string; title: string; dueDate: Date; status: string; key: string; projectName: string; updatedAt: Date }[]) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WorkSphere//Task Deadlines//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:WorkSphere tasks'];
  for (const t of tasks) {
    const end = new Date(t.dueDate.getTime() + 30 * 60_000);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${t.id}@worksphere`,
      `DTSTAMP:${stamp(t.updatedAt)}`,
      `DTSTART:${stamp(t.dueDate)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(`[${t.key}] ${t.title}`)}`,
      `DESCRIPTION:${esc(`${t.projectName} — status ${t.status}`)}`,
      `URL:${env.FRONTEND_URL}/orgs/${t.organizationId}/tasks/${t.id}`,
      `STATUS:${t.status === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED'}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** Mounted at /organizations/:orgId/calendar-feeds (authenticated). */
export const calendarRouter = Router({ mergeParams: true });
calendarRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const feeds = await prisma.calendarFeed.findMany({
      where: { organizationId: requireTenant(req).organizationId, userId: requireAuth(req).userId, revokedAt: null },
      select: { id: true, createdAt: true },
    });
    return ok(res, feeds);
  }),
);
calendarRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const token = randomToken();
    const feed = await prisma.calendarFeed.create({
      data: { organizationId: requireTenant(req).organizationId, userId: requireAuth(req).userId, tokenHash: sha256(token) },
      select: { id: true, createdAt: true },
    });
    // The token is shown exactly once.
    return created(res, { ...feed, url: `${env.API_PUBLIC_URL}/api/v1/calendar/${token}.ics` });
  }),
);
calendarRouter.delete(
  '/:feedId',
  asyncHandler(async (req, res) => {
    const r = await prisma.calendarFeed.updateMany({
      where: { id: z.string().uuid().parse(req.params.feedId), organizationId: requireTenant(req).organizationId, userId: requireAuth(req).userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (r.count === 0) throw notFound('Calendar feed');
    return noContent(res);
  }),
);

/** Public feed endpoint; authenticated by the unguessable token in the path. */
export const calendarPublicRouter = Router();
calendarPublicRouter.get(
  '/:token.ics',
  asyncHandler(async (req, res) => {
    const token = String(req.params.token);
    const feed = await prisma.calendarFeed.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { select: { status: true } } },
    });
    if (!feed || feed.revokedAt || feed.user.status !== 'ACTIVE') throw notFound('Calendar feed');
    const membership = await prisma.organizationMembership.findFirst({
      where: { organizationId: feed.organizationId, userId: feed.userId, status: 'ACTIVE' },
      select: { id: true, role: true },
    });
    if (!membership) throw notFound('Calendar feed');
    const tenant = { organizationId: feed.organizationId, membershipId: membership.id, role: membership.role };
    const tasks = await prisma.task.findMany({
      where: { organizationId: feed.organizationId, assigneeId: feed.userId, deletedAt: null, dueDate: { not: null }, project: visibleProjectsWhere(tenant, feed.userId) },
      select: { id: true, title: true, dueDate: true, status: true, number: true, updatedAt: true, project: { select: { key: true, name: true } } },
      orderBy: { dueDate: 'asc' },
      take: 1000,
    });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(
      buildIcs(tasks.map((t) => ({ id: t.id, organizationId: feed.organizationId, title: t.title, dueDate: t.dueDate!, status: t.status, key: `${t.project.key}-${t.number}`, projectName: t.project.name, updatedAt: t.updatedAt }))),
    );
  }),
);
