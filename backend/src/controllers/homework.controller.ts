import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { auth } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess, isSchoolWide } from '../services/access.service';
import { audit } from '../services/audit.service';
import { guardianUserIds, notify, NotificationInput } from '../services/notification.service';
import { studentHomework } from '../repositories/student.repository';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok, optionalInt } from '../utils/http';
import { isoFromSql, sqlFromIso, toSqlDate } from '../utils/dates';
import { validateMarks } from '../utils/grading';
import { claimFiles, fileRef, filesFor } from '../services/file.service';

/** GET /homework — teacher overview, or a student's homework (FR-096..FR-099). */
export async function listHomework(req: Request, res: Response) {
  const ctx = auth(req);
  const studentId = optionalInt(req.query.studentId) || (ctx.studentId || undefined);
  if (studentId) {
    await assertStudentAccess(ctx, studentId);
    return ok(res, await studentHomework(studentId));
  }
  if (ctx.parentId) throw badRequest('studentId is required');
  const sectionId = optionalInt(req.query.classSectionId);
  const where: string[] = ['h.school_id = ?'];
  const params: unknown[] = [ctx.schoolId];
  if (sectionId) {
    await assertSectionAccess(ctx, sectionId);
    where.push('h.class_section_id = ?');
    params.push(sectionId);
  } else if (!isSchoolWide(ctx)) {
    if (!ctx.teacherId) throw forbidden();
    where.push('h.teacher_id = ?');
    params.push(ctx.teacherId);
  }
  const rows = await query(
    `SELECT h.id, h.title, h.due_at, h.max_marks, h.class_section_id, sub.name AS subject_name, CONCAT(c.name, ' - ', cs.name) AS label,
            COUNT(ha.id) AS assigned,
            SUM(CASE WHEN ha.status IN ('submitted','late','graded') THEN 1 ELSE 0 END) AS submitted,
            SUM(CASE WHEN ha.status = 'graded' THEN 1 ELSE 0 END) AS graded
       FROM homework h
       JOIN subjects sub ON sub.id = h.subject_id
       JOIN class_sections cs ON cs.id = h.class_section_id JOIN classes c ON c.id = cs.class_id
       LEFT JOIN homework_assignments ha ON ha.homework_id = h.id
      WHERE ${where.join(' AND ')}
      GROUP BY h.id, h.title, h.due_at, h.max_marks, h.class_section_id, sub.name, c.name, cs.name
      ORDER BY h.due_at DESC LIMIT 200`,
    params,
  );
  ok(res, rows.map((r) => ({
    id: r.id, title: r.title, subjectName: r.subject_name, label: r.label, classSectionId: r.class_section_id,
    dueAt: isoFromSql(r.due_at), maxMarks: r.max_marks,
    assigned: Number(r.assigned), submitted: Number(r.submitted || 0), graded: Number(r.graded || 0),
  })));
}

export const createHomeworkSchema = z.object({
  classSectionId: z.number().int().positive(),
  subjectId: z.number().int().positive(),
  title: z.string().trim().min(1).max(191),
  description: z.string().trim().max(10000).optional(),
  dueAt: z.string().min(10).max(40),
  maxMarks: z.number().positive().max(1000).optional(),
  studentIds: z.array(z.number().int().positive()).max(200).optional(),
  attachmentFileId: z.number().int().positive().optional(),
});

/** POST /homework — FR-087..FR-090, notifies guardians (FR-100/FR-161). */
export async function createHomework(req: Request, res: Response) {
  const ctx = auth(req);
  if (!ctx.teacherId) throw forbidden('Only teachers can create homework');
  const body = req.body as z.infer<typeof createHomeworkSchema>;
  const { schoolId } = await assertSectionAccess(ctx, body.classSectionId);
  const teaches = await queryOne(
    `SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class_section_id = ? AND (subject_id = ? OR is_class_teacher = 1) LIMIT 1`,
    [ctx.teacherId, body.classSectionId, body.subjectId],
  );
  if (!teaches) throw forbidden('You are not assigned to teach this subject in this class');
  let dueAt: string;
  try { dueAt = sqlFromIso(body.dueAt); } catch { throw badRequest('Invalid dueAt', [{ path: 'dueAt', message: 'Invalid date' }]); }
  if (new Date(body.dueAt).getTime() < Date.now()) throw badRequest('The due date must be in the future', [{ path: 'dueAt', message: 'Must be in the future' }]);

  const section = await query<{ student_id: number; first_name: string }>(
    `SELECT e.student_id, s.first_name FROM student_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_section_id = ? AND e.status = 'active' AND s.status = 'active'`, [body.classSectionId],
  );
  let targets = section;
  if (body.studentIds && body.studentIds.length) {
    const set = new Set(body.studentIds);
    targets = section.filter((s) => set.has(s.student_id));
    if (targets.length !== set.size) throw badRequest('Some students are not enrolled in this class');
  }
  if (!targets.length) throw badRequest('There are no students to assign this homework to');

  const id = await transaction(async (conn) => {
    const r = await execute(
      `INSERT INTO homework (school_id, class_section_id, subject_id, teacher_id, title, description, assigned_date, due_at, max_marks, target)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [schoolId, body.classSectionId, body.subjectId, ctx.teacherId, body.title, body.description || null, toSqlDate(), dueAt,
        body.maxMarks || null, body.studentIds && body.studentIds.length ? 'individual' : 'class'], conn,
    );
    if (body.attachmentFileId) {
      await claimFiles(conn, ctx, [body.attachmentFileId], ['homework'], 'homework', r.insertId);
      await execute(`UPDATE homework SET attachment_file_id = ? WHERE id = ?`, [body.attachmentFileId, r.insertId], conn);
    }
    await execute(`INSERT INTO homework_assignments (homework_id, student_id) VALUES ?`, [targets.map((t) => [r.insertId, t.student_id])], conn);
    return r.insertId;
  });

  const notifications: NotificationInput[] = [];
  for (const t of targets) {
    for (const userId of await guardianUserIds(t.student_id)) {
      notifications.push({
        userId, schoolId, category: 'homework', title: `New homework for ${t.first_name}: ${body.title}`,
        body: `Due ${new Date(body.dueAt).toUTCString()}`, link: `/homework?studentId=${t.student_id}`, dedupeKey: `hw-new:${id}:${t.student_id}`,
      });
    }
  }
  const studentUsers = await query<{ user_id: number }>(`SELECT user_id FROM students WHERE id IN (?) AND user_id IS NOT NULL`, [targets.map((t) => t.student_id)]);
  studentUsers.forEach((s) => notifications.push({ userId: s.user_id, schoolId, category: 'homework', title: `New homework: ${body.title}`, link: `/homework`, dedupeKey: `hw-new:${id}` }));
  await notify(notifications);
  await audit(req, 'homework.created', 'homework', id, { students: targets.length });
  created(res, { id, assigned: targets.length });
}

async function loadHomework(id: number) {
  const hw = await queryOne(
    `SELECT h.*, sub.name AS subject_name, CONCAT(c.name, ' - ', cs.name) AS label
       FROM homework h JOIN subjects sub ON sub.id = h.subject_id
       JOIN class_sections cs ON cs.id = h.class_section_id JOIN classes c ON c.id = cs.class_id WHERE h.id = ?`, [id],
  );
  if (!hw) throw notFound('Homework');
  return hw;
}

export async function getHomework(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const hw = await loadHomework(id);
  if (!ctx.roles.includes('super_admin') && hw.school_id !== ctx.schoolId) throw notFound('Homework');
  let studentFilter: number | null = null;
  if (ctx.studentId) studentFilter = ctx.studentId;
  else if (ctx.parentId) {
    const sid = optionalInt(req.query.studentId);
    if (!sid) throw badRequest('studentId is required');
    await assertStudentAccess(ctx, sid);
    studentFilter = sid;
  } else {
    await assertSectionAccess(ctx, hw.class_section_id);
  }
  const subs = await query(
    `SELECT s.id AS student_id, CONCAT(s.first_name, ' ', s.last_name) AS name, ha.status,
            hs.id AS submission_id, hs.content, hs.submitted_at, hs.is_late, hs.marks, hs.feedback
       FROM homework_assignments ha JOIN students s ON s.id = ha.student_id
       LEFT JOIN homework_submissions hs ON hs.homework_assignment_id = ha.id
      WHERE ha.homework_id = ? ${studentFilter ? 'AND ha.student_id = ?' : ''} ORDER BY s.last_name, s.first_name`,
    studentFilter ? [id, studentFilter] : [id],
  );
  if (studentFilter && !subs.length) throw notFound('Homework');
  const files = await filesFor('homework_submission', subs.filter((s) => s.submission_id).map((s) => s.submission_id));
  ok(res, {
    id: hw.id, title: hw.title, description: hw.description, subjectName: hw.subject_name, label: hw.label,
    dueAt: isoFromSql(hw.due_at), maxMarks: hw.max_marks, attachment: await fileRef(hw.attachment_file_id),
    submissions: subs.map((s) => ({
      studentId: s.student_id, name: s.name, status: s.status, content: s.content, submittedAt: isoFromSql(s.submitted_at),
      isLate: !!s.is_late, marks: s.marks, feedback: s.feedback, files: (s.submission_id && files.get(s.submission_id)) || [],
    })),
  });
}

export const submitSchema = z.object({
  content: z.string().trim().max(20000).optional(),
  fileIds: z.array(z.number().int().positive()).max(5).optional(),
}).refine((b) => Boolean((b.content && b.content.length) || (b.fileIds && b.fileIds.length)), { message: 'Write an answer or attach a file', path: ['content'] });

/** POST /homework/:id/submit — FR-092; resubmission allowed until graded. */
export async function submitHomework(req: Request, res: Response) {
  const ctx = auth(req);
  if (!ctx.studentId) throw forbidden('Only students can submit homework');
  const id = idParam(req);
  const hw = await loadHomework(id);
  const assignment = await queryOne(`SELECT id, status FROM homework_assignments WHERE homework_id = ? AND student_id = ?`, [id, ctx.studentId]);
  if (!assignment) throw notFound('Homework');
  if (assignment.status === 'graded') throw badRequest('This homework has already been graded');
  const body = req.body as z.infer<typeof submitSchema>;
  const isLate = new Date(isoFromSql(hw.due_at)!).getTime() < Date.now();
  await transaction(async (conn) => {
    await execute(
      `INSERT INTO homework_submissions (homework_assignment_id, content, submitted_at, is_late) VALUES (?,?,UTC_TIMESTAMP(),?)
       ON DUPLICATE KEY UPDATE content = VALUES(content), submitted_at = VALUES(submitted_at), is_late = VALUES(is_late)`,
      [assignment.id, body.content || '', isLate ? 1 : 0], conn,
    );
    if (body.fileIds && body.fileIds.length) {
      const sub = await queryOne<{ id: number }>(`SELECT id FROM homework_submissions WHERE homework_assignment_id = ?`, [assignment.id], conn);
      await claimFiles(conn, ctx, body.fileIds, ['submission'], 'homework_submission', sub!.id);
      await execute(`INSERT INTO homework_submission_files (submission_id, file_id) VALUES ?`, [body.fileIds.map((f) => [sub!.id, f])], conn);
    }
    await execute(`UPDATE homework_assignments SET status = ? WHERE id = ?`, [isLate ? 'late' : 'submitted', assignment.id], conn);
  });
  await audit(req, 'homework.submitted', 'homework', id);
  ok(res, { ok: true, isLate });
}

export const feedbackSchema = z.object({
  studentId: z.number().int().positive(),
  marks: z.number().min(0).optional(),
  feedback: z.string().trim().min(1).max(5000),
});

/** POST /homework/:id/feedback — FR-094/FR-095. */
export async function gradeHomework(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const hw = await loadHomework(id);
  await assertSectionAccess(ctx, hw.class_section_id);
  if (!ctx.teacherId) throw forbidden();
  const body = req.body as z.infer<typeof feedbackSchema>;
  if (body.marks !== undefined) {
    if (!hw.max_marks) throw badRequest('This homework is not marked; send feedback only');
    const err = validateMarks(body.marks, Number(hw.max_marks));
    if (err) throw badRequest(err, [{ path: 'marks', message: err }]);
  }
  const assignment = await queryOne(`SELECT id FROM homework_assignments WHERE homework_id = ? AND student_id = ?`, [id, body.studentId]);
  if (!assignment) throw notFound('Assignment');
  await transaction(async (conn) => {
    await execute(
      `INSERT INTO homework_submissions (homework_assignment_id, submitted_at, marks, feedback, graded_by, graded_at)
       VALUES (?, UTC_TIMESTAMP(), ?, ?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE marks = VALUES(marks), feedback = VALUES(feedback), graded_by = VALUES(graded_by), graded_at = VALUES(graded_at)`,
      [assignment.id, body.marks === undefined ? null : body.marks, body.feedback, ctx.userId], conn,
    );
    await execute(`UPDATE homework_assignments SET status = 'graded' WHERE id = ?`, [assignment.id], conn);
  });
  const studentUser = await queryOne<{ user_id: number | null }>(`SELECT user_id FROM students WHERE id = ?`, [body.studentId]);
  const recipients = [...(await guardianUserIds(body.studentId)), ...(studentUser && studentUser.user_id ? [studentUser.user_id] : [])];
  await notify(recipients.map((userId) => ({
    userId, schoolId: hw.school_id, category: 'homework' as const, title: `Feedback on "${hw.title}"`,
    body: body.feedback.slice(0, 200), link: `/homework/${id}?studentId=${body.studentId}`, dedupeKey: `hw-graded:${id}:${body.studentId}`,
  })));
  await audit(req, 'homework.graded', 'homework', id, { studentId: body.studentId });
  ok(res, { ok: true });
}
