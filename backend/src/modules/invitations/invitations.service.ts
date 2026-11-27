import type { OrgRole } from '@prisma/client';
import { ASSIGNABLE_ROLES } from '@worksphere/shared';
import { prisma } from '../../lib/prisma';
import { AppError, conflict, forbidden, notFound, unauthenticated } from '../../lib/errors';
import { randomToken, sha256 } from '../../lib/crypto';
import { buildMeta, toSkipTake, type Pagination } from '../../lib/pagination';
import { logger } from '../../lib/logger';
import { enqueueEmail } from '../../jobs/queues';
import { invitationEmail } from '../../integrations/email/templates';
import { recordAudit, type RequestMeta } from '../audit/audit.service';
import { hashPassword } from '../auth/password';
import { invalidateMembershipCache } from '../../middleware/tenant';
import { passwordSchema, nameSchema } from '../auth/auth.schemas';

const INVITATION_TTL_DAYS = 7;

const publicSelect = {
  id: true,
  email: true,
  role: true,
  status: true,
  expiresAt: true,
  acceptedAt: true,
  createdAt: true,
  invitedBy: { select: { id: true, name: true } },
} as const;

async function sendInvitationEmail(invitationId: string, token: string, attempt: number) {
  const inv = await prisma.invitation.findUniqueOrThrow({
    where: { id: invitationId },
    include: { organization: { select: { name: true } }, invitedBy: { select: { name: true } } },
  });
  const mail = invitationEmail({ organizationName: inv.organization.name, inviterName: inv.invitedBy.name, role: inv.role, token });
  const key = `invitation:${inv.id}:${attempt}`;
  try {
    await enqueueEmail({ kind: 'direct', to: inv.email, ...mail, idempotencyKey: key }, key);
  } catch (err) {
    // The invitation still exists and can be re-sent; do not fail the request.
    logger.error({ err: (err as Error).message, invitationId }, 'could not enqueue invitation e-mail');
  }
}

/** Mark PENDING invitations past their expiry as EXPIRED (lazy, on read). */
async function expireStale(organizationId?: string) {
  await prisma.invitation.updateMany({
    where: { status: 'PENDING', expiresAt: { lt: new Date() }, ...(organizationId ? { organizationId } : {}) },
    data: { status: 'EXPIRED' },
  });
}

export const invitationsService = {
  async create(tenant: Express.TenantContext, actorId: string, input: { email: string; role: OrgRole }, meta: RequestMeta) {
    if (!ASSIGNABLE_ROLES[tenant.role].includes(input.role)) throw forbidden(`Your role cannot invite ${input.role}`);
    await expireStale(tenant.organizationId);

    const existingMember = await prisma.organizationMembership.findFirst({
      where: { organizationId: tenant.organizationId, status: 'ACTIVE', user: { email: input.email } },
      select: { id: true },
    });
    if (existingMember) throw conflict('This person is already a member of the organization');

    const token = randomToken();
    // The partial unique index (organization_id, email) WHERE status='PENDING'
    // turns a concurrent duplicate invite into a P2002 → 409.
    const invitation = await prisma.$transaction(async (tx) => {
      const inv = await tx.invitation.create({
        data: {
          organizationId: tenant.organizationId,
          email: input.email,
          role: input.role,
          tokenHash: sha256(token),
          invitedById: actorId,
          expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86400_000),
        },
        select: publicSelect,
      });
      await recordAudit(
        {
          organizationId: tenant.organizationId,
          actorId,
          action: 'invitation.created',
          entityType: 'invitation',
          entityId: inv.id,
          metadata: { email: input.email, role: input.role },
        },
        meta,
        tx,
      );
      return inv;
    });
    await sendInvitationEmail(invitation.id, token, 1);
    return invitation;
  },

  async list(organizationId: string, q: Pagination & { status?: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED' }) {
    await expireStale(organizationId);
    const where = { organizationId, ...(q.status ? { status: q.status } : {}) };
    const [items, total] = await Promise.all([
      prisma.invitation.findMany({ where, orderBy: { createdAt: 'desc' }, select: publicSelect, ...toSkipTake(q) }),
      prisma.invitation.count({ where }),
    ]);
    return { items, meta: buildMeta(q, total) };
  },

  async revoke(tenant: Express.TenantContext, actorId: string, invitationId: string, meta: RequestMeta) {
    const r = await prisma.invitation.updateMany({
      where: { id: invitationId, organizationId: tenant.organizationId, status: 'PENDING' },
      data: { status: 'REVOKED' },
    });
    if (r.count === 0) throw notFound('Pending invitation');
    await recordAudit(
      { organizationId: tenant.organizationId, actorId, action: 'invitation.revoked', entityType: 'invitation', entityId: invitationId },
      meta,
    );
  },

  /** Issue a fresh token (old link stops working) and re-send. */
  async resend(tenant: Express.TenantContext, actorId: string, invitationId: string, meta: RequestMeta) {
    const inv = await prisma.invitation.findFirst({
      where: { id: invitationId, organizationId: tenant.organizationId, status: 'PENDING' },
    });
    if (!inv) throw notFound('Pending invitation');
    const token = randomToken();
    await prisma.invitation.update({
      where: { id: inv.id },
      data: { tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86400_000) },
    });
    const attempt = (await prisma.auditLog.count({ where: { entityId: inv.id, action: 'invitation.resent' } })) + 2;
    await recordAudit(
      { organizationId: tenant.organizationId, actorId, action: 'invitation.resent', entityType: 'invitation', entityId: inv.id },
      meta,
    );
    await sendInvitationEmail(inv.id, token, attempt);
  },

  /** Public lookup used by the invitation-acceptance page. Reveals only what the invitee needs. */
  async preview(token: string) {
    await expireStale();
    const inv = await prisma.invitation.findUnique({
      where: { tokenHash: sha256(token) },
      include: { organization: { select: { name: true } }, invitedBy: { select: { name: true } } },
    });
    if (!inv) throw notFound('Invitation');
    const accountExists = Boolean(await prisma.user.findUnique({ where: { email: inv.email }, select: { id: true } }));
    return {
      email: inv.email,
      role: inv.role,
      status: inv.status,
      expiresAt: inv.expiresAt,
      organizationName: inv.organization.name,
      inviterName: inv.invitedBy.name,
      accountExists,
    };
  },

  /**
   * Accept an invitation.
   *  - Signed-in user: their e-mail must match the invitation's e-mail.
   *  - New user: supply name + password; the account is created in the same transaction.
   *  - Existing user not signed in: must sign in first (401).
   */
  async accept(token: string, auth: Express.AuthContext | undefined, body: { name?: string; password?: string }, meta: RequestMeta) {
    const inv = await prisma.invitation.findUnique({ where: { tokenHash: sha256(token) } });
    if (!inv) throw notFound('Invitation');
    if (inv.status !== 'PENDING' || inv.expiresAt < new Date()) {
      throw new AppError(410, 'CONFLICT', `This invitation is no longer valid (${inv.expiresAt < new Date() ? 'EXPIRED' : inv.status})`);
    }

    const existingUser = await prisma.user.findUnique({ where: { email: inv.email } });
    let newUser: { name: string; passwordHash: string } | undefined;
    if (auth) {
      if (auth.email !== inv.email) throw forbidden('This invitation was sent to a different e-mail address');
    } else if (existingUser) {
      throw unauthenticated('Sign in with the invited e-mail address to accept this invitation');
    } else {
      const name = nameSchema.parse(body.name);
      const password = passwordSchema.parse(body.password);
      newUser = { name, passwordHash: await hashPassword(password) };
    }
    const createdUser = Boolean(newUser);

    // Claiming the invitation, creating the account (if needed) and the
    // membership are one unit: either all happen or none do.
    const { membership, userId } = await prisma.$transaction(async (tx) => {
      const claimed = await tx.invitation.updateMany({
        where: { id: inv.id, status: 'PENDING' },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
      });
      if (claimed.count !== 1) throw conflict('This invitation has already been used');
      const userId = newUser
        ? (await tx.user.create({ data: { email: inv.email, ...newUser } })).id
        : (auth as Express.AuthContext).userId;
      const m = await tx.organizationMembership.upsert({
        where: { organizationId_userId: { organizationId: inv.organizationId, userId } },
        create: { organizationId: inv.organizationId, userId, role: inv.role },
        update: { status: 'ACTIVE', role: inv.role, removedAt: null },
      });
      await recordAudit(
        {
          organizationId: inv.organizationId,
          actorId: userId,
          action: 'invitation.accepted',
          entityType: 'invitation',
          entityId: inv.id,
          metadata: { role: inv.role, createdUser },
        },
        meta,
        tx,
      );
      invalidateMembershipCache(inv.organizationId);
      return { membership: m, userId };
    });
    return { organizationId: inv.organizationId, role: membership.role, userId, createdUser };
  },
};
