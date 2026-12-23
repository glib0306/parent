import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { auth, hasPermission } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess } from '../services/access.service';
import { audit } from '../services/audit.service';
import { notify, NotificationInput } from '../services/notification.service';
import { contactList } from './people.controller';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok, optionalInt } from '../utils/http';
import { isoFromSql, sqlFromIso } from '../utils/dates';
import { claimFiles, filesFor } from '../services/file.service';

export const HIDDEN_BODY = '[Removed by a moderator]';
const fileIdsSchema = z.array(z.number().int().positive()).max(5).optional();

async function attachMessageFiles(conn: import('mysql2/promise').PoolConnection, ctx: import('../middleware/auth').AuthContext, messageId: number, fileIds?: number[]) {
  if (!fileIds || !fileIds.length) return;
  await claimFiles(conn, ctx, fileIds, ['message'], 'message', messageId);
  await execute(`INSERT INTO message_attachments (message_id, file_id) VALUES ?`, [fileIds.map((f) => [messageId, f])], conn);
}

// ---------------------------------------------------------------- conversations

export async function conversationsFor(userId: number) {
  const rows = await query(
    `SELECT c.id, c.subject, c.student_id, c.last_message_at, CONCAT(s.first_name, ' ', s.last_name) AS student_name, me.last_read_at,
            (SELECT IF(m.moderation_status = 'hidden', '${HIDDEN_BODY}', m.body) FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message,
            (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id <> ? AND (me.last_read_at IS NULL OR m.created_at > me.last_read_at)) AS unread
       FROM conversation_participants me
       JOIN conversations c ON c.id = me.conversation_id
       LEFT JOIN students s ON s.id = c.student_id
      WHERE me.user_id = ? ORDER BY c.last_message_at DESC LIMIT 100`,
    [userId, userId],
  );
  if (!rows.length) return [];
  const participants = await query(
    `SELECT cp.conversation_id, u.id, CONCAT(u.first_name, ' ', u.last_name) AS name,
            (SELECT MIN(r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS role
       FROM conversation_participants cp JOIN users u ON u.id = cp.user_id WHERE cp.conversation_id IN (?)`,
    [rows.map((r) => r.id)],
  );
  return rows.map((r) => ({
    id: r.id, subject: r.subject, studentId: r.student_id, studentName: r.student_name,
    participants: participants.filter((p) => p.conversation_id === r.id).map((p) => ({ userId: p.id, name: p.name, role: p.role })),
    lastMessage: r.last_message ? String(r.last_message).slice(0, 140) : null, lastMessageAt: isoFromSql(r.last_message_at),
    unreadCount: Number(r.unread),
  }));
}

export async function listConversations(req: Request, res: Response) {
  ok(res, await conversationsFor(auth(req).userId));
}

/** GET /parents/:id/messages */
export async function parentMessages(req: Request, res: Response) {
  const ctx = auth(req);
  const parentId = idParam(req);
  if (ctx.parentId !== parentId) throw forbidden();
  ok(res, await conversationsFor(ctx.userId));
}

export const createConversationSchema = z.object({
  subject: z.string().trim().min(1).max(191),
  participantUserIds: z.array(z.number().int().positive()).min(1).max(10),
  studentId: z.number().int().positive().optional(),
  message: z.string().trim().min(1).max(10000),
  fileIds: fileIdsSchema,
});

/** FR-148/FR-155/FR-156: only to users in the caller's contact list. */
export async function createConversation(req: Request, res: Response) {
  const ctx = auth(req);
  const body = req.body as z.infer<typeof createConversationSchema>;
  const allowed = new Set((await contactList(ctx)).map((c) => c.userId));
  const others = Array.from(new Set(body.participantUserIds.filter((id) => id !== ctx.userId)));
  if (!others.length) throw badRequest('Choose at least one recipient');
  const denied = others.filter((id) => !allowed.has(id));
  if (denied.length) throw forbidden('You can only message staff and families connected to you');
  if (body.studentId) await assertStudentAccess(ctx, body.studentId);
  const id = await transaction(async (conn) => {
    const c = await execute(
      `INSERT INTO conversations (school_id, subject, student_id, created_by, last_message_at) VALUES (?,?,?,?,UTC_TIMESTAMP())`,
      [ctx.schoolId, body.subject, body.studentId || null, ctx.userId], conn,
    );
    await execute(`INSERT INTO conversation_participants (conversation_id, user_id, last_read_at) VALUES ?`,
      [[[c.insertId, ctx.userId, new Date()], ...others.map((u) => [c.insertId, u, null])]], conn);
    const m = await execute(`INSERT INTO messages (conversation_id, sender_id, body) VALUES (?,?,?)`, [c.insertId, ctx.userId, body.message], conn);
    await attachMessageFiles(conn, ctx, m.insertId, body.fileIds);
    return c.insertId;
  });
  await notify(others.map((userId) => ({
    userId, schoolId: ctx.schoolId, category: 'message' as const, title: `New message: ${body.subject}`,
    body: body.message.slice(0, 200), link: `/messages?c=${id}`,
  })));
  created(res, { id });
}

async function assertParticipant(conversationId: number, userId: number) {
  const p = await queryOne(`SELECT conversation_id FROM conversation_participants WHERE conversation_id = ? AND user_id = ?`, [conversationId, userId]);
  if (!p) throw notFound('Conversation');
}

/** GET /messages?conversationId= (FR-152) — marks the thread read. */
export async function listMessages(req: Request, res: Response) {
  const ctx = auth(req);
  const conversationId = optionalInt(req.query.conversationId);
  if (!conversationId) throw badRequest('conversationId is required');
  await assertParticipant(conversationId, ctx.userId);
  const rows = await query(
    `SELECT m.id, m.sender_id, CONCAT(u.first_name, ' ', u.last_name) AS sender_name, m.body, m.created_at, m.moderation_status
       FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.conversation_id = ? ORDER BY m.id LIMIT 500`,
    [conversationId],
  );
  await execute(`UPDATE conversation_participants SET last_read_at = UTC_TIMESTAMP() WHERE conversation_id = ? AND user_id = ?`, [conversationId, ctx.userId]);
  const files = await filesFor('message', rows.map((r) => Number(r.id)));
  ok(res, rows.map((r) => {
    const hidden = r.moderation_status === 'hidden';
    return {
      id: r.id, senderId: r.sender_id, senderName: r.sender_name, body: hidden ? HIDDEN_BODY : r.body, hidden,
      flagged: r.moderation_status === 'flagged', attachments: hidden ? [] : files.get(Number(r.id)) || [],
      createdAt: isoFromSql(r.created_at), mine: r.sender_id === ctx.userId,
    };
  }));
}

export const sendMessageSchema = z.object({ conversationId: z.number().int().positive(), body: z.string().trim().min(1).max(10000), fileIds: fileIdsSchema });

export async function sendMessage(req: Request, res: Response) {
  const ctx = auth(req);
  const body = req.body as z.infer<typeof sendMessageSchema>;
  await assertParticipant(body.conversationId, ctx.userId);
  const m = await transaction(async (conn) => {
    const r = await execute(`INSERT INTO messages (conversation_id, sender_id, body) VALUES (?,?,?)`, [body.conversationId, ctx.userId, body.body], conn);
    await attachMessageFiles(conn, ctx, r.insertId, body.fileIds);
    await execute(`UPDATE conversations SET last_message_at = UTC_TIMESTAMP() WHERE id = ?`, [body.conversationId], conn);
    await execute(`UPDATE conversation_participants SET last_read_at = UTC_TIMESTAMP() WHERE conversation_id = ? AND user_id = ?`, [body.conversationId, ctx.userId], conn);
    return r.insertId;
  });
  const conv = await queryOne(`SELECT subject FROM conversations WHERE id = ?`, [body.conversationId]);
  const others = await query<{ user_id: number }>(`SELECT user_id FROM conversation_participants WHERE conversation_id = ? AND user_id <> ?`, [body.conversationId, ctx.userId]);
  await notify(others.map((o) => ({
    userId: o.user_id, schoolId: ctx.schoolId, category: 'message' as const, title: `New reply: ${conv ? conv.subject : 'conversation'}`,
    body: body.body.slice(0, 200), link: `/messages?c=${body.conversationId}`,
  })));
  created(res, { id: m });
}

/** FR-159: report a message for moderation. */
export async function flagMessage(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const m = await queryOne(`SELECT id, conversation_id, moderation_status FROM messages WHERE id = ?`, [id]);
  if (!m) throw notFound('Message');
  await assertParticipant(m.conversation_id, ctx.userId);
  if (m.moderation_status === 'hidden') return ok(res, { ok: true });
  await execute(`UPDATE messages SET is_flagged = 1, moderation_status = 'flagged', flagged_by = ? WHERE id = ?`, [ctx.userId, id]);
  await execute(`UPDATE conversations SET is_flagged = 1 WHERE id = ?`, [m.conversation_id]);
  const moderators = await query<{ id: number }>(
    `SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE u.school_id = ? AND p.code = 'messages.moderate' AND u.status = 'active'`, [ctx.schoolId],
  );
  await notify(moderators.map((u) => ({
    userId: u.id, schoolId: ctx.schoolId, category: 'system' as const, title: 'A message was reported for review', link: '/moderation', dedupeKey: `flag:${id}:${Date.now()}`,
  })));
  await audit(req, 'message.flagged', 'message', id);
  ok(res, { ok: true });
}

// ---------------------------------------------------------------- moderation (FR-159)

export async function listModeration(req: Request, res: Response) {
  const ctx = auth(req);
  const status = String(req.query.status || 'flagged');
  if (!['flagged', 'cleared', 'hidden', 'all'].includes(status)) throw badRequest('Invalid status');
  const rows = await query(
    `SELECT m.id, m.conversation_id, c.subject, m.body, m.created_at, m.moderation_status, m.moderation_note, m.moderated_at,
            CONCAT(su.first_name, ' ', su.last_name) AS sender_name, CONCAT(fu.first_name, ' ', fu.last_name) AS flagged_by,
            CONCAT(mu.first_name, ' ', mu.last_name) AS moderated_by
       FROM messages m JOIN conversations c ON c.id = m.conversation_id
       JOIN users su ON su.id = m.sender_id
       LEFT JOIN users fu ON fu.id = m.flagged_by
       LEFT JOIN users mu ON mu.id = m.moderated_by
      WHERE c.school_id = ? AND ${status === 'all' ? `m.moderation_status <> 'none'` : 'm.moderation_status = ?'}
      ORDER BY m.id DESC LIMIT 200`,
    status === 'all' ? [ctx.schoolId] : [ctx.schoolId, status],
  );
  ok(res, rows.map((r) => ({
    id: r.id, conversationId: r.conversation_id, subject: r.subject, body: r.body, senderName: r.sender_name, flaggedBy: r.flagged_by,
    createdAt: isoFromSql(r.created_at), status: r.moderation_status, note: r.moderation_note, moderatedBy: r.moderated_by, moderatedAt: isoFromSql(r.moderated_at),
  })));
}

export const moderateSchema = z.object({ action: z.enum(['clear', 'hide']), note: z.string().trim().max(255).optional() });

export async function moderateMessage(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const body = req.body as z.infer<typeof moderateSchema>;
  const m = await queryOne(
    `SELECT m.id, m.conversation_id, m.sender_id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ? AND c.school_id = ?`,
    [id, ctx.schoolId],
  );
  if (!m) throw notFound('Message');
  const status = body.action === 'hide' ? 'hidden' : 'cleared';
  await transaction(async (conn) => {
    await execute(
      `UPDATE messages SET moderation_status = ?, is_flagged = 0, moderated_by = ?, moderated_at = UTC_TIMESTAMP(), moderation_note = ? WHERE id = ?`,
      [status, ctx.userId, body.note || null, id], conn,
    );
    const still = await queryOne(`SELECT id FROM messages WHERE conversation_id = ? AND moderation_status = 'flagged' LIMIT 1`, [m.conversation_id], conn);
    if (!still) await execute(`UPDATE conversations SET is_flagged = 0 WHERE id = ?`, [m.conversation_id], conn);
  });
  if (status === 'hidden') {
    await notify([{ userId: m.sender_id, schoolId: ctx.schoolId, category: 'system', title: 'One of your messages was removed by a moderator', body: body.note, dedupeKey: `moderated:${id}` }]);
  }
  await audit(req, `message.${status}`, 'message', id, { note: body.note });
  ok(res, { ok: true, status });
}

// ---------------------------------------------------------------- announcements

export async function listAnnouncements(req: Request, res: Response) {
  const ctx = auth(req);
  const rows = await query(
    `SELECT DISTINCT a.id, a.title, a.body, a.audience, a.published_at, CONCAT(u.first_name, ' ', u.last_name) AS author_name,
            CONCAT(c.name, ' - ', cs.name) AS label
       FROM announcements a
       JOIN users u ON u.id = a.created_by
       LEFT JOIN class_sections cs ON cs.id = a.class_section_id LEFT JOIN classes c ON c.id = cs.class_id
       LEFT JOIN announcement_recipients ar ON ar.announcement_id = a.id AND ar.user_id = ?
      WHERE a.school_id = ? AND a.published_at <= UTC_TIMESTAMP() AND (a.expires_at IS NULL OR a.expires_at > UTC_TIMESTAMP())
        AND (a.audience = 'school' OR ar.user_id IS NOT NULL OR a.created_by = ?)
      ORDER BY a.published_at DESC LIMIT 50`,
    [ctx.userId, ctx.schoolId, ctx.userId],
  );
  ok(res, rows.map((r) => ({
    id: r.id, title: r.title, body: r.body, audience: r.audience, label: r.label, authorName: r.author_name, publishedAt: isoFromSql(r.published_at),
  })));
}

export const announcementSchema = z.object({
  title: z.string().trim().min(1).max(191),
  body: z.string().trim().min(1).max(10000),
  audience: z.enum(['school', 'class']),
  classSectionId: z.number().int().positive().optional(),
  expiresAt: z.string().optional(),
});

/** FR-149/FR-150/FR-166. Teachers may post only to their own classes. */
export async function createAnnouncement(req: Request, res: Response) {
  const ctx = auth(req);
  const body = req.body as z.infer<typeof announcementSchema>;
  const isAdmin = hasPermission(ctx, 'school.manage') || ctx.roles.includes('principal');
  if (body.audience === 'school' && !isAdmin) throw forbidden('Only administrators can post school-wide announcements');
  if (body.audience === 'class') {
    if (!body.classSectionId) throw badRequest('classSectionId is required for class announcements');
    await assertSectionAccess(ctx, body.classSectionId);
  }
  const recipients: number[] = body.audience === 'school'
    ? (await query<{ id: number }>(`SELECT id FROM users WHERE school_id = ? AND status = 'active' AND id <> ?`, [ctx.schoolId, ctx.userId])).map((r) => r.id)
    : (await query<{ user_id: number }>(
      `SELECT DISTINCT p.user_id FROM student_enrollments e JOIN student_guardians g ON g.student_id = e.student_id JOIN parents p ON p.id = g.parent_id
        WHERE e.class_section_id = ? AND e.status = 'active'
       UNION SELECT s.user_id FROM student_enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.class_section_id = ? AND e.status = 'active' AND s.user_id IS NOT NULL`,
      [body.classSectionId, body.classSectionId],
    )).map((r) => r.user_id);
  const id = await transaction(async (conn) => {
    const r = await execute(
      `INSERT INTO announcements (school_id, title, body, audience, class_section_id, created_by, published_at, expires_at) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(),?)`,
      [ctx.schoolId, body.title, body.body, body.audience, body.classSectionId || null, ctx.userId, body.expiresAt ? sqlFromIso(body.expiresAt) : null], conn,
    );
    if (recipients.length) await execute(`INSERT INTO announcement_recipients (announcement_id, user_id) VALUES ?`, [recipients.map((u) => [r.insertId, u])], conn);
    return r.insertId;
  });
  await notify(recipients.map((userId) => ({
    userId, schoolId: ctx.schoolId, category: 'announcement' as const, title: body.title, body: body.body.slice(0, 200), link: '/announcements', dedupeKey: `ann:${id}`,
  })));
  await audit(req, 'announcement.created', 'announcement', id, { audience: body.audience, recipients: recipients.length });
  created(res, { id, recipients: recipients.length });
}

// ---------------------------------------------------------------- notifications

export async function listNotifications(req: Request, res: Response) {
  const ctx = auth(req);
  const unreadOnly = req.query.unreadOnly === 'true';
  const rows = await query(
    `SELECT id, category, title, body, link, read_at, created_at FROM notifications
      WHERE user_id = ? ${unreadOnly ? 'AND read_at IS NULL' : ''} ORDER BY id DESC LIMIT 100`,
    [ctx.userId],
  );
  const unread = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL`, [ctx.userId]);
  ok(res, rows.map((r) => ({
    id: r.id, category: r.category, title: r.title, body: r.body, link: r.link, readAt: isoFromSql(r.read_at), createdAt: isoFromSql(r.created_at),
  })), { unread: Number(unread ? unread.n : 0) });
}

export async function markNotificationRead(req: Request, res: Response) {
  const ctx = auth(req);
  const r = await execute(`UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE id = ? AND user_id = ? AND read_at IS NULL`, [idParam(req), ctx.userId]);
  ok(res, { updated: r.affectedRows });
}

export async function markAllRead(req: Request, res: Response) {
  const r = await execute(`UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE user_id = ? AND read_at IS NULL`, [auth(req).userId]);
  ok(res, { updated: r.affectedRows });
}

const CATEGORIES = ['attendance', 'homework', 'examination', 'result', 'progress', 'message', 'announcement', 'event'] as const;

export async function getPreferences(req: Request, res: Response) {
  const rows = await query(`SELECT category, in_app, email, sms FROM notification_preferences WHERE user_id = ?`, [auth(req).userId]);
  const map = new Map(rows.map((r) => [r.category, r]));
  ok(res, CATEGORIES.map((c) => {
    const r = map.get(c);
    return { category: c, inApp: r ? !!r.in_app : true, email: r ? !!r.email : false, sms: r ? !!r.sms : false };
  }));
}

export const preferencesSchema = z.array(z.object({
  category: z.enum(CATEGORIES), inApp: z.boolean(), email: z.boolean(), sms: z.boolean(),
})).max(CATEGORIES.length);

/** FR-171. */
export async function updatePreferences(req: Request, res: Response) {
  const ctx = auth(req);
  const prefs = req.body as z.infer<typeof preferencesSchema>;
  if (prefs.length) {
    await execute(
      `INSERT INTO notification_preferences (user_id, category, in_app, email, sms) VALUES ?
       ON DUPLICATE KEY UPDATE in_app = VALUES(in_app), email = VALUES(email), sms = VALUES(sms)`,
      [prefs.map((p) => [ctx.userId, p.category, p.inApp ? 1 : 0, p.email ? 1 : 0, p.sms ? 1 : 0])],
    );
  }
  ok(res, { ok: true });
}

// ---------------------------------------------------------------- meetings

export async function listMeetings(req: Request, res: Response) {
  const ctx = auth(req);
  const where = ctx.parentId ? 'm.parent_id = ?' : ctx.teacherId ? 'm.teacher_id = ?' : 'm.school_id = ?';
  const param = ctx.parentId || ctx.teacherId || ctx.schoolId;
  if (!ctx.parentId && !ctx.teacherId && !hasPermission(ctx, 'students.view_all')) throw forbidden();
  const rows = await query(
    `SELECT m.id, m.reason, m.proposed_at, m.scheduled_at, m.status, m.response_note, m.created_at,
            CONCAT(st.first_name, ' ', st.last_name) AS student_name, m.student_id,
            CONCAT(pu.first_name, ' ', pu.last_name) AS parent_name, CONCAT(tu.first_name, ' ', tu.last_name) AS teacher_name
       FROM parent_meetings m
       JOIN students st ON st.id = m.student_id
       JOIN parents p ON p.id = m.parent_id JOIN users pu ON pu.id = p.user_id
       JOIN teachers t ON t.id = m.teacher_id JOIN users tu ON tu.id = t.user_id
      WHERE ${where} ORDER BY m.created_at DESC LIMIT 100`,
    [param],
  );
  ok(res, rows.map((r) => ({
    id: r.id, reason: r.reason, proposedAt: isoFromSql(r.proposed_at), scheduledAt: isoFromSql(r.scheduled_at), status: r.status,
    responseNote: r.response_note, createdAt: isoFromSql(r.created_at), studentId: r.student_id, studentName: r.student_name,
    parentName: r.parent_name, teacherName: r.teacher_name,
  })));
}

export const meetingSchema = z.object({
  teacherId: z.number().int().positive(),
  studentId: z.number().int().positive(),
  reason: z.string().trim().min(3).max(500),
  proposedAt: z.string().optional(),
});

/** FR-153. */
export async function requestMeeting(req: Request, res: Response) {
  const ctx = auth(req);
  if (!ctx.parentId) throw forbidden('Only parents can request meetings');
  const body = req.body as z.infer<typeof meetingSchema>;
  const { schoolId } = await assertStudentAccess(ctx, body.studentId);
  const teacher = await queryOne(
    `SELECT t.id, t.user_id FROM teachers t JOIN teacher_assignments ta ON ta.teacher_id = t.id
       JOIN student_enrollments e ON e.class_section_id = ta.class_section_id AND e.status = 'active'
      WHERE t.id = ? AND e.student_id = ? LIMIT 1`,
    [body.teacherId, body.studentId],
  );
  if (!teacher) throw badRequest("This teacher does not teach your child's class");
  const r = await execute(
    `INSERT INTO parent_meetings (school_id, parent_id, teacher_id, student_id, requested_by, reason, proposed_at) VALUES (?,?,?,?,?,?,?)`,
    [schoolId, ctx.parentId, body.teacherId, body.studentId, ctx.userId, body.reason, body.proposedAt ? sqlFromIso(body.proposedAt) : null],
  );
  await notify([{ userId: teacher.user_id, schoolId, category: 'event', title: 'New parent meeting request', body: body.reason, link: '/meetings', dedupeKey: `meeting:${r.insertId}` }]);
  created(res, { id: r.insertId });
}

export const meetingUpdateSchema = z.object({
  status: z.enum(['accepted', 'declined', 'completed', 'cancelled']),
  scheduledAt: z.string().optional(),
  responseNote: z.string().trim().max(500).optional(),
});

/** FR-154. Teachers respond; parents may cancel their own request. */
export async function updateMeeting(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const body = req.body as z.infer<typeof meetingUpdateSchema>;
  const m = await queryOne(
    `SELECT m.*, p.user_id AS parent_user_id, t.user_id AS teacher_user_id FROM parent_meetings m
       JOIN parents p ON p.id = m.parent_id JOIN teachers t ON t.id = m.teacher_id WHERE m.id = ?`, [id],
  );
  if (!m) throw notFound('Meeting');
  const isTeacher = ctx.teacherId === m.teacher_id;
  const isParent = ctx.parentId === m.parent_id;
  if (!isTeacher && !isParent) throw notFound('Meeting');
  if (isParent && body.status !== 'cancelled') throw forbidden('Parents can only cancel a meeting request');
  if (body.status === 'accepted' && !body.scheduledAt && !m.proposed_at) throw badRequest('scheduledAt is required when accepting');
  await execute(
    `UPDATE parent_meetings SET status = ?, scheduled_at = COALESCE(?, scheduled_at, proposed_at), response_note = COALESCE(?, response_note) WHERE id = ?`,
    [body.status, body.scheduledAt ? sqlFromIso(body.scheduledAt) : null, body.responseNote || null, id],
  );
  const recipient = isTeacher ? m.parent_user_id : m.teacher_user_id;
  await notify([{ userId: recipient, schoolId: m.school_id, category: 'event', title: `Meeting request ${body.status}`, body: body.responseNote, link: '/meetings' }]);
  ok(res, { ok: true });
}

// ---------------------------------------------------------------- events

export async function listEvents(req: Request, res: Response) {
  const ctx = auth(req);
  const from = String(req.query.from || new Date().toISOString().slice(0, 10));
  const to = String(req.query.to || '2999-12-31');
  const rows = await query(
    `SELECT id, title, description, event_type, start_at, end_at, location FROM school_events
      WHERE school_id = ? AND start_at >= ? AND start_at <= ? ORDER BY start_at LIMIT 200`,
    [ctx.schoolId, from, `${to} 23:59:59`],
  );
  ok(res, rows.map(mapEvent));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const mapEvent = (r: any) => ({
  id: r.id, title: r.title, description: r.description, eventType: r.event_type, startAt: isoFromSql(r.start_at), endAt: isoFromSql(r.end_at), location: r.location,
});

export const eventSchema = z.object({
  title: z.string().trim().min(1).max(191),
  description: z.string().trim().max(5000).optional(),
  eventType: z.enum(['general', 'exam', 'holiday', 'parent_meeting', 'activity']).default('general'),
  startAt: z.string(),
  endAt: z.string().optional(),
  location: z.string().trim().max(191).optional(),
  notify: z.boolean().optional(),
});

/** FR-210..FR-215. */
export async function createEvent(req: Request, res: Response) {
  const ctx = auth(req);
  const body = req.body as z.infer<typeof eventSchema>;
  let start: string;
  let end: string | null = null;
  try {
    start = sqlFromIso(body.startAt);
    end = body.endAt ? sqlFromIso(body.endAt) : null;
  } catch { throw badRequest('Invalid date'); }
  if (end && end < start) throw badRequest('endAt must be after startAt');
  const r = await execute(
    `INSERT INTO school_events (school_id, title, description, event_type, start_at, end_at, location, created_by) VALUES (?,?,?,?,?,?,?,?)`,
    [ctx.schoolId, body.title, body.description || null, body.eventType, start, end, body.location || null, ctx.userId],
  );
  if (body.notify) {
    const users = await query<{ id: number }>(`SELECT id FROM users WHERE school_id = ? AND status = 'active'`, [ctx.schoolId]);
    const items: NotificationInput[] = users.map((u) => ({ userId: u.id, schoolId: ctx.schoolId, category: 'event', title: `Upcoming: ${body.title}`, link: '/dashboard', dedupeKey: `event:${r.insertId}` }));
    await notify(items);
  }
  await audit(req, 'event.created', 'school_event', r.insertId);
  created(res, { id: r.insertId });
}
