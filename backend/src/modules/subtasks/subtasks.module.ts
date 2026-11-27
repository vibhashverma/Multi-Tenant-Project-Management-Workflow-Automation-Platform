/**
 * Subtasks: checklist items belonging to a task.
 * Layers are kept in this one file because the module is small; each section
 * (validators → repository → service → controller) mirrors the larger modules.
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ok, created, noContent } from '../../lib/http';
import { notFound, unprocessable } from '../../lib/errors';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { recordActivity } from '../activity/activity.service';
import { getProjectAccess } from '../projects/project.access';

// ── Validators
const id = z.string().uuid();
export const createSubtaskBody = z.object({
  title: z.string().trim().min(1).max(200),
  assigneeId: z.string().uuid().nullable().optional(),
});
export const updateSubtaskBody = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    isCompleted: z.boolean().optional(),
    assigneeId: z.string().uuid().nullable().optional(),
    position: z.number().int().min(0).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

// ── Repository
const subtaskSelect = {
  id: true,
  taskId: true,
  title: true,
  isCompleted: true,
  position: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: { user: { select: { id: true, name: true } } } },
} as const;

const subtasksRepository = {
  findTask: (organizationId: string, taskId: string) =>
    prisma.task.findFirst({ where: { id: taskId, organizationId, deletedAt: null }, select: { id: true, projectId: true } }),
  list: (organizationId: string, taskId: string) =>
    prisma.subtask.findMany({ where: { organizationId, taskId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: subtaskSelect }),
};

// ── Service
async function taskContext(tenant: Express.TenantContext, userId: string, taskId: string, level: 'read' | 'contribute') {
  const task = await subtasksRepository.findTask(tenant.organizationId, taskId);
  if (!task) throw notFound('Task');
  await getProjectAccess(tenant, userId, task.projectId, level);
  return task;
}

async function assertMember(organizationId: string, userId: string) {
  const m = await prisma.organizationMembership.findFirst({ where: { organizationId, userId, status: 'ACTIVE' }, select: { id: true } });
  if (!m) throw unprocessable('VALIDATION_ERROR', 'Assignee is not a member of this organization');
}

export const subtasksService = {
  async list(tenant: Express.TenantContext, userId: string, taskId: string) {
    await taskContext(tenant, userId, taskId, 'read');
    return subtasksRepository.list(tenant.organizationId, taskId);
  },
  async create(tenant: Express.TenantContext, userId: string, taskId: string, input: z.infer<typeof createSubtaskBody>) {
    const task = await taskContext(tenant, userId, taskId, 'contribute');
    if (input.assigneeId) await assertMember(tenant.organizationId, input.assigneeId);
    return prisma.$transaction(async (tx) => {
      const count = await tx.subtask.count({ where: { taskId } });
      const st = await tx.subtask.create({
        data: { organizationId: tenant.organizationId, taskId, title: input.title, assigneeId: input.assigneeId ?? null, position: count },
        select: subtaskSelect,
      });
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId: task.projectId, taskId, actorId: userId, type: 'subtask.created', payload: { subtaskId: st.id, title: st.title } });
      return st;
    });
  },
  async update(tenant: Express.TenantContext, userId: string, taskId: string, subtaskId: string, input: z.infer<typeof updateSubtaskBody>) {
    const task = await taskContext(tenant, userId, taskId, 'contribute');
    if (input.assigneeId) await assertMember(tenant.organizationId, input.assigneeId);
    return prisma.$transaction(async (tx) => {
      const existing = await tx.subtask.findFirst({ where: { id: subtaskId, taskId, organizationId: tenant.organizationId } });
      if (!existing) throw notFound('Subtask');
      const completedAt = input.isCompleted === undefined ? undefined : input.isCompleted ? new Date() : null;
      const st = await tx.subtask.update({
        where: { id: subtaskId },
        data: { ...input, ...(completedAt !== undefined ? { completedAt } : {}) },
        select: subtaskSelect,
      });
      if (input.isCompleted !== undefined && input.isCompleted !== existing.isCompleted) {
        await recordActivity(tx, {
          organizationId: tenant.organizationId,
          projectId: task.projectId,
          taskId,
          actorId: userId,
          type: input.isCompleted ? 'subtask.completed' : 'subtask.reopened',
          payload: { subtaskId, title: st.title },
        });
      }
      return st;
    });
  },
  async remove(tenant: Express.TenantContext, userId: string, taskId: string, subtaskId: string) {
    const task = await taskContext(tenant, userId, taskId, 'contribute');
    await prisma.$transaction(async (tx) => {
      const r = await tx.subtask.deleteMany({ where: { id: subtaskId, taskId, organizationId: tenant.organizationId } });
      if (r.count === 0) throw notFound('Subtask');
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId: task.projectId, taskId, actorId: userId, type: 'subtask.deleted', payload: { subtaskId } });
    });
  },
};

// ── Controller
export const subtasksController = {
  async list(req: Request, res: Response) {
    return ok(res, await subtasksService.list(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId)));
  },
  async create(req: Request, res: Response) {
    const input = createSubtaskBody.parse(req.body);
    return created(res, await subtasksService.create(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), input));
  },
  async update(req: Request, res: Response) {
    const input = updateSubtaskBody.parse(req.body);
    return ok(res, await subtasksService.update(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), id.parse(req.params.subtaskId), input));
  },
  async remove(req: Request, res: Response) {
    await subtasksService.remove(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), id.parse(req.params.subtaskId));
    return noContent(res);
  },
};
