/**
 * Task comments (validators → repository → service → controller).
 * Comment creation writes a COMMENT_CREATED outbox event in the same
 * transaction; the worker turns it into de-duplicated notifications.
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { REALTIME_EVENTS } from '@worksphere/shared';
import { prisma } from '../../lib/prisma';
import { ok, created, noContent } from '../../lib/http';
import { buildMeta, paginationQuery, toSkipTake } from '../../lib/pagination';
import { forbidden, notFound } from '../../lib/errors';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { recordActivity } from '../activity/activity.service';
import { getProjectAccess } from '../projects/project.access';
import { writeEvents, DOMAIN_EVENTS } from '../../events/domainEvents';
import { publishEvents } from '../../events/publisher';
import { emitTo, rooms } from '../../realtime/emitter';

// ── Validators
const id = z.string().uuid();
export const commentBody = z.object({ body: z.string().trim().min(1, 'Comment cannot be empty').max(10000) });
const listQuery = paginationQuery.extend({ pageSize: z.coerce.number().int().min(1).max(100).default(50) });

// ── Repository
const commentSelect = {
  id: true,
  taskId: true,
  body: true,
  editedAt: true,
  createdAt: true,
  author: { select: { id: true, name: true, email: true } },
} as const;

const commentsRepository = {
  findTask: (organizationId: string, taskId: string) =>
    prisma.task.findFirst({ where: { id: taskId, organizationId, deletedAt: null }, select: { id: true, projectId: true, number: true, title: true, project: { select: { key: true } } } }),
  findComment: (organizationId: string, taskId: string, commentId: string) =>
    prisma.comment.findFirst({ where: { id: commentId, taskId, organizationId, deletedAt: null } }),
};

// ── Service
export const commentsService = {
  async list(tenant: Express.TenantContext, userId: string, taskId: string, q: z.infer<typeof listQuery>) {
    const task = await commentsRepository.findTask(tenant.organizationId, taskId);
    if (!task) throw notFound('Task');
    await getProjectAccess(tenant, userId, task.projectId, 'read');
    const where = { organizationId: tenant.organizationId, taskId, deletedAt: null };
    const [items, total] = await Promise.all([
      prisma.comment.findMany({ where, orderBy: { createdAt: 'asc' }, select: commentSelect, ...toSkipTake(q) }),
      prisma.comment.count({ where }),
    ]);
    return { items, meta: buildMeta(q, total) };
  },

  async create(tenant: Express.TenantContext, userId: string, taskId: string, body: string) {
    const task = await commentsRepository.findTask(tenant.organizationId, taskId);
    if (!task) throw notFound('Task');
    await getProjectAccess(tenant, userId, task.projectId, 'contribute');
    const { comment, events } = await prisma.$transaction(async (tx) => {
      const comment = await tx.comment.create({
        data: { organizationId: tenant.organizationId, taskId, authorId: userId, body },
        select: commentSelect,
      });
      await recordActivity(tx, {
        organizationId: tenant.organizationId,
        projectId: task.projectId,
        taskId,
        actorId: userId,
        type: 'comment.created',
        payload: { commentId: comment.id, excerpt: body.slice(0, 140) },
      });
      const events = await writeEvents(tx, [
        {
          organizationId: tenant.organizationId,
          type: DOMAIN_EVENTS.COMMENT_CREATED,
          aggregateType: 'comment',
          aggregateId: comment.id,
          actorId: userId,
          payload: { commentId: comment.id, taskId, projectId: task.projectId },
        },
      ]);
      return { comment, events };
    });
    await publishEvents(events);
    emitTo(rooms.project(task.projectId), REALTIME_EVENTS.COMMENT_CREATED, { projectId: task.projectId, taskId, comment });
    return comment;
  },

  async update(tenant: Express.TenantContext, userId: string, taskId: string, commentId: string, body: string) {
    const existing = await commentsRepository.findComment(tenant.organizationId, taskId, commentId);
    if (!existing) throw notFound('Comment');
    if (existing.authorId !== userId) throw forbidden('You can only edit your own comments');
    return prisma.comment.update({ where: { id: commentId }, data: { body, editedAt: new Date() }, select: commentSelect });
  },

  async remove(tenant: Express.TenantContext, userId: string, taskId: string, commentId: string) {
    const existing = await commentsRepository.findComment(tenant.organizationId, taskId, commentId);
    if (!existing) throw notFound('Comment');
    const task = await commentsRepository.findTask(tenant.organizationId, taskId);
    const access = await getProjectAccess(tenant, userId, task!.projectId, 'read');
    if (existing.authorId !== userId && !access.canManage) throw forbidden('You can only delete your own comments');
    await prisma.$transaction(async (tx) => {
      await tx.comment.update({ where: { id: commentId }, data: { deletedAt: new Date() } });
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId: task!.projectId, taskId, actorId: userId, type: 'comment.deleted', payload: { commentId } });
    });
  },
};

// ── Controller
export const commentsController = {
  async list(req: Request, res: Response) {
    const { items, meta } = await commentsService.list(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), listQuery.parse(req.query));
    return ok(res, items, meta);
  },
  async create(req: Request, res: Response) {
    const { body } = commentBody.parse(req.body);
    return created(res, await commentsService.create(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), body));
  },
  async update(req: Request, res: Response) {
    const { body } = commentBody.parse(req.body);
    return ok(res, await commentsService.update(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), id.parse(req.params.commentId), body));
  },
  async remove(req: Request, res: Response) {
    await commentsService.remove(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), id.parse(req.params.commentId));
    return noContent(res);
  },
};
