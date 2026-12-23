import { Request } from 'express';
import { execute, Executor, getPool } from '../database/pool';
import { logger } from '../utils/logger';

/** SEC-024 / FR-008: record security-relevant and data-changing actions. Never throws. */
export async function audit(
  req: Request | null,
  action: string,
  entityType?: string,
  entityId?: number | string | null,
  details?: Record<string, unknown>,
  ex: Executor = getPool(),
): Promise<void> {
  try {
    await execute(
      `INSERT INTO audit_logs (school_id, user_id, action, entity_type, entity_id, details, ip_address) VALUES (?,?,?,?,?,?,?)`,
      [
        req && req.auth ? req.auth.schoolId : null,
        req && req.auth ? req.auth.userId : null,
        action,
        entityType || null,
        entityId === undefined || entityId === null ? null : String(entityId),
        details ? JSON.stringify(details) : null,
        req ? req.ip : null,
      ],
      ex,
    );
  } catch (err) {
    logger.error('Failed to write audit log', { action, error: (err as Error).message });
  }
}

export async function logActivity(
  req: Request,
  userId: number | null,
  schoolId: number | null,
  activity: string,
  success: boolean,
  details?: string,
): Promise<void> {
  try {
    await execute(
      `INSERT INTO user_activity_logs (user_id, school_id, activity, details, ip_address, user_agent, success) VALUES (?,?,?,?,?,?,?)`,
      [userId, schoolId, activity, details || null, req.ip, (req.get('User-Agent') || '').slice(0, 255), success ? 1 : 0],
    );
  } catch (err) {
    logger.error('Failed to write activity log', { activity, error: (err as Error).message });
  }
}
