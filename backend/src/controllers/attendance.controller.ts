import { claimFiles, filesFor } from '../services/file.service';
import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { auth, hasPermission } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess, isSchoolWide, teacherSectionIds } from '../services/access.service';
import { audit } from '../services/audit.service';
import { guardianUserIds, notify, NotificationInput } from '../services/notification.service';
import { ATTENDANCE_STATUSES, REPEATED_ABSENCE_THRESHOLD, currentAbsenceStreak, longestAbsenceStreak, summarize } from '../utils/attendance';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok, optionalInt } from '../utils/http';
import { isoFromSql, toSqlDate } from '../utils/dates';
import { parse } from '../middleware/validate';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const sessionKey = (subjectId?: number | null) => (subjectId ? `SUBJ-${subjectId}` : 'DAY');

/** GET /attendance — roster for one section, date and (optional) subject session. */
export async function roster(req: Request, res: Response) {
  const ctx = auth(req);
  const sectionId = optionalInt(req.query.classSectionId);
  if (!sectionId) throw badRequest('classSectionId is required');
  const date = parse(dateStr, req.query.date || toSqlDate());
  const subjectId = optionalInt(req.query.subjectId);
  await assertSectionAccess(ctx, sectionId);
  const rows = await query(
    `SELECT s.id, s.student_no, s.first_name, s.last_name, a.id AS record_id, a.status, a.remarks
       FROM student_enrollments e JOIN students s ON s.id = e.student_id
       LEFT JOIN attendance_records a ON a.student_id = s.id AND a.attendance_date = ? AND a.session_key = ?
      WHERE e.class_section_id = ? AND e.status = 'active' AND s.status = 'active'
      ORDER BY s.last_name, s.first_name`,
    [date, sessionKey(subjectId), sectionId],
  );
  ok(res, rows.map((r) => ({
    studentId: r.id, studentNo: r.student_no, name: `${r.first_name} ${r.last_name}`,
    recordId: r.record_id || null, status: r.status || null, remarks: r.remarks || null,
  })));
}

export const recordSchema = z.object({
  classSectionId: z.number().int().positive(),
  date: dateStr,
  subjectId: z.number().int().positive().optional(),
  records: z.array(z.object({
    studentId: z.number().int().positive(),
    status: z.enum(ATTENDANCE_STATUSES),
    remarks: z.string().trim().max(255).optional(),
  })).min(1).max(200),
});

const STATUS_LABEL: Record<string, string> = {
  absent: 'absent', late: 'late', early_departure: 'left early', sick_leave: 'on sick leave',
};

/** POST /attendance — FR-075..FR-082, FR-086 (idempotent upsert per session). */
export async function recordAttendance(req: Request, res: Response) {
  const ctx = auth(req);
  const body = req.body as z.infer<typeof recordSchema>;
  if (body.date > toSqlDate()) throw badRequest('Attendance cannot be recorded for a future date');
  const { schoolId } = await assertSectionAccess(ctx, body.classSectionId);
  const enrolled = await query<{ student_id: number; first_name: string }>(
    `SELECT e.student_id, s.first_name FROM student_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_section_id = ? AND e.status = 'active'`, [body.classSectionId],
  );
  const names = new Map(enrolled.map((e) => [e.student_id, e.first_name]));
  const notEnrolled = body.records.filter((r) => !names.has(r.studentId)).map((r) => r.studentId);
  if (notEnrolled.length) throw badRequest(`Students not enrolled in this section: ${notEnrolled.join(', ')}`);
  const ids = body.records.map((r) => r.studentId);
  if (new Set(ids).size !== ids.length) throw badRequest('Each student may appear only once');

  const session = sessionKey(body.subjectId);
  await transaction(async (conn) => {
    const values = body.records.map((r) => [schoolId, r.studentId, body.classSectionId, body.subjectId || null, body.date, session, r.status, r.remarks || null, ctx.userId]);
    await execute(
      `INSERT INTO attendance_records (school_id, student_id, class_section_id, subject_id, attendance_date, session_key, status, remarks, recorded_by)
       VALUES ? ON DUPLICATE KEY UPDATE status = VALUES(status), remarks = VALUES(remarks), recorded_by = VALUES(recorded_by), updated_at = UTC_TIMESTAMP()`,
      [values], conn,
    );
  });

  // Notifications (FR-082/FR-160) for daily sessions only, to avoid one alert per lesson.
  const notifications: NotificationInput[] = [];
  if (session === 'DAY') {
    for (const r of body.records.filter((x) => STATUS_LABEL[x.status])) {
      const guardians = await guardianUserIds(r.studentId);
      for (const userId of guardians) {
        notifications.push({
          userId, schoolId, category: 'attendance',
          title: `${names.get(r.studentId)} was marked ${STATUS_LABEL[r.status]} on ${body.date}`,
          body: r.remarks || 'If this is unexpected, you can submit an explanation from the attendance page.',
          link: `/attendance?studentId=${r.studentId}`,
          dedupeKey: `att:${r.studentId}:${body.date}:${r.status}`,
        });
      }
      // FR-081: repeated absences.
      if (r.status === 'absent') {
        const recent = await query<{ status: string }>(
          `SELECT status FROM attendance_records WHERE student_id = ? AND session_key = 'DAY' AND attendance_date <= ? ORDER BY attendance_date DESC LIMIT 10`,
          [r.studentId, body.date],
        );
        const streak = currentAbsenceStreak(recent.map((x) => x.status).reverse());
        if (streak >= REPEATED_ABSENCE_THRESHOLD) {
          for (const userId of guardians) {
            notifications.push({
              userId, schoolId, category: 'attendance',
              title: `${names.get(r.studentId)} has been absent ${streak} school days in a row`,
              body: 'Please contact the class teacher if you need support.',
              link: `/attendance?studentId=${r.studentId}`,
              dedupeKey: `att-streak:${r.studentId}:${body.date}`,
            });
          }
        }
      }
    }
  }
  const queued = await notify(notifications);
  await audit(req, 'attendance.recorded', 'class_section', body.classSectionId, { date: body.date, session, count: body.records.length });
  ok(res, { saved: body.records.length, notificationsQueued: queued });
}

export const updateSchema = z.object({ status: z.enum(ATTENDANCE_STATUSES), remarks: z.string().trim().max(255).optional() });

export async function updateAttendance(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const record = await queryOne(`SELECT id, class_section_id, status FROM attendance_records WHERE id = ?`, [id]);
  if (!record) throw notFound('Attendance record');
  await assertSectionAccess(ctx, record.class_section_id);
  const body = req.body as z.infer<typeof updateSchema>;
  await execute(`UPDATE attendance_records SET status = ?, remarks = ?, recorded_by = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`,
    [body.status, body.remarks || null, ctx.userId, id]);
  await audit(req, 'attendance.updated', 'attendance_record', id, { from: record.status, to: body.status });
  ok(res, { ok: true });
}

/** GET /attendance/reports — FR-085. */
export async function attendanceReport(req: Request, res: Response) {
  const ctx = auth(req);
  const sectionId = optionalInt(req.query.classSectionId);
  if (!sectionId) throw badRequest('classSectionId is required');
  await assertSectionAccess(ctx, sectionId);
  const from = req.query.from ? parse(dateStr, req.query.from) : '1970-01-01';
  const to = req.query.to ? parse(dateStr, req.query.to) : '2999-12-31';
  const students = await query(
    `SELECT s.id, s.student_no, s.first_name, s.last_name FROM student_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_section_id = ? AND e.status = 'active' ORDER BY s.last_name, s.first_name`, [sectionId],
  );
  const records = await query<{ student_id: number; status: string; attendance_date: string }>(
    `SELECT student_id, status, attendance_date FROM attendance_records
      WHERE class_section_id = ? AND session_key = 'DAY' AND attendance_date BETWEEN ? AND ? ORDER BY attendance_date`,
    [sectionId, from, to],
  );
  ok(res, students.map((s) => {
    const mine = records.filter((r) => r.student_id === s.id);
    const counts = new Map<string, number>();
    mine.forEach((r) => counts.set(r.status, (counts.get(r.status) || 0) + 1));
    const summary = summarize(Array.from(counts.entries()).map(([status, count]) => ({ status, count })));
    const consecutiveAbsences = longestAbsenceStreak(mine.map((r) => r.status));
    return {
      studentId: s.id, name: `${s.first_name} ${s.last_name}`, studentNo: s.student_no, ...summary,
      consecutiveAbsences, flagged: consecutiveAbsences >= REPEATED_ABSENCE_THRESHOLD || (summary.rate !== null && summary.rate < 85),
    };
  }));
}

export const explanationSchema = z.object({
  attendanceRecordId: z.number().int().positive(),
  explanation: z.string().trim().min(5).max(2000),
  fileId: z.number().int().positive().optional(),
});

/** FR-083: parents explain an absence for their own child. */
export async function submitExplanation(req: Request, res: Response) {
  const ctx = auth(req);
  if (!ctx.parentId) throw forbidden('Only parents can submit absence explanations');
  const body = req.body as z.infer<typeof explanationSchema>;
  const record = await queryOne(`SELECT id, student_id, status, class_section_id, school_id, attendance_date FROM attendance_records WHERE id = ?`, [body.attendanceRecordId]);
  if (!record) throw notFound('Attendance record');
  const { relation } = await assertStudentAccess(ctx, record.student_id);
  if (relation !== 'parent') throw forbidden();
  if (!['absent', 'late', 'early_departure'].includes(record.status)) throw badRequest('Only absences, late arrivals and early departures can be explained');
  const pending = await queryOne(`SELECT id FROM attendance_explanations WHERE attendance_record_id = ? AND status = 'pending'`, [record.id]);
  if (pending) throw badRequest('An explanation for this record is already awaiting review');
  const r = await transaction(async (conn) => {
    const ins = await execute(`INSERT INTO attendance_explanations (attendance_record_id, submitted_by, explanation, file_id) VALUES (?,?,?,?)`,
      [record.id, ctx.userId, body.explanation, body.fileId || null], conn);
    if (body.fileId) await claimFiles(conn, ctx, [body.fileId], ['explanation', 'student_document'], 'attendance_explanation', ins.insertId);
    return ins;
  });
  const teachers = await query<{ user_id: number }>(
    `SELECT t.user_id FROM teacher_assignments ta JOIN teachers t ON t.id = ta.teacher_id WHERE ta.class_section_id = ? AND ta.is_class_teacher = 1`,
    [record.class_section_id],
  );
  await notify(teachers.map((t) => ({
    userId: t.user_id, schoolId: record.school_id, category: 'attendance' as const,
    title: `Absence explanation submitted for ${record.attendance_date}`, link: '/attendance?tab=explanations',
    dedupeKey: `att-expl:${r.insertId}`,
  })));
  created(res, { id: r.insertId });
}

/** GET /attendance/explanations — FR-084 review queue scoped to the reviewer. */
export async function listExplanations(req: Request, res: Response) {
  const ctx = auth(req);
  const status = String(req.query.status || 'pending');
  const where = ['a.school_id = ?', 'ex.status = ?'];
  const params: unknown[] = [ctx.schoolId, status];
  if (ctx.parentId) {
    where.push('ex.submitted_by = ?');
    params.push(ctx.userId);
  } else if (!isSchoolWide(ctx) && !ctx.roles.includes('school_admin')) {
    if (!ctx.teacherId) throw forbidden();
    const sections = await teacherSectionIds(ctx.teacherId);
    if (!sections.length) return ok(res, []);
    where.push('a.class_section_id IN (?)');
    params.push(sections);
  }
  const rows = await query(
    `SELECT ex.id, ex.explanation, ex.status, ex.created_at, ex.review_note, ex.file_id, a.id AS record_id, a.attendance_date, a.status AS attendance_status,
            s.id AS student_id, CONCAT(s.first_name, ' ', s.last_name) AS student_name,
            CONCAT(u.first_name, ' ', u.last_name) AS submitted_by
       FROM attendance_explanations ex
       JOIN attendance_records a ON a.id = ex.attendance_record_id
       JOIN students s ON s.id = a.student_id
       JOIN users u ON u.id = ex.submitted_by
      WHERE ${where.join(' AND ')} ORDER BY ex.created_at DESC LIMIT 200`,
    params,
  );
  const files = await filesFor('attendance_explanation', rows.filter((r) => r.file_id).map((r) => r.id));
  ok(res, rows.map((r) => ({
    id: r.id, explanation: r.explanation, status: r.status, reviewNote: r.review_note, createdAt: isoFromSql(r.created_at),
    file: ((files.get(r.id) || [])[0]) || null,
    attendanceRecordId: r.record_id, date: r.attendance_date, attendanceStatus: r.attendance_status,
    studentId: r.student_id, studentName: r.student_name, submittedBy: r.submitted_by,
  })));
}

export const reviewSchema = z.object({ status: z.enum(['accepted', 'rejected']), reviewNote: z.string().trim().max(255).optional() });

export async function reviewExplanation(req: Request, res: Response) {
  const ctx = auth(req);
  if (!hasPermission(ctx, 'attendance.review')) throw forbidden();
  const id = idParam(req);
  const body = req.body as z.infer<typeof reviewSchema>;
  const ex = await queryOne(
    `SELECT ex.id, ex.status, ex.submitted_by, a.id AS record_id, a.class_section_id, a.school_id, a.attendance_date
       FROM attendance_explanations ex JOIN attendance_records a ON a.id = ex.attendance_record_id WHERE ex.id = ?`, [id],
  );
  if (!ex) throw notFound('Explanation');
  await assertSectionAccess(ctx, ex.class_section_id);
  if (ex.status !== 'pending') throw badRequest('This explanation has already been reviewed');
  await transaction(async (conn) => {
    await execute(`UPDATE attendance_explanations SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(), review_note = ? WHERE id = ?`,
      [body.status, ctx.userId, body.reviewNote || null, id], conn);
    if (body.status === 'accepted') {
      await execute(`UPDATE attendance_records SET status = 'excused', updated_at = UTC_TIMESTAMP() WHERE id = ?`, [ex.record_id], conn);
    }
  });
  await notify([{
    userId: ex.submitted_by, schoolId: ex.school_id, category: 'attendance',
    title: `Your absence explanation for ${ex.attendance_date} was ${body.status}`, body: body.reviewNote, dedupeKey: `att-expl-review:${id}`,
  }]);
  await audit(req, 'attendance.explanation_reviewed', 'attendance_explanation', id, { status: body.status });
  ok(res, { ok: true });
}
