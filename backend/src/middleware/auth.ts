import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { queryOne } from '../database/pool';
import { AppError, forbidden, unauthenticated } from '../utils/errors';
import { asyncHandler } from '../utils/http';

export interface AuthContext {
  userId: number;
  sessionId: number;
  schoolId: number | null;
  roles: string[];
  permissions: string[];
  teacherId: number | null;
  parentId: number | null;
  studentId: number | null;
  /** Set from the database on every request (FR-013). */
  mustChangePassword?: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface TokenPayload {
  sub: string;
  sid: number;
  sch: number | null;
  roles: string[];
  perms: string[];
  tid: number | null;
  pid: number | null;
  stid: number | null;
}

export function signAccessToken(ctx: AuthContext): string {
  const payload: TokenPayload = {
    sub: String(ctx.userId),
    sid: ctx.sessionId,
    sch: ctx.schoolId,
    roles: ctx.roles,
    perms: ctx.permissions,
    tid: ctx.teacherId,
    pid: ctx.parentId,
    stid: ctx.studentId,
  };
  return jwt.sign(payload, env.jwtAccessSecret, { expiresIn: `${env.accessTokenTtlMinutes}m`, algorithm: 'HS256' });
}

/** FR-009/FR-010/SEC-002: verifies the bearer token and that its session is still live. */
export const authenticate = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.get('Authorization') || '';
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) throw unauthenticated();
  let payload: TokenPayload;
  try {
    payload = jwt.verify(match[1], env.jwtAccessSecret, { algorithms: ['HS256'] }) as unknown as TokenPayload;
  } catch {
    throw unauthenticated('Session expired or invalid');
  }
  const session = await queryOne(
    `SELECT s.id, u.must_change_password FROM user_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP() AND u.status = 'active'`,
    [payload.sid, Number(payload.sub)],
  );
  if (!session) throw unauthenticated('Session has ended');
  req.auth = {
    userId: Number(payload.sub),
    sessionId: payload.sid,
    schoolId: payload.sch,
    roles: payload.roles,
    permissions: payload.perms,
    teacherId: payload.tid,
    parentId: payload.pid,
    studentId: payload.stid,
    mustChangePassword: Boolean(session.must_change_password),
  };
  next();
});

/** FR-013/SEC-004: until a temporary password is replaced only /auth/* endpoints are usable. */
export function passwordChangeGate(req: Request, _res: Response, next: NextFunction) {
  if (req.auth && req.auth.mustChangePassword && !req.path.startsWith('/auth/')) {
    return next(new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your temporary password before continuing'));
  }
  next();
}

export function auth(req: Request): AuthContext {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}

export const hasRole = (ctx: AuthContext, ...roles: string[]) => roles.some((r) => ctx.roles.includes(r));
export const hasPermission = (ctx: AuthContext, perm: string) => ctx.roles.includes('super_admin') || ctx.permissions.includes(perm);

export function requirePermission(...perms: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const ctx = req.auth;
    if (!ctx) return next(unauthenticated());
    if (!perms.some((p) => hasPermission(ctx, p))) return next(forbidden());
    next();
  };
}

export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const ctx = req.auth;
    if (!ctx) return next(unauthenticated());
    if (!ctx.roles.includes('super_admin') && !hasRole(ctx, ...roles)) return next(forbidden());
    next();
  };
}

/** School id the caller acts in. Super admins may pass ?schoolId=. */
export function schoolScope(req: Request): number {
  const ctx = auth(req);
  if (ctx.roles.includes('super_admin')) {
    const requested = Number(req.query.schoolId || (req.body && req.body.schoolId) || ctx.schoolId || 0);
    if (!requested) throw forbidden('schoolId is required for platform administrators');
    return requested;
  }
  if (!ctx.schoolId) throw forbidden();
  return ctx.schoolId;
}
