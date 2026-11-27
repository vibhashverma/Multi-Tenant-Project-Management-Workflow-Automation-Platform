import { Redis, type RedisOptions } from 'ioredis';
import { env } from '../config/env';
import { logger } from './logger';

/**
 * Redis connections. BullMQ requires `maxRetriesPerRequest: null` for its
 * blocking connections. `enableOfflineQueue: false` on the general client makes
 * commands fail fast during an outage instead of piling up in memory.
 */
const base: RedisOptions = {
  retryStrategy: (times) => Math.min(times * 200, 5000),
};

export function createRedis(name: string, opts: RedisOptions = {}): Redis {
  const client = new Redis(env.REDIS_URL, { ...base, connectionName: `worksphere:${name}`, ...opts });
  let down = false;
  client.on('error', (err) => {
    if (!down) logger.error({ redis: name, err: err.message }, 'redis connection error');
    down = true;
  });
  client.on('ready', () => {
    if (down) logger.info({ redis: name }, 'redis connection restored');
    down = false;
  });
  return client;
}

let shared: Redis | undefined;
export function getRedis(): Redis {
  shared ??= createRedis('general', { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  return shared;
}

export function bullConnection(name: string): Redis {
  return createRedis(name, { maxRetriesPerRequest: null });
}

export async function closeRedis(): Promise<void> {
  if (shared) {
    const c = shared;
    shared = undefined;
    await c.quit().catch(() => c.disconnect());
  }
}
