import type { Prisma } from '@prisma/client';
import type { Tx } from '../../lib/prisma';

export interface ActivityInput {
  organizationId: string;
  projectId?: string | null;
  taskId?: string | null;
  actorId?: string | null;
  type: string;
  payload?: Prisma.InputJsonValue;
}

/** Append to the business activity timeline inside the caller's transaction. */
export async function recordActivity(tx: Tx, input: ActivityInput) {
  await tx.activityEvent.create({
    data: {
      organizationId: input.organizationId,
      projectId: input.projectId ?? null,
      taskId: input.taskId ?? null,
      actorId: input.actorId ?? null,
      type: input.type,
      payload: input.payload ?? {},
    },
  });
}
