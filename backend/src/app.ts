import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { env, corsOrigins } from './config/env';
import { requestId, httpLogger } from './middleware/requestContext';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { healthRouter } from './routes/health';
import { v1 } from './routes/v1';
import { webhooksRouter } from './modules/webhooks/webhooks.routes';
import { buildOpenApiDocument } from './docs/openapi';

/**
 * Express application factory. Kept free of `listen()` and process handlers so
 * tests (Supertest) can create isolated instances.
 */
export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  // Return 304s via strong validators only where we set them (tasks set ETag = version).
  app.set('etag', false);

  app.use(requestId);
  app.use(httpLogger);
  app.use(
    helmet({
      // The API serves JSON plus Swagger UI; CSP is relaxed only for /docs.
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || corsOrigins.includes(origin)),
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'ETag', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After'],
    }),
  );
  app.use(cookieParser());

  app.use(healthRouter);

  // Webhooks need the raw body for signature verification, so they are routed
  // before the JSON parser (the router applies express.raw itself).
  app.use('/api/v1/webhooks', webhooksRouter);
  app.use(express.json({ limit: '1mb' }));

  // Public API documentation (registered before the authenticated v1 router).
  const openapi = buildOpenApiDocument();
  app.get('/api/v1/openapi.json', (_req, res) => res.json(openapi));
  app.use('/api/v1', v1);
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'WorkSphere API', swaggerOptions: { persistAuthorization: true } }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
