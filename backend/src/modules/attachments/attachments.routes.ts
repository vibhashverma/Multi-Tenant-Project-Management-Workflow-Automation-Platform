import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { ATTACHMENT_LIMITS } from '@worksphere/shared';
import { asyncHandler, ok, created, noContent } from '../../lib/http';
import { AppError, notFound } from '../../lib/errors';
import { requirePermission } from '../../middleware/authorize';
import { requireAuth } from '../../middleware/authenticate';
import { requireTenant } from '../../middleware/tenant';
import { getStorage, LocalStorageProvider, verifyLocalSignature, contentDisposition } from '../../integrations/storage';
import { attachmentsService as svc } from './attachments.service';

const id = z.string().uuid();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: ATTACHMENT_LIMITS.maxBytes, files: 1 } });

const c = {
  async list(req: Request, res: Response) {
    return ok(res, await svc.list(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId)));
  },
  async upload(req: Request, res: Response) {
    if (!req.file) throw new AppError(400, 'VALIDATION_ERROR', "Send the file as multipart/form-data field 'file'");
    return created(res, await svc.upload(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), req.file));
  },
  async download(req: Request, res: Response) {
    return ok(res, await svc.downloadUrl(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), id.parse(req.params.attachmentId)));
  },
  async remove(req: Request, res: Response) {
    await svc.remove(requireTenant(req), requireAuth(req).userId, id.parse(req.params.taskId), id.parse(req.params.attachmentId));
    return noContent(res);
  },
};

/** Mounted at /organizations/:orgId/tasks/:taskId/attachments */
export const attachmentsRouter = Router({ mergeParams: true });
attachmentsRouter.get('/', requirePermission('tasks:read'), asyncHandler(c.list));
attachmentsRouter.post('/', requirePermission('attachments:create'), upload.single('file'), asyncHandler(c.upload));
attachmentsRouter.get('/:attachmentId/download', requirePermission('tasks:read'), asyncHandler(c.download));
attachmentsRouter.delete('/:attachmentId', requirePermission('attachments:create'), asyncHandler(c.remove));

/**
 * Signed download endpoint for the LOCAL storage adapter only (S3 URLs point
 * at the bucket directly). The signature binds key + expiry + filename + type,
 * so a URL cannot be altered to fetch a different object.
 */
export const attachmentDownloadRouter = Router();
attachmentDownloadRouter.get(
  /^\/(.+)$/,
  asyncHandler(async (req, res) => {
    const storage = getStorage();
    if (!(storage instanceof LocalStorageProvider)) throw notFound('File');
    const key = decodeURIComponent((req.params as Record<string, string>)[0] ?? '');
    const exp = Number(req.query.exp);
    const name = String(req.query.name ?? '');
    const type = String(req.query.type ?? '');
    const sig = String(req.query.sig ?? '');
    if (!verifyLocalSignature(key, exp, name, type, sig)) throw new AppError(403, 'FORBIDDEN', 'Download link is invalid or has expired');
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', contentDisposition(name));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    const stream = storage.openRead(key);
    stream.on('error', () => {
      if (!res.headersSent) res.status(404).json({ error: { code: 'NOT_FOUND', message: 'File not found', requestId: req.requestId } });
    });
    stream.pipe(res);
  }),
);
