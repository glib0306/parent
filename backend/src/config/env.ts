import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function str(name: string, fallback?: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    if (fallback === undefined) throw new Error(`Missing required environment variable ${name}`);
    return fallback;
  }
  return value;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (Number.isNaN(value)) throw new Error(`Environment variable ${name} must be a number`);
  return value;
}

const nodeEnv = str('NODE_ENV', 'development');

export const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: num('PORT', 4000),
  corsOrigins: str('CORS_ORIGINS', 'http://localhost:3000').split(',').map((s) => s.trim()).filter(Boolean),
  db: {
    host: str('DB_HOST', '127.0.0.1'),
    port: num('DB_PORT', 3306),
    user: str('DB_USER', 'root'),
    password: process.env.DB_PASSWORD || '',
    database: str('DB_NAME', 'slppcs_db'),
    connectionLimit: num('DB_CONNECTION_LIMIT', 10),
  },
  jwtAccessSecret: str('JWT_ACCESS_SECRET', 'change-me-access-secret-at-least-32-chars'),
  accessTokenTtlMinutes: num('ACCESS_TOKEN_TTL_MINUTES', 15),
  refreshTokenTtlDays: num('REFRESH_TOKEN_TTL_DAYS', 7),
  sessionIdleTimeoutMinutes: num('SESSION_IDLE_TIMEOUT_MINUTES', 60),
  cookieSecure: str('COOKIE_SECURE', 'false') === 'true',
  loginMaxFailedAttempts: num('LOGIN_MAX_FAILED_ATTEMPTS', 5),
  loginLockMinutes: num('LOGIN_LOCK_MINUTES', 15),
  ai: {
    url: str('AI_SERVICE_URL', 'http://127.0.0.1:5001'),
    key: str('AI_INTERNAL_KEY', 'dev-internal-key-change-me'),
    timeoutMs: num('AI_TIMEOUT_MS', 15000),
  },
  storageRoot: path.resolve(__dirname, '../..', str('STORAGE_ROOT', '../storage')),
  maxUploadBytes: num('MAX_UPLOAD_MB', 20) * 1024 * 1024,
  appUrl: str('APP_URL', 'http://localhost:3000'),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: num('SMTP_PORT', 587),
    secure: str('SMTP_SECURE', 'false') === 'true',
    user: process.env.SMTP_USER || '',
    password: process.env.SMTP_PASSWORD || '',
    from: str('SMTP_FROM', 'SLPPCS <no-reply@slppcs.local>'),
  },
  reportWorkerConcurrency: num('REPORT_WORKER_CONCURRENCY', 1),
};

if (env.isProduction && env.jwtAccessSecret.startsWith('change-me')) {
  throw new Error('JWT_ACCESS_SECRET must be set to a strong secret in production');
}
if (env.isProduction && env.ai.key.startsWith('dev-')) {
  throw new Error('AI_INTERNAL_KEY must be set in production');
}
