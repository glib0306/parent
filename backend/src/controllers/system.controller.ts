import { Request, Response } from 'express';
import { query, queryOne } from '../database/pool';
import { auth, schoolScope } from '../middleware/auth';
import { ok, paging } from '../utils/http';
import { isoFromSql } from '../utils/dates';

export async function health(_req: Request, res: Response) {
  let database = 'ok';
  try {
    await queryOne('SELECT 1 AS ok');
  } catch {
    database = 'unavailable';
  }
  res.status(database === 'ok' ? 200 : 503).json({ data: { status: database === 'ok' ? 'ok' : 'degraded', database, time: new Date().toISOString() } });
}

export async function listUsers(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const { page, pageSize, offset } = paging(req);
  const where = ['u.school_id = ?'];
  const params: unknown[] = [schoolId];
  const search = String(req.query.search || '').trim();
  if (search) {
    const like = `%${search.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    where.push(`(u.email LIKE ? OR u.first_name LIKE ? OR u.last_name LIKE ? OR CONCAT(u.first_name, ' ', u.last_name) LIKE ?)`);
    params.push(like, like, like, like);
  }
  if (req.query.role) {
    where.push('EXISTS (SELECT 1 FROM user_roles ur2 JOIN roles r2 ON r2.id = ur2.role_id WHERE ur2.user_id = u.id AND r2.code = ?)');
    params.push(String(req.query.role));
  }
  if (req.query.status) { where.push('u.status = ?'); params.push(String(req.query.status)); }
  const whereSql = where.join(' AND ');
  const total = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM users u WHERE ${whereSql}`, params);
  const rows = await query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.status, u.last_login_at, u.mfa_enabled, u.must_change_password,
            GROUP_CONCAT(r.code ORDER BY r.code) AS roles
       FROM users u LEFT JOIN user_roles ur ON ur.user_id = u.id LEFT JOIN roles r ON r.id = ur.role_id
      WHERE ${whereSql} GROUP BY u.id ORDER BY u.last_name, u.first_name LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );
  ok(res, rows.map((r) => ({
    id: r.id, email: r.email, firstName: r.first_name, lastName: r.last_name, status: r.status,
    lastLoginAt: isoFromSql(r.last_login_at), roles: r.roles ? String(r.roles).split(',') : [],
    mfaEnabled: !!r.mfa_enabled, mustChangePassword: !!r.must_change_password,
  })), { page, pageSize, total: Number(total ? total.n : 0) });
}

export async function auditLogs(req: Request, res: Response) {
  const ctx = auth(req);
  const { page, pageSize, offset } = paging(req);
  const rows = await query(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.ip_address, a.created_at, CONCAT(u.first_name, ' ', u.last_name) AS user_name
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      WHERE ${ctx.roles.includes('super_admin') ? '1=1' : 'a.school_id = ?'} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    ctx.roles.includes('super_admin') ? [pageSize, offset] : [ctx.schoolId, pageSize, offset],
  );
  ok(res, rows.map((r) => ({
    id: r.id, action: r.action, entityType: r.entity_type, entityId: r.entity_id, details: r.details ? JSON.parse(r.details) : null,
    ipAddress: r.ip_address, userName: r.user_name, createdAt: isoFromSql(r.created_at),
  })), { page, pageSize });
}
