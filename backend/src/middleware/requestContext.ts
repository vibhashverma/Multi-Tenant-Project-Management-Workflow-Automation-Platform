import type { RequestHandler } from 'express';
import crypto from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { logger } from '../lib/logger';
import { metrics } from '../lib/metrics';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Assigns a correlation id (accepting a well-formed inbound X-Request-Id so
 * ids propagate across services), attaches a child logger, and records the
 * request duration metric labelled by route template (not raw URL, to keep
 * label cardinality bounded and avoid leaking ids into metrics).
 */
export const requestId: RequestHandler = (req, res, next) => {
  const inbound = req.header('x-request-id');
  req.requestId = inbound && REQUEST_ID_PATTERN.test(inbound) ? inbound : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  const end = metrics.httpRequestDuration.startTimer();
  res.on('finish', () => {
    const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : 'unmatched';
    end({ method: req.method, route, status: String(res.statusCode) });
  });
  next();
};

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as unknown as { requestId: string }).requestId,
  customProps: (req) => ({
    requestId: (req as unknown as { requestId: string }).requestId,
    userId: (req as unknown as Express.Request).auth?.userId,
    organizationId: (req as unknown as Express.Request).tenant?.organizationId,
  }),
  customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
  serializers: {
    req: (req) => ({ method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
  autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/ready' || req.url === '/metrics' },
});
