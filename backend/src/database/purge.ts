/**
 * Data-retention purge (SEC-027, DBR-014). Safe to run daily from a scheduler:
 *   npm run db:purge            (deletes)
 *   npm run db:purge -- --dry   (only reports what would be deleted)
 *
 * - user_activity_logs older than each school's `data_retention_days_logs` setting (default 365)
 * - user sessions that ended more than 30 days ago
 * - password reset tokens that were used or expired more than 7 days ago
 * - uploads never attached to a record within 24 hours, and their bytes
 * - generated report files older than 90 days (the request history row is kept)
 * Audit logs are never purged here: they are kept for the period required by school policy.
 */
import { closePool, execute, query } from './pool';
import { deleteFile } from '../services/file.service';

export async function purge(dryRun = false): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const run = async (label: string, countSql: string, deleteSql: string, params: unknown[] = []) => {
    const [row] = await query<{ n: number }>(countSql, params);
    counts[label] = Number(row ? row.n : 0);
    if (!dryRun && counts[label]) await execute(deleteSql, params);
  };

  const schools = await query<{ id: number; days: string | null }>(
    `SELECT s.id, ss.setting_value AS days FROM schools s
       LEFT JOIN school_settings ss ON ss.school_id = s.id AND ss.setting_key = 'data_retention_days_logs'`,
  );
  counts.activity_logs = 0;
  for (const s of schools) {
    const days = Math.max(30, Number(s.days || 365) || 365);
    const [row] = await query<{ n: number }>(`SELECT COUNT(*) AS n FROM user_activity_logs WHERE school_id = ? AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)`, [s.id, days]);
    counts.activity_logs += Number(row ? row.n : 0);
    if (!dryRun) await execute(`DELETE FROM user_activity_logs WHERE school_id = ? AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)`, [s.id, days]);
  }
  await run('activity_logs_without_school',
    `SELECT COUNT(*) AS n FROM user_activity_logs WHERE school_id IS NULL AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 365 DAY)`,
    `DELETE FROM user_activity_logs WHERE school_id IS NULL AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 365 DAY)`);
  await run('sessions',
    `SELECT COUNT(*) AS n FROM user_sessions WHERE COALESCE(revoked_at, expires_at) < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)`,
    `DELETE FROM user_sessions WHERE COALESCE(revoked_at, expires_at) < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)`);
  await run('reset_tokens',
    `SELECT COUNT(*) AS n FROM password_reset_tokens WHERE COALESCE(used_at, expires_at) < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)`,
    `DELETE FROM password_reset_tokens WHERE COALESCE(used_at, expires_at) < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)`);

  const orphans = await query<{ id: number }>(
    `SELECT id FROM file_metadata WHERE owner_type IS NULL AND deleted_at IS NULL AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY)`,
  );
  counts.unattached_files = orphans.length;
  const oldReports = await query<{ id: number }>(
    `SELECT f.id FROM file_metadata f WHERE f.owner_type = 'report' AND f.deleted_at IS NULL AND f.created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 DAY)`,
  );
  counts.report_files = oldReports.length;
  if (!dryRun) {
    for (const f of [...orphans, ...oldReports]) await deleteFile(f.id);
    if (oldReports.length) await execute(`UPDATE generated_reports SET file_id = NULL, status = 'failed', error_message = 'Expired under the retention policy' WHERE file_id IN (?)`, [oldReports.map((f) => f.id)]);
  }
  return counts;
}

if (require.main === module) {
  const dry = process.argv.includes('--dry');
  purge(dry)
    .then(async (counts) => {
      console.log(`${dry ? 'Would delete' : 'Deleted'}:`, counts);
      await closePool();
    })
    .catch(async (err) => {
      console.error(err);
      await closePool();
      process.exit(1);
    });
}
