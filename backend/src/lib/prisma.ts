import { PrismaClient } from '@prisma/client';
import { env, isProduction } from '../config/env';
import { logger } from './logger';
import { metrics } from './metrics';

const SLOW_QUERY_MS = 200;

function createClient() {
  const base = new PrismaClient({
    log: [
      { emit: 'event', level: 'warn' },
      { emit: 'event', level: 'error' },
    ],
  });
  base.$on('warn', (e) => logger.warn({ prisma: e.message }, 'prisma warning'));
  base.$on('error', (e) => logger.error({ prisma: e.message }, 'prisma error'));

  // Query timing feeds the slow-query log and the db_query_duration histogram,
  // which are the first signals used in the "database latency" incident drill.
  return base.$extends({
    query: {
      async $allOperations({ model, operation, args, query }) {
        const start = performance.now();
        const chaos = isProduction ? 0 : chaosState.dbLatencyMs;
        if (chaos > 0) await new Promise((r) => setTimeout(r, chaos));
        try {
          return await query(args);
        } finally {
          const ms = performance.now() - start;
          metrics.dbQueryDuration.observe({ model: model ?? 'raw', operation }, ms / 1000);
          if (ms > SLOW_QUERY_MS) logger.warn({ model, operation, durationMs: Math.round(ms) }, 'slow database query');
        }
      },
    },
  });
}

/** Incident-drill knob (never active in production). Initialised from CHAOS_DB_LATENCY_MS. */
export const chaosState = { dbLatencyMs: env.CHAOS_DB_LATENCY_MS };

export type Db = ReturnType<typeof createClient>;
/** Transaction client type (what `prisma.$transaction(async (tx) => …)` receives). */
export type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

const globalRef = globalThis as unknown as { __prisma?: Db };
export const prisma: Db = globalRef.__prisma ?? createClient();
if (!isProduction) globalRef.__prisma = prisma;
