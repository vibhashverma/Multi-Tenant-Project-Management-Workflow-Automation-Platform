import type { Server } from 'socket.io';
import { Emitter } from '@socket.io/redis-emitter';
import { env } from '../config/env';
import { createRedis } from '../lib/redis';
import { logger } from '../lib/logger';

/**
 * Process-agnostic real-time emitter.
 *  - Inside the API process: emits through the Socket.IO server (which, via
 *    the Redis adapter, fans out to every API replica).
 *  - Inside the worker process: emits through @socket.io/redis-emitter, which
 *    publishes on the same Redis channel the adapter listens to.
 * Rooms: org:<id>, project:<id>, user:<id>. Joining is authorised server-side.
 */
let io: Server | undefined;
let emitter: Emitter | undefined;

export function attachServer(server: Server) {
  io = server;
}

function target() {
  if (io) return io;
  if (!env.REALTIME_ENABLED || !env.QUEUES_ENABLED) return undefined;
  emitter ??= new Emitter(createRedis('realtime-emitter'));
  return emitter;
}

export const rooms = {
  org: (id: string) => `org:${id}`,
  project: (id: string) => `project:${id}`,
  user: (id: string) => `user:${id}`,
};

export function emitTo(room: string | string[], event: string, payload: unknown) {
  try {
    target()?.to(room).emit(event, payload);
  } catch (err) {
    // Real-time delivery is best-effort; clients re-fetch on reconnect.
    logger.warn({ err: (err as Error).message, event }, 'realtime emit failed');
  }
}
