import express, { Router } from 'express';
import { asyncHandler, ok } from '../../lib/http';
import { notFound } from '../../lib/errors';
import { ingestWebhook, verifySignature, SIGNATURE_HEADER, SUPPORTED_PROVIDERS } from './webhooks.service';

/**
 * Inbound webhooks. The raw body is captured (not JSON-parsed) because the
 * HMAC must be computed over the exact bytes the sender signed.
 */
export const webhooksRouter = Router();
webhooksRouter.post(
  '/:provider',
  express.raw({ type: '*/*', limit: '256kb' }),
  asyncHandler(async (req, res) => {
    const provider = String(req.params.provider);
    if (!(SUPPORTED_PROVIDERS as readonly string[]).includes(provider)) throw notFound('Webhook provider');
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    verifySignature(req.header(SIGNATURE_HEADER), raw);
    return ok(res, await ingestWebhook(provider, raw));
  }),
);
