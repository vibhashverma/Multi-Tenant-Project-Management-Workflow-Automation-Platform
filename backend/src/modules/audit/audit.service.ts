import type { Prisma } from '@prisma/client';
import { prisma, type Tx } from '../../lib/prisma';

export interface AuditInput {
  organizationId?: string | null;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
}

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

export function requestMeta(req: { ip?: string; requestId?: string; header(name: string): string | undefined }): RequestMeta {
  return { ip: req.ip, userAgent: req.header('user-agent')?.slice(0, 400), requestId: req.requestId };
}

/**
 * Append an audit record. Pass the transaction client so the audit row commits
 * (or rolls back) atomically with the change it describes. The table is
 * append-only at the database level (trigger blocks UPDATE/DELETE).
 * Never put secrets or tokens in `metadata`.
 */
export async function recordAudit(input: AuditInput, meta: RequestMeta = {}, db: Tx | typeof prisma = prisma) {
  await db.auditLog.create({
    data: {
      organizationId: input.organizationId ?? null,
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata ?? {},
      ipAddress: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
      requestId: meta.requestId ?? null,
    },
  });
}
