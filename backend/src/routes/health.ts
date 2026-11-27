import { Router } from 'express';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { getRedis } from '../lib/redis';
import { registry } from '../lib/metrics';
import { safeEqual } from '../lib/crypto';
import { analyticsReady } from '../integrations/analyticsClient';
import { getStorage } from '../integrations/storage';

export const healthRouter = Router();

/** Liveness: the process is up and the event loop responds. No dependency checks. */
healthRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'worksphere-api', uptimeSeconds: Math.round(process.uptime()) });
});

async function timed(fn: () => Promise<unknown>) {
  const start = performance.now();
  try {
    await fn();
    return { ok: true, latencyMs: Math.round(performance.now() - start) };
  } catch (err) {
    return { ok: false, latencyMs: Math.round(performance.now() - start), error: (err as Error).message.slice(0, 200) };
  }
}

/**
 * Readiness: can this instance serve traffic? PostgreSQL is required. Redis
 * is reported but degraded-not-failed (the API keeps working without it; jobs
 * are buffered in the outbox). The analytics service is informational.
 */
healthRouter.get('/ready', async (_req, res) => {
  const [database, redis, analytics, storage] = await Promise.all([
    timed(() => prisma.$queryRaw`SELECT 1`),
    env.QUEUES_ENABLED
      ? timed(async () => {
          const r = getRedis();
          // First probe after start-up: give an in-progress connection up to 1 s instead of reporting a false outage.
          if (r.status === 'connecting' || r.status === 'connect' || r.status === 'wait') {
            await new Promise((res) => {
              r.once('ready', res);
              setTimeout(res, 1000).unref();
            });
          }
          return r.ping();
        })
      : Promise.resolve({ ok: true, latencyMs: 0, skipped: true }),
    timed(async () => {
      if (!(await analyticsReady())) throw new Error('not ready');
    }),
    timed(async () => {
      if (!(await getStorage().ready())) throw new Error('not ready');
    }),
  ]);
  const ready = database.ok;
  res.status(ready ? 200 : 503).json({
    status: ready ? (redis.ok && analytics.ok ? 'ready' : 'degraded') : 'not_ready',
    checks: { database, redis, analytics, storage },
  });
});

/** Prometheus metrics. Protected by METRICS_TOKEN when configured. */
healthRouter.get('/metrics', async (req, res) => {
  if (env.METRICS_TOKEN) {
    const token = req.header('authorization')?.replace(/^Bearer /, '') ?? '';
    if (!safeEqual(token, env.METRICS_TOKEN)) return res.status(401).end();
  }
  res.setHeader('Content-Type', registry.contentType);
  res.send(await registry.metrics());
});
