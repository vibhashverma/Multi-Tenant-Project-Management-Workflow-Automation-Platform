import pino from 'pino';
import { env } from '../config/env';

/**
 * Structured JSON logger. Credentials are redacted at the logger level so a
 * careless `logger.info({ req })` can never leak a token or password.
 */
export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  base: { service: process.env.SERVICE_NAME ?? 'worksphere-api', env: env.NODE_ENV },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.passwordHash',
      '*.token',
      '*.accessToken',
      '*.refreshToken',
      '*.secret',
      'password',
      'token',
      'accessToken',
      'refreshToken',
    ],
    censor: '[REDACTED]',
  },
});

export type Logger = typeof logger;
