import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { z } from 'zod';
import { env, corsOrigins } from '../config/env';
import { prisma } from '../lib/prisma';
import { createRedis } from '../lib/redis';
import { logger } from '../lib/logger';
import { verifyAccessToken } from '../modules/auth/tokens';
import { getProjectAccess } from '../modules/projects/project.access';
import { attachServer, rooms } from './emitter';

interface SocketData {
  userId: string;
  sessionId: string;
}

const subscribeSchema = z.object({ organizationId: z.string().uuid(), projectId: z.string().uuid().optional() });

/**
 * Real-time transport (Socket.IO over WebSocket, long-polling fallback).
 * Security model:
 *  - The handshake must carry a valid access token for an active session.
 *  - Clients cannot join arbitrary rooms: `subscribe` re-checks organization
 *    membership and project read access on the server before joining.
 *  - Events carry ids and DTOs that the subscriber was already allowed to read.
 */
export function createSocketServer(httpServer: HttpServer) {
  const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(httpServer, {
    path: '/socket.io',
    cors: { origin: corsOrigins, credentials: true },
    serveClient: false,
  });

  if (env.QUEUES_ENABLED) {
    io.adapter(createAdapter(createRedis('socket-pub'), createRedis('socket-sub')));
  }

  io.use(async (socket, next) => {
    try {
      const token = (socket.handshake.auth?.token as string | undefined) ?? '';
      const claims = verifyAccessToken(token);
      const session = await prisma.session.findUnique({ where: { id: claims.sid }, select: { userId: true, revokedAt: true, expiresAt: true, user: { select: { status: true } } } });
      if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== claims.sub || session.user.status !== 'ACTIVE') {
        return next(new Error('unauthorized'));
      }
      socket.data = { userId: claims.sub, sessionId: claims.sid };
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const { userId } = socket.data as SocketData;
    void socket.join(rooms.user(userId));

    socket.on('subscribe', async (raw: unknown, ack?: (r: { ok: boolean; error?: string }) => void) => {
      const parsed = subscribeSchema.safeParse(raw);
      if (!parsed.success) return ack?.({ ok: false, error: 'invalid_payload' });
      const { organizationId, projectId } = parsed.data;
      try {
        const membership = await prisma.organizationMembership.findFirst({ where: { organizationId, userId, status: 'ACTIVE' }, select: { id: true, role: true } });
        if (!membership) return ack?.({ ok: false, error: 'not_found' });
        const tenant = { organizationId, membershipId: membership.id, role: membership.role };
        if (projectId) {
          await getProjectAccess(tenant, userId, projectId, 'read');
          await socket.join(rooms.project(projectId));
        } else {
          await socket.join(rooms.org(organizationId));
        }
        ack?.({ ok: true });
      } catch {
        ack?.({ ok: false, error: 'not_found' });
      }
    });

    socket.on('unsubscribe', async (raw: unknown) => {
      const parsed = subscribeSchema.safeParse(raw);
      if (!parsed.success) return;
      await socket.leave(parsed.data.projectId ? rooms.project(parsed.data.projectId) : rooms.org(parsed.data.organizationId));
    });
  });

  io.engine.on('connection_error', (err) => logger.debug({ err: err.message }, 'socket connection error'));
  attachServer(io);
  return io;
}
