import http from 'node:http';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { closeRedis } from './lib/redis';
import { closeQueues } from './jobs/queues';
import { createApp } from './app';
import { createSocketServer } from './realtime/socket';

const app = createApp();
const server = http.createServer(app);
const io = env.REALTIME_ENABLED ? createSocketServer(server) : undefined;

server.keepAliveTimeout = 65_000; // longer than typical load-balancer idle timeouts
server.headersTimeout = 66_000;

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'WorkSphere API listening');
});

/**
 * Graceful shutdown: stop accepting connections, let in-flight requests
 * finish (bounded by a hard timeout), then close sockets, queues, Redis and
 * the database pool. Docker sends SIGTERM and waits `stop_grace_period`.
 */
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down API');
  const hardTimeout = setTimeout(() => {
    logger.error('graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, 20_000);
  hardTimeout.unref();

  await new Promise<void>((resolve) => server.close(() => resolve()));
  server.closeIdleConnections?.();
  await io?.close();
  await closeQueues();
  await closeRedis();
  await prisma.$disconnect();
  logger.info('API shut down cleanly');
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'unhandled promise rejection'));
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception; exiting');
  process.exit(1);
});
