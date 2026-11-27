import { env } from '../config/env';
import { logger } from '../lib/logger';
import { AppError, dependencyUnavailable } from '../lib/errors';

export type AnalyticsEndpoint = 'project-health' | 'workload' | 'cycle-time' | 'delivery' | 'overdue' | 'productivity';

const RETRYABLE_STATUS = new Set([502, 503, 504]);
const MAX_ATTEMPTS = 3;

/**
 * HTTP client for the FastAPI analytics service.
 *  - Authenticates with a shared service token (Authorization: Bearer).
 *  - Hard timeout per attempt (ANALYTICS_TIMEOUT_MS).
 *  - Retries network errors / 502-504 with jittered backoff. Retrying is safe:
 *    analytics endpoints are pure computations with no side effects.
 *  - 4xx responses are not retried and surface as 502 (our request was wrong,
 *    which is a bug on our side, not the user's).
 */
export async function callAnalytics<T>(endpoint: AnalyticsEndpoint, body: unknown, requestId?: string): Promise<T> {
  const url = `${env.ANALYTICS_SERVICE_URL}/api/v1/analytics/${endpoint}`;
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${env.ANALYTICS_SERVICE_TOKEN}`,
          ...(requestId ? { 'x-request-id': requestId } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(env.ANALYTICS_TIMEOUT_MS),
      });
      if (res.ok) return (await res.json()) as T;
      if (RETRYABLE_STATUS.has(res.status)) {
        lastError = new Error(`analytics service responded ${res.status}`);
      } else {
        const text = await res.text().catch(() => '');
        logger.error({ endpoint, status: res.status, body: text.slice(0, 500) }, 'analytics service rejected request');
        throw new AppError(502, 'DEPENDENCY_UNAVAILABLE', 'Analytics service rejected the request');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      lastError = err;
    }
    if (attempt < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, 200 * 2 ** attempt + Math.random() * 100));
  }
  logger.error({ endpoint, err: (lastError as Error)?.message }, 'analytics service unavailable');
  throw dependencyUnavailable('Analytics service is temporarily unavailable. Please retry shortly.');
}

export async function analyticsReady(): Promise<boolean> {
  try {
    const res = await fetch(`${env.ANALYTICS_SERVICE_URL}/ready`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}
