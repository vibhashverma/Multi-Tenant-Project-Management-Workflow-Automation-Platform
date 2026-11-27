import type { ErrorCode } from '@worksphere/shared';

/**
 * Operational error with an HTTP status and a stable machine-readable code.
 * Anything that is *not* an AppError is treated as a bug: logged with its
 * stack, and returned to the client as a generic 500 without internals.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'VALIDATION_ERROR', message, details);
export const unauthenticated = (message = 'Authentication required') => new AppError(401, 'UNAUTHENTICATED', message);
export const forbidden = (message = 'You do not have permission to perform this action') =>
  new AppError(403, 'FORBIDDEN', message);
/** Also used for cross-tenant lookups so the existence of foreign records is never revealed. */
export const notFound = (resource = 'Resource') => new AppError(404, 'NOT_FOUND', `${resource} not found`);
export const conflict = (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details);
export const unprocessable = (code: ErrorCode, message: string, details?: unknown) =>
  new AppError(422, code, message, details);
export const dependencyUnavailable = (message: string) => new AppError(503, 'DEPENDENCY_UNAVAILABLE', message);
