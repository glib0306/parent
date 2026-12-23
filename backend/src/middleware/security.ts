import { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

const rateLimitBody = (message: string) => ({ error: { code: 'RATE_LIMITED', message } });

/** General API rate limit per IP. */
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.isTest ? 100000 : 300,
  headers: true,
  handler: (_req, res) => res.status(429).json(rateLimitBody('Too many requests, please slow down')),
});

/** Strict limit for credential endpoints (SEC-005). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 100000 : 30,
  headers: true,
  handler: (_req, res) => res.status(429).json(rateLimitBody('Too many attempts, please try again later')),
});

/**
 * CSRF defence for cookie-authenticated endpoints (SEC-017): browsers cannot send a custom
 * header cross-origin without a CORS preflight, which our CORS policy only allows for
 * configured origins.
 */
export function requireXhrHeader(req: Request, res: Response, next: NextFunction) {
  if (req.get('X-Requested-With') !== 'XMLHttpRequest') {
    res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Missing X-Requested-With header' } });
    return;
  }
  next();
}
