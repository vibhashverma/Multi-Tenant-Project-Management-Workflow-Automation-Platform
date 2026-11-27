import type { Request, Response } from 'express';
import { z } from 'zod';
import { NOTIFICATION_TYPES } from '@worksphere/shared';
import { ok, noContent } from '../../lib/http';
import { paginationQuery } from '../../lib/pagination';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { notificationsService as svc } from './notifications.service';

const listQuery = paginationQuery.extend({
  unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  type: z.enum(NOTIFICATION_TYPES).optional(),
});
const preferencesBody = z.object({
  preferences: z
    .array(z.object({ type: z.enum(NOTIFICATION_TYPES), inApp: z.boolean(), email: z.boolean() }))
    .min(1)
    .max(NOTIFICATION_TYPES.length),
});

/** Notifications are always scoped to (current organization, current user). */
export const notificationsController = {
  async list(req: Request, res: Response) {
    const { items, meta } = await svc.list(requireTenant(req).organizationId, requireAuth(req).userId, listQuery.parse(req.query));
    return res.json({ data: items, meta });
  },
  async unreadCount(req: Request, res: Response) {
    return ok(res, { unread: await svc.unreadCount(requireTenant(req).organizationId, requireAuth(req).userId) });
  },
  async markRead(req: Request, res: Response) {
    await svc.markRead(requireTenant(req).organizationId, requireAuth(req).userId, z.string().uuid().parse(req.params.notificationId));
    return noContent(res);
  },
  async markAllRead(req: Request, res: Response) {
    return ok(res, { updated: await svc.markAllRead(requireTenant(req).organizationId, requireAuth(req).userId) });
  },
  async preferences(req: Request, res: Response) {
    return ok(res, await svc.preferences(requireTenant(req).organizationId, requireAuth(req).userId));
  },
  async updatePreferences(req: Request, res: Response) {
    const { preferences } = preferencesBody.parse(req.body);
    return ok(res, await svc.updatePreferences(requireTenant(req).organizationId, requireAuth(req).userId, preferences));
  },
};
