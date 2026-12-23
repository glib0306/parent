import http from 'http';
import https from 'https';
import { URL } from 'url';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

/**
 * Client for the internal Python AI service (section 14.2). Uses Node's http module so it
 * works on Node 12 without fetch. Calls are bounded by AI_TIMEOUT_MS so AI processing never
 * blocks ordinary requests for long (NFR-006).
 */
export function callAi<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const url = new URL(path, env.ai.url);
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise<T>((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method,
        timeout: env.ai.timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Key': env.ai.key,
          ...(payload ? { 'Content-Length': payload.length } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: unknown;
          try {
            json = text ? JSON.parse(text) : {};
          } catch {
            reject(new AppError(503, 'AI_UNAVAILABLE', 'AI service returned an invalid response'));
            return;
          }
          if (res.statusCode && res.statusCode >= 400) {
            logger.warn('AI service error', { path, status: res.statusCode, body: text.slice(0, 500) });
            reject(new AppError(503, 'AI_UNAVAILABLE', 'AI analysis is temporarily unavailable'));
            return;
          }
          resolve(json as T);
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('AI request timed out')));
    req.on('error', (err) => {
      logger.warn('AI service unreachable', { path, error: err.message });
      reject(new AppError(503, 'AI_UNAVAILABLE', 'AI analysis is temporarily unavailable'));
    });
    if (payload) req.write(payload);
    req.end();
  });
}
