import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env';
import { execute, queryOne, transaction } from '../database/pool';
import { auth, signAccessToken, schoolScope } from '../middleware/auth';
import { audit, logActivity } from '../services/audit.service';
import { createUser, hashPassword, loadAuthUser, toAuthContext } from '../services/user.service';
import { AppError, badRequest, forbidden, unauthenticated } from '../utils/errors';
import { created, ok } from '../utils/http';
import { addDays, addMinutes, toSqlDateTime } from '../utils/dates';
import { passwordPolicyError, randomToken, sha256 } from '../utils/security';
import { logger } from '../utils/logger';
import { ROLES } from '../models/rbac';
import { decryptSecret, encryptSecret, generateSecret, otpauthUrl, verifyTotp } from '../utils/totp';
import { sendEmail } from '../services/email.service';

export const REFRESH_COOKIE = 'slppcs_rt';
const COOKIE_PATH = '/api/v1/auth';
// Pre-computed hash so failed lookups take as long as real comparisons (no user enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-0', 4);

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'strict',
    path: COOKIE_PATH,
    maxAge: env.refreshTokenTtlDays * 86400000,
  });
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH, httpOnly: true, sameSite: 'strict', secure: env.cookieSecure });
}

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(191),
  password: z.string().min(1).max(128),
  mfaCode: z.string().trim().max(10).optional(),
});

export async function login(req: Request, res: Response) {
  const { email, password, mfaCode } = req.body as z.infer<typeof loginSchema>;
  const user = await queryOne(
    `SELECT id, school_id, password_hash, status, failed_login_count, locked_until, mfa_enabled, mfa_secret FROM users WHERE email = ?`,
    [email],
  );
  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    await logActivity(req, null, null, 'login', false, `unknown email`);
    throw unauthenticated('Invalid email or password');
  }
  if (user.locked_until && new Date(user.locked_until.replace(' ', 'T') + 'Z') > new Date()) {
    await logActivity(req, user.id, user.school_id, 'login', false, 'account locked');
    throw new AppError(401, 'UNAUTHENTICATED', 'Too many failed attempts. Please try again later.');
  }
  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    const failed = user.failed_login_count + 1;
    const lock = failed >= env.loginMaxFailedAttempts;
    await execute(`UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?`, [
      lock ? 0 : failed,
      lock ? toSqlDateTime(addMinutes(new Date(), env.loginLockMinutes)) : null,
      user.id,
    ]);
    await logActivity(req, user.id, user.school_id, 'login', false, lock ? 'locked after repeated failures' : 'bad password');
    if (lock) await audit(req, 'auth.account_locked', 'user', user.id);
    throw unauthenticated('Invalid email or password');
  }
  if (user.status !== 'active') {
    await logActivity(req, user.id, user.school_id, 'login', false, `status ${user.status}`);
    throw unauthenticated('This account is not active. Contact your school administrator.');
  }
  if (user.school_id) {
    const school = await queryOne(`SELECT is_active FROM schools WHERE id = ?`, [user.school_id]);
    if (!school || !school.is_active) {
      await logActivity(req, user.id, user.school_id, 'login', false, 'school inactive');
      throw unauthenticated('The school account is not active. Contact your school administrator.');
    }
  }
  // SEC-005: second factor for accounts that enabled MFA.
  if (user.mfa_enabled) {
    if (!mfaCode) throw new AppError(401, 'MFA_REQUIRED', 'Enter the 6-digit code from your authenticator app');
    const secret = user.mfa_secret ? decryptSecret(user.mfa_secret) : null;
    if (!secret || !verifyTotp(secret, mfaCode)) {
      await logActivity(req, user.id, user.school_id, 'login', false, 'invalid MFA code');
      throw new AppError(401, 'MFA_INVALID', 'The verification code is incorrect');
    }
  }

  const authUser = await loadAuthUser(user.id);
  if (!authUser) throw unauthenticated();
  const refreshToken = randomToken();
  const now = new Date();
  const session = await execute(
    `INSERT INTO user_sessions (user_id, refresh_token_hash, ip_address, user_agent, expires_at, last_used_at) VALUES (?,?,?,?,?,?)`,
    [user.id, sha256(refreshToken), req.ip, (req.get('User-Agent') || '').slice(0, 255),
      toSqlDateTime(addDays(now, env.refreshTokenTtlDays)), toSqlDateTime(now)],
  );
  await execute(`UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = ? WHERE id = ?`, [toSqlDateTime(now), user.id]);
  await logActivity(req, user.id, user.school_id, 'login', true);
  setRefreshCookie(res, refreshToken);
  ok(res, { accessToken: signAccessToken(toAuthContext(authUser, session.insertId)), user: authUser });
}

/** Rotates the refresh token (SEC-002) and enforces idle timeout (FR-015). */
export async function refresh(req: Request, res: Response) {
  const token = req.cookies ? req.cookies[REFRESH_COOKIE] : undefined;
  if (!token) throw unauthenticated('No active session');
  const session = await queryOne(
    `SELECT s.id, s.user_id, s.last_used_at FROM user_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.refresh_token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP() AND u.status = 'active'
        AND (u.school_id IS NULL OR EXISTS (SELECT 1 FROM schools sc WHERE sc.id = u.school_id AND sc.is_active = 1))`,
    [sha256(token)],
  );
  if (!session) {
    clearRefreshCookie(res);
    throw unauthenticated('Session has ended');
  }
  const lastUsed = new Date(String(session.last_used_at).replace(' ', 'T') + 'Z');
  if (Date.now() - lastUsed.getTime() > env.sessionIdleTimeoutMinutes * 60000) {
    await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ?`, [session.id]);
    clearRefreshCookie(res);
    throw unauthenticated('Session expired due to inactivity');
  }
  const authUser = await loadAuthUser(session.user_id);
  if (!authUser) throw unauthenticated();
  const next = randomToken();
  await execute(`UPDATE user_sessions SET refresh_token_hash = ?, last_used_at = UTC_TIMESTAMP() WHERE id = ?`, [sha256(next), session.id]);
  setRefreshCookie(res, next);
  ok(res, { accessToken: signAccessToken(toAuthContext(authUser, session.id)), user: authUser });
}

export async function logout(req: Request, res: Response) {
  const token = req.cookies ? req.cookies[REFRESH_COOKIE] : undefined;
  if (token) {
    await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE refresh_token_hash = ? AND revoked_at IS NULL`, [sha256(token)]);
  }
  if (req.auth) {
    await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE id = ? AND revoked_at IS NULL`, [req.auth.sessionId]);
    await logActivity(req, req.auth.userId, req.auth.schoolId, 'logout', true);
  }
  clearRefreshCookie(res);
  ok(res, { ok: true });
}

export async function me(req: Request, res: Response) {
  const user = await loadAuthUser(auth(req).userId);
  if (!user) throw unauthenticated();
  ok(res, user);
}

export const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email().max(191) });

export async function forgotPassword(req: Request, res: Response) {
  const { email } = req.body as z.infer<typeof forgotSchema>;
  const user = await queryOne(`SELECT id, school_id, email FROM users WHERE email = ? AND status = 'active'`, [email]);
  if (user) {
    const token = randomToken();
    await execute(`INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?,?,?)`, [
      user.id, sha256(token), toSqlDateTime(addMinutes(new Date(), 60)),
    ]);
    await logActivity(req, user.id, user.school_id, 'password_reset_requested', true);
    const url = `${env.appUrl}/reset-password?token=${token}`;
    // Sent by e-mail when SMTP is configured (FR-169). In development the link is also logged so the
    // flow can be exercised without a mail server; it is never returned in the HTTP response.
    const status = await sendEmail(user.email, 'Reset your SLPPCS password',
      `A password reset was requested for your account.\n\nOpen this link within 60 minutes to choose a new password:\n${url}\n\nIf you did not request this, ignore this e-mail.`);
    if (!env.isProduction && status !== 'sent') logger.info('Password reset link (dev only)', { url });
  }
  ok(res, { ok: true });
}

export const resetSchema = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(128) });

export async function resetPassword(req: Request, res: Response) {
  const { token, password } = req.body as z.infer<typeof resetSchema>;
  const policy = passwordPolicyError(password);
  if (policy) throw badRequest(policy, [{ path: 'password', message: policy }]);
  const row = await queryOne(
    `SELECT id, user_id FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()`,
    [sha256(token)],
  );
  if (!row) throw badRequest('This reset link is invalid or has expired');
  const hash = await hashPassword(password);
  await transaction(async (conn) => {
    await execute(`UPDATE users SET password_hash = ?, password_changed_at = UTC_TIMESTAMP(), must_change_password = 0, failed_login_count = 0, locked_until = NULL WHERE id = ?`, [hash, row.user_id], conn);
    await execute(`UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP() WHERE id = ?`, [row.id], conn);
    await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL`, [row.user_id], conn);
  });
  await audit(req, 'auth.password_reset', 'user', row.user_id);
  ok(res, { ok: true });
}

export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(1).max(128) });

export async function changePassword(req: Request, res: Response) {
  const ctx = auth(req);
  const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;
  const user = await queryOne(`SELECT password_hash FROM users WHERE id = ?`, [ctx.userId]);
  if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
    throw badRequest('Current password is incorrect', [{ path: 'currentPassword', message: 'Incorrect password' }]);
  }
  const policy = passwordPolicyError(newPassword);
  if (policy) throw badRequest(policy, [{ path: 'newPassword', message: policy }]);
  if (newPassword === currentPassword) throw badRequest('Choose a password different from the current one', [{ path: 'newPassword', message: 'Must differ from the current password' }]);
  await execute(`UPDATE users SET password_hash = ?, password_changed_at = UTC_TIMESTAMP(), must_change_password = 0 WHERE id = ?`, [await hashPassword(newPassword), ctx.userId]);
  // Sign out every other session.
  await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND id <> ? AND revoked_at IS NULL`, [ctx.userId, ctx.sessionId]);
  await audit(req, 'auth.password_changed', 'user', ctx.userId);
  // The access token carries no must-change flag (it is read from the DB per request), so the
  // current token keeps working; return the refreshed user for the client.
  ok(res, { ok: true, user: await loadAuthUser(ctx.userId) });
}

// --- MFA (SEC-005) -------------------------------------------------------------------------------

/** Starts enrolment: stores a pending secret (not yet enabled) and returns it for the authenticator app. */
export async function mfaSetup(req: Request, res: Response) {
  const ctx = auth(req);
  const user = await queryOne(`SELECT email, mfa_enabled FROM users WHERE id = ?`, [ctx.userId]);
  if (!user) throw unauthenticated();
  if (user.mfa_enabled) throw badRequest('Two-step verification is already enabled');
  const secret = generateSecret();
  await execute(`UPDATE users SET mfa_secret = ? WHERE id = ?`, [encryptSecret(secret), ctx.userId]);
  ok(res, { secret, otpauthUrl: otpauthUrl(secret, user.email) });
}

export const mfaEnableSchema = z.object({ code: z.string().trim().min(6).max(10) });

export async function mfaEnable(req: Request, res: Response) {
  const ctx = auth(req);
  const { code } = req.body as z.infer<typeof mfaEnableSchema>;
  const user = await queryOne(`SELECT mfa_enabled, mfa_secret FROM users WHERE id = ?`, [ctx.userId]);
  if (!user || !user.mfa_secret) throw badRequest('Start the setup first');
  if (user.mfa_enabled) throw badRequest('Two-step verification is already enabled');
  const secret = decryptSecret(user.mfa_secret);
  if (!secret || !verifyTotp(secret, code)) throw badRequest('The verification code is incorrect', [{ path: 'code', message: 'Incorrect code' }]);
  await execute(`UPDATE users SET mfa_enabled = 1, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [ctx.userId]);
  await audit(req, 'auth.mfa_enabled', 'user', ctx.userId);
  ok(res, { ok: true, user: await loadAuthUser(ctx.userId) });
}

export const mfaDisableSchema = z.object({ password: z.string().min(1).max(128) });

export async function mfaDisable(req: Request, res: Response) {
  const ctx = auth(req);
  const { password } = req.body as z.infer<typeof mfaDisableSchema>;
  const user = await queryOne(`SELECT password_hash FROM users WHERE id = ?`, [ctx.userId]);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw badRequest('Password is incorrect', [{ path: 'password', message: 'Incorrect password' }]);
  }
  await execute(`UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [ctx.userId]);
  await audit(req, 'auth.mfa_disabled', 'user', ctx.userId);
  ok(res, { ok: true, user: await loadAuthUser(ctx.userId) });
}

const roleCodes = Object.keys(ROLES) as [string, ...string[]];
export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(191),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(40).optional(),
  role: z.enum(roleCodes),
  password: z.string().max(128).optional(),
  schoolId: z.number().int().positive().optional(),
});

/**
 * FR-001: administrators create staff accounts. Teachers, parents and students need a profile
 * row too, so they are created through /teachers, /parents and /students instead.
 */
export async function register(req: Request, res: Response) {
  const ctx = auth(req);
  const body = req.body as z.infer<typeof registerSchema>;
  if (['teacher', 'parent', 'student'].includes(body.role)) {
    throw badRequest(`Create ${body.role} accounts through the /${body.role}s endpoint so the profile is linked`);
  }
  if (body.role === 'super_admin' && !ctx.roles.includes('super_admin')) throw forbidden();
  const schoolId = body.role === 'super_admin' ? null : schoolScope(req);
  const result = await transaction((conn) => createUser(conn, { ...body, schoolId }));
  await audit(req, 'user.created', 'user', result.id, { role: body.role });
  created(res, result);
}

export const statusSchema = z.object({ status: z.enum(['active', 'inactive', 'locked']) });

/** FR-005: activate / deactivate accounts within the admin's school. */
export async function setUserStatus(req: Request, res: Response) {
  const ctx = auth(req);
  const id = Number(req.params.id);
  const { status } = req.body as z.infer<typeof statusSchema>;
  const user = await queryOne(`SELECT id, school_id FROM users WHERE id = ?`, [id]);
  if (!user || (!ctx.roles.includes('super_admin') && user.school_id !== ctx.schoolId)) throw badRequest('User not found');
  if (id === ctx.userId) throw badRequest('You cannot change your own status');
  await execute(`UPDATE users SET status = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [status, id]);
  if (status !== 'active') await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL`, [id]);
  await audit(req, 'user.status_changed', 'user', id, { status });
  ok(res, { ok: true });
}

/** Turns off two-step sign-in for a user who lost their authenticator. They can set it up again from their profile. */
export async function resetUserMfa(req: Request, res: Response) {
  const ctx = auth(req);
  const id = Number(req.params.id);
  const user = await queryOne(`SELECT id, school_id, mfa_enabled FROM users WHERE id = ?`, [id]);
  if (!user || (!ctx.roles.includes('super_admin') && user.school_id !== ctx.schoolId)) throw badRequest('User not found');
  if (id === ctx.userId) throw badRequest('Use your profile to change your own two-step sign-in');
  if (!user.mfa_enabled) throw badRequest('Two-step sign-in is not turned on for this user');
  await execute(`UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [id]);
  await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL`, [id]);
  await audit(req, 'user.mfa_reset', 'user', id);
  ok(res, { ok: true });
}
