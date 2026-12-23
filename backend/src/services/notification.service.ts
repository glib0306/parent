import { execute, Executor, getPool, query, queryOne } from '../database/pool';
import { logger } from '../utils/logger';
import { emailEnabled, sendEmail } from './email.service';

export type NotificationCategory =
  | 'attendance' | 'homework' | 'examination' | 'result' | 'progress' | 'message' | 'announcement' | 'event' | 'system';

export interface NotificationInput {
  userId: number;
  schoolId: number | null;
  category: NotificationCategory;
  title: string;
  body?: string;
  link?: string;
  /** Same (user, dedupeKey) is only ever delivered once (FR-174). */
  dedupeKey?: string;
}

/**
 * Creates in-app notifications respecting user preferences (FR-171) and records delivery
 * status (FR-173). E-mail is sent when SMTP is configured (FR-169); SMS stays 'skipped' (FR-170).
 * Returns the number of notifications actually created.
 */
export async function notify(items: NotificationInput[], ex: Executor = getPool()): Promise<number> {
  if (!items.length) return 0;
  const userIds = Array.from(new Set(items.map((i) => i.userId)));
  const prefs = await query<{ user_id: number; category: string; in_app: number; email: number; sms: number }>(
    `SELECT user_id, category, in_app, email, sms FROM notification_preferences WHERE user_id IN (?)`,
    [userIds],
    ex,
  );
  const prefMap = new Map(prefs.map((p) => [`${p.user_id}:${p.category}`, p]));
  let createdCount = 0;
  for (const item of items) {
    const pref = prefMap.get(`${item.userId}:${item.category}`);
    if (pref && !pref.in_app && !pref.email && !pref.sms) continue;
    try {
      const result = await execute(
        `INSERT IGNORE INTO notifications (user_id, school_id, category, title, body, link, dedupe_key) VALUES (?,?,?,?,?,?,?)`,
        [item.userId, item.schoolId, item.category, item.title.slice(0, 191), item.body ? item.body.slice(0, 1000) : null, item.link || null, item.dedupeKey || null],
        ex,
      );
      if (!result.affectedRows) continue; // duplicate suppressed
      createdCount += 1;
      const logs: [number, string, string][] = [[result.insertId, 'in_app', 'sent']];
      const wantsEmail = Boolean(pref && pref.email);
      if (wantsEmail) logs.push([result.insertId, 'email', emailEnabled() ? 'queued' : 'skipped']);
      if (pref && pref.sms) logs.push([result.insertId, 'sms', 'skipped']);
      await execute(`INSERT INTO notification_delivery_logs (notification_id, channel, status) VALUES ?`, [logs], ex);
      if (wantsEmail && emailEnabled()) scheduleEmail(result.insertId);
    } catch (err) {
      logger.error('Notification failed', { userId: item.userId, error: (err as Error).message });
    }
  }
  return createdCount;
}

/** User ids of guardians allowed to receive notifications about a student. */
export async function guardianUserIds(studentId: number, ex: Executor = getPool()): Promise<number[]> {
  const rows = await query<{ user_id: number }>(
    `SELECT p.user_id FROM student_guardians g JOIN parents p ON p.id = g.parent_id
      JOIN users u ON u.id = p.user_id
      WHERE g.student_id = ? AND g.can_receive_notifications = 1 AND u.status = 'active'`,
    [studentId],
    ex,
  );
  return rows.map((r) => r.user_id);
}

/**
 * Sends the e-mail copy after the surrounding transaction has had time to commit. If the
 * notification no longer exists (rolled back) nothing is sent.
 */
function scheduleEmail(notificationId: number): void {
  setTimeout(() => {
    (async () => {
      const n = await queryOne(
        `SELECT n.title, n.body, n.link, u.email FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.id = ?`, [notificationId],
      );
      if (!n) return;
      const text = `${n.body || n.title}

${n.link ? `Open: ${process.env.APP_URL || 'http://localhost:3000'}${n.link}` : ''}`;
      const status = await sendEmail(n.email, `[SLPPCS] ${n.title}`, text);
      await execute(`UPDATE notification_delivery_logs SET status = ?, attempted_at = UTC_TIMESTAMP() WHERE notification_id = ? AND channel = 'email'`, [status, notificationId]);
    })().catch((err) => logger.error('E-mail notification failed', { notificationId, error: (err as Error).message }));
  }, 1000).unref();
}
