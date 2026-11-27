import crypto from 'node:crypto';
import { ATTACHMENT_LIMITS } from '@worksphere/shared';
import { prisma } from '../../lib/prisma';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { sha256 } from '../../lib/crypto';
import { logger } from '../../lib/logger';
import { getStorage } from '../../integrations/storage';
import { recordActivity } from '../activity/activity.service';
import { getProjectAccess } from '../projects/project.access';

const attachmentSelect = {
  id: true,
  taskId: true,
  fileName: true,
  contentType: true,
  sizeBytes: true,
  checksumSha256: true,
  createdAt: true,
  uploader: { select: { id: true, name: true } },
} as const;

/** Magic-byte signatures. The declared Content-Type must agree with the file's actual bytes. */
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/gif': (b) => b.subarray(0, 4).toString('ascii') === 'GIF8',
  'image/webp': (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 5).toString('ascii') === '%PDF-',
  'application/zip': (b) => b[0] === 0x50 && b[1] === 0x4b,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b) => b[0] === 0x50 && b[1] === 0x4b,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': (b) => b[0] === 0x50 && b[1] === 0x4b,
};
const TEXT_TYPES = new Set(['text/plain', 'text/csv', 'application/json']);

export function validateFile(file: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
  if (file.size === 0) throw new AppError(400, 'VALIDATION_ERROR', 'File is empty');
  if (file.size > ATTACHMENT_LIMITS.maxBytes) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'File exceeds the 10 MB limit');
  const type = file.mimetype.toLowerCase();
  if (!(ATTACHMENT_LIMITS.allowedContentTypes as readonly string[]).includes(type)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', `File type ${type} is not allowed`);
  }
  const sniff = SIGNATURES[type];
  if (sniff && !sniff(file.buffer)) throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'File content does not match its declared type');
  if (TEXT_TYPES.has(type) && file.buffer.subarray(0, 8192).includes(0)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Binary content is not allowed for text file types');
  }
  // Strip directories and control characters from the user-supplied name; it is metadata only.
  // eslint-disable-next-line no-control-regex -- deliberately stripping control characters
  const fileName = (file.originalname.split(/[\\/]/).pop() ?? 'file').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255) || 'file';
  return { fileName, contentType: type };
}

async function taskFor(tenant: Express.TenantContext, userId: string, taskId: string, level: 'read' | 'contribute') {
  const task = await prisma.task.findFirst({ where: { id: taskId, organizationId: tenant.organizationId, deletedAt: null }, select: { id: true, projectId: true } });
  if (!task) throw notFound('Task');
  const access = await getProjectAccess(tenant, userId, task.projectId, level);
  return { task, access };
}

export const attachmentsService = {
  async list(tenant: Express.TenantContext, userId: string, taskId: string) {
    await taskFor(tenant, userId, taskId, 'read');
    return prisma.attachment.findMany({
      where: { organizationId: tenant.organizationId, taskId, status: 'AVAILABLE' },
      orderBy: { createdAt: 'desc' },
      select: attachmentSelect,
    });
  },

  /**
   * Upload: validate → write object under a server-generated key → insert
   * metadata. If the DB insert fails the object is removed (compensation), so
   * storage never accumulates orphans from failed requests.
   */
  async upload(tenant: Express.TenantContext, userId: string, taskId: string, file: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
    const { task } = await taskFor(tenant, userId, taskId, 'contribute');
    const { fileName, contentType } = validateFile(file);
    const key = `orgs/${tenant.organizationId}/tasks/${taskId}/${crypto.randomUUID()}`;
    const storage = getStorage();
    try {
      await storage.put(key, file.buffer, contentType);
    } catch (err) {
      logger.error({ err: (err as Error).message }, 'object storage upload failed');
      throw new AppError(503, 'DEPENDENCY_UNAVAILABLE', 'File storage is temporarily unavailable');
    }
    try {
      return await prisma.$transaction(async (tx) => {
        const a = await tx.attachment.create({
          data: { organizationId: tenant.organizationId, taskId, uploaderId: userId, fileName, contentType, sizeBytes: file.size, storageKey: key, checksumSha256: sha256(file.buffer) },
          select: attachmentSelect,
        });
        await recordActivity(tx, { organizationId: tenant.organizationId, projectId: task.projectId, taskId, actorId: userId, type: 'attachment.uploaded', payload: { attachmentId: a.id, fileName, sizeBytes: file.size } });
        return a;
      });
    } catch (err) {
      await storage.delete(key).catch(() => undefined);
      throw err;
    }
  },

  /** Authorize first, then hand out a short-lived signed URL. */
  async downloadUrl(tenant: Express.TenantContext, userId: string, taskId: string, attachmentId: string) {
    await taskFor(tenant, userId, taskId, 'read');
    const a = await prisma.attachment.findFirst({ where: { id: attachmentId, taskId, organizationId: tenant.organizationId, status: 'AVAILABLE' } });
    if (!a) throw notFound('Attachment');
    return getStorage().signedDownloadUrl(a.storageKey, a.fileName, a.contentType);
  },

  async remove(tenant: Express.TenantContext, userId: string, taskId: string, attachmentId: string) {
    const { task, access } = await taskFor(tenant, userId, taskId, 'read');
    const a = await prisma.attachment.findFirst({ where: { id: attachmentId, taskId, organizationId: tenant.organizationId, status: 'AVAILABLE' } });
    if (!a) throw notFound('Attachment');
    if (a.uploaderId !== userId && !access.canManage) throw forbidden('Only the uploader or a project manager can delete this file');
    await prisma.$transaction(async (tx) => {
      await tx.attachment.update({ where: { id: a.id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await recordActivity(tx, { organizationId: tenant.organizationId, projectId: task.projectId, taskId, actorId: userId, type: 'attachment.deleted', payload: { attachmentId: a.id, fileName: a.fileName } });
    });
    await getStorage().delete(a.storageKey).catch((err) => logger.warn({ err: (err as Error).message, key: a.storageKey }, 'object delete failed; metadata already marked deleted'));
  },
};
