import { Router } from 'express';
import { asyncHandler } from '../../lib/http';
import { authenticate } from '../../middleware/authenticate';
import { authRateLimit } from '../../middleware/rateLimit';
import { verifyOrigin } from '../../middleware/origin';
import { authController as c } from './auth.controller';

export const authRouter = Router();

// Credential endpoints: strict per-IP rate limit (brute-force protection).
authRouter.post('/register', authRateLimit, asyncHandler(c.register));
authRouter.post('/login', authRateLimit, asyncHandler(c.login));
authRouter.post('/forgot-password', authRateLimit, asyncHandler(c.forgotPassword));
authRouter.post('/reset-password', authRateLimit, asyncHandler(c.resetPassword));

// Cookie-authenticated endpoints additionally verify the Origin header (CSRF defence in depth on top of SameSite=Lax).
authRouter.post('/refresh', verifyOrigin, asyncHandler(c.refresh));
authRouter.post('/logout', verifyOrigin, asyncHandler(c.logout));

authRouter.post('/logout-all', authenticate, asyncHandler(c.logoutAll));
authRouter.get('/me', authenticate, asyncHandler(c.me));
authRouter.patch('/me', authenticate, asyncHandler(c.updateMe));
authRouter.post('/change-password', authenticate, asyncHandler(c.changePassword));
authRouter.get('/sessions', authenticate, asyncHandler(c.sessions));
authRouter.delete('/sessions/:sessionId', authenticate, asyncHandler(c.revokeSession));
