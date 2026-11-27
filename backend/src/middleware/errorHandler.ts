import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import type { ApiErrorBody } from '@worksphere/shared';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`));
};

function fromZod(err: ZodError) {
  return new AppError(
    400,
    'VALIDATION_ERROR',
    'Request validation failed',
    err.issues.map((i) => ({ path: i.path.join('.'), message: i.message, code: i.code })),
  );
}

function fromPrisma(err: Prisma.PrismaClientKnownRequestError): AppError | undefined {
  switch (err.code) {
    case 'P2002': {
      const target = (err.meta?.target as string[] | string | undefined) ?? [];
      return new AppError(409, 'CONFLICT', 'A record with the same unique value already exists', {
        fields: Array.isArray(target) ? target : [target],
      });
    }
    case 'P2003':
      return new AppError(422, 'VALIDATION_ERROR', 'A referenced record does not exist in this organization');
    case 'P2025':
      return new AppError(404, 'NOT_FOUND', 'Resource not found');
    default:
      return undefined;
  }
}

/**
 * Central error handler: converts known failures into the standard envelope
 * `{ error: { code, message, requestId, details? } }`. Unknown errors are
 * logged with their stack but clients only ever see a generic message —
 * no stack traces, SQL, or internal identifiers leak.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appError: AppError | undefined;
  if (err instanceof AppError) appError = err;
  else if (err instanceof ZodError) appError = fromZod(err);
  else if (err instanceof Prisma.PrismaClientKnownRequestError) appError = fromPrisma(err);
  else if (err instanceof multer.MulterError) {
    appError =
      err.code === 'LIMIT_FILE_SIZE'
        ? new AppError(413, 'PAYLOAD_TOO_LARGE', 'File exceeds the maximum allowed size')
        : new AppError(400, 'VALIDATION_ERROR', err.message);
  } else if (typeof err === 'object' && err && 'type' in err) {
    const type = (err as { type: string }).type;
    if (type === 'entity.parse.failed') appError = new AppError(400, 'VALIDATION_ERROR', 'Malformed JSON body');
    if (type === 'entity.too.large') appError = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  }

  const log = req.log ?? logger;
  if (!appError) {
    log.error({ err, requestId: req.requestId }, 'unhandled error');
    appError = new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
  } else if (appError.status >= 500) {
    log.error({ err, code: appError.code }, appError.message);
  }

  const body: ApiErrorBody = {
    error: { code: appError.code, message: appError.message, requestId: req.requestId },
  };
  if (appError.details !== undefined) body.error.details = appError.details;
  res.status(appError.status).json(body);
};
