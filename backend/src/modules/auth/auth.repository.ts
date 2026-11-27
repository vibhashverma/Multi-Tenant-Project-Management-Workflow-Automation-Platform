import { prisma, type Tx } from '../../lib/prisma';

type Db = Tx | typeof prisma;

export const authRepository = {
  findUserByEmail(email: string, db: Db = prisma) {
    return db.user.findUnique({ where: { email } });
  },

  findUserById(id: string, db: Db = prisma) {
    return db.user.findUnique({ where: { id } });
  },

  createSession(data: { userId: string; userAgent?: string; ipAddress?: string; expiresAt: Date }, db: Db = prisma) {
    return db.session.create({ data: { ...data, userAgent: data.userAgent?.slice(0, 400) } });
  },

  createRefreshToken(data: { sessionId: string; tokenHash: string; expiresAt: Date }, db: Db = prisma) {
    return db.refreshToken.create({ data });
  },

  findRefreshToken(tokenHash: string, db: Db = prisma) {
    return db.refreshToken.findUnique({
      where: { tokenHash },
      include: { session: { include: { user: true } } },
    });
  },

  /** Atomically consume a refresh token. Returns false if it was already used (race or replay). */
  async consumeRefreshToken(id: string, db: Db = prisma): Promise<boolean> {
    const r = await db.refreshToken.updateMany({ where: { id, usedAt: null, revokedAt: null }, data: { usedAt: new Date() } });
    return r.count === 1;
  },

  linkReplacement(id: string, replacedById: string, db: Db = prisma) {
    return db.refreshToken.update({ where: { id }, data: { replacedById } });
  },

  async revokeSession(sessionId: string, reason: string, db: Db = prisma) {
    const now = new Date();
    await db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: now, revokedReason: reason } });
    await db.refreshToken.updateMany({ where: { sessionId, revokedAt: null }, data: { revokedAt: now } });
  },

  async revokeAllSessions(userId: string, reason: string, db: Db = prisma, exceptSessionId?: string) {
    const sessions = await db.session.findMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      select: { id: true },
    });
    for (const s of sessions) await this.revokeSession(s.id, reason, db);
    return sessions.length;
  },

  listActiveSessions(userId: string) {
    return prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });
  },

  memberships(userId: string) {
    return prisma.organizationMembership.findMany({
      where: { userId, status: 'ACTIVE', organization: { status: 'ACTIVE' } },
      orderBy: { createdAt: 'asc' },
      select: { role: true, organization: { select: { id: true, name: true, slug: true } } },
    });
  },
};
