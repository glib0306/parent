import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { auth, hasPermission, schoolScope } from '../middleware/auth';
import { assertSectionAccess, currentYearId, isSchoolWide, teacherSectionIds } from '../services/access.service';
import { audit } from '../services/audit.service';
import { guardianUserIds, notify, NotificationInput } from '../services/notification.service';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok } from '../utils/http';
import { GradeBand, DEFAULT_SCALE, gradeFor, percentage, validateMarks } from '../utils/grading';

const EXAM_TYPES = ['daily', 'weekly', 'monthly', 'midterm', 'final', 'practical', 'oral', 'project'] as const;
const STATUSES = ['draft', 'scheduled', 'marks_entry', 'pending_approval', 'approved', 'published'] as const;

async function loadExam(req: Request, id: number) {
  const ctx = auth(req);
  const exam = await queryOne(
    `SELECT x.*, t.name AS term_name FROM examinations x LEFT JOIN academic_terms t ON t.id = x.academic_term_id WHERE x.id = ?`, [id],
  );
  if (!exam || (!ctx.roles.includes('super_admin') && exam.school_id !== ctx.schoolId)) throw notFound('Examination');
  return exam;
}

export async function listExams(req: Request, res: Response) {
  const ctx = auth(req);
  const schoolId = schoolScope(req);
  // Families only ever see published examinations.
  const familyOnly = !!(ctx.parentId || ctx.studentId) && !ctx.teacherId;
  const rows = await query(
    `SELECT x.id, x.name, x.exam_type, x.status, x.academic_year_id, x.weight, t.name AS term_name,
            (SELECT COUNT(*) FROM examination_schedules es WHERE es.examination_id = x.id) AS schedule_count
       FROM examinations x LEFT JOIN academic_terms t ON t.id = x.academic_term_id
      WHERE x.school_id = ? ${familyOnly ? "AND x.status = 'published'" : ''}
      ORDER BY x.created_at DESC`,
    [schoolId],
  );
  ok(res, rows.map((r) => ({
    id: r.id, name: r.name, examType: r.exam_type, status: r.status, academicYearId: r.academic_year_id,
    termName: r.term_name, weight: r.weight, scheduleCount: Number(r.schedule_count),
  })));
}

export const createExamSchema = z.object({
  name: z.string().trim().min(1).max(191),
  examType: z.enum(EXAM_TYPES),
  academicYearId: z.number().int().positive().optional(),
  academicTermId: z.number().int().positive().optional(),
  weight: z.number().min(0).max(100).optional(),
  gradingScaleId: z.number().int().positive().optional(),
});

/** FR-102..FR-111. */
export async function createExam(req: Request, res: Response) {
  const ctx = auth(req);
  const schoolId = schoolScope(req);
  const body = req.body as z.infer<typeof createExamSchema>;
  const yearId = body.academicYearId || (await currentYearId(schoolId));
  if (!yearId) throw badRequest('No academic year configured');
  const scale = body.gradingScaleId
    ? body.gradingScaleId
    : (await queryOne<{ id: number }>(`SELECT id FROM grading_scales WHERE school_id = ? ORDER BY is_default DESC LIMIT 1`, [schoolId]) || { id: null }).id;
  const r = await execute(
    `INSERT INTO examinations (school_id, academic_year_id, academic_term_id, name, exam_type, weight, grading_scale_id, created_by)
     VALUES (?,?,?,?,?,?,?,?)`,
    [schoolId, yearId, body.academicTermId || null, body.name, body.examType, body.weight === undefined ? 100 : body.weight, scale, ctx.userId],
  );
  await audit(req, 'exam.created', 'examination', r.insertId);
  created(res, { id: r.insertId });
}

export async function getExam(req: Request, res: Response) {
  const ctx = auth(req);
  const exam = await loadExam(req, idParam(req));
  let sectionFilter: number[] | null = null;
  if (!isSchoolWide(ctx) && !hasPermission(ctx, 'exams.manage')) {
    if (!ctx.teacherId) throw forbidden();
    sectionFilter = await teacherSectionIds(ctx.teacherId);
    if (!sectionFilter.length) sectionFilter = [0];
  }
  const schedules = await query(
    `SELECT es.id, es.class_section_id, CONCAT(c.name, ' - ', cs.name) AS label, es.subject_id, sub.name AS subject_name,
            es.exam_date, es.start_time, es.end_time, es.room, es.max_marks, es.pass_marks,
            (SELECT COUNT(*) FROM examination_results er WHERE er.examination_schedule_id = es.id) AS results_entered,
            (SELECT COUNT(*) FROM student_enrollments e WHERE e.class_section_id = es.class_section_id AND e.status = 'active') AS student_count
       FROM examination_schedules es
       JOIN class_sections cs ON cs.id = es.class_section_id JOIN classes c ON c.id = cs.class_id
       JOIN subjects sub ON sub.id = es.subject_id
      WHERE es.examination_id = ? ${sectionFilter ? 'AND es.class_section_id IN (?)' : ''}
      ORDER BY es.exam_date, c.name, cs.name`,
    sectionFilter ? [exam.id, sectionFilter] : [exam.id],
  );
  ok(res, {
    id: exam.id, name: exam.name, examType: exam.exam_type, status: exam.status, academicYearId: exam.academic_year_id,
    termName: exam.term_name, weight: exam.weight,
    schedules: schedules.map((s) => ({
      id: s.id, classSectionId: s.class_section_id, label: s.label, subjectId: s.subject_id, subjectName: s.subject_name,
      examDate: s.exam_date, startTime: s.start_time, endTime: s.end_time, room: s.room,
      maxMarks: s.max_marks, passMarks: s.pass_marks, resultsEntered: Number(s.results_entered), studentCount: Number(s.student_count),
    })),
  });
}

export const scheduleSchema = z.object({
  classSectionId: z.number().int().positive(),
  subjectId: z.number().int().positive(),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  room: z.string().trim().max(60).optional(),
  maxMarks: z.number().positive().max(1000),
  passMarks: z.number().min(0).optional(),
});

/** FR-112. */
export async function addSchedule(req: Request, res: Response) {
  const ctx = auth(req);
  const exam = await loadExam(req, idParam(req));
  const body = req.body as z.infer<typeof scheduleSchema>;
  if (body.passMarks !== undefined && body.passMarks > body.maxMarks) throw badRequest('passMarks cannot exceed maxMarks');
  if (['approved', 'published'].includes(exam.status)) throw badRequest('Cannot change the schedule of an approved examination');
  await assertSectionAccess(ctx, body.classSectionId);
  const sub = await queryOne(`SELECT id FROM subjects WHERE id = ? AND school_id = ?`, [body.subjectId, exam.school_id]);
  if (!sub) throw badRequest('Subject not found');
  const r = await execute(
    `INSERT INTO examination_schedules (examination_id, class_section_id, subject_id, exam_date, start_time, end_time, room, max_marks, pass_marks)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [exam.id, body.classSectionId, body.subjectId, body.examDate, body.startTime || null, body.endTime || null, body.room || null, body.maxMarks, body.passMarks === undefined ? null : body.passMarks],
  );
  if (exam.status === 'draft') await execute(`UPDATE examinations SET status = 'scheduled' WHERE id = ?`, [exam.id]);
  const students = await query<{ student_id: number }>(`SELECT student_id FROM student_enrollments WHERE class_section_id = ? AND status = 'active'`, [body.classSectionId]);
  const notifications: NotificationInput[] = [];
  for (const s of students) {
    for (const userId of await guardianUserIds(s.student_id)) {
      notifications.push({ userId, schoolId: exam.school_id, category: 'examination', title: `${exam.name} scheduled on ${body.examDate}`, link: '/examinations', dedupeKey: `exam-sched:${r.insertId}` });
    }
  }
  await notify(notifications);
  await audit(req, 'exam.schedule_added', 'examination', exam.id, { scheduleId: r.insertId });
  created(res, { id: r.insertId });
}

async function loadSchedule(req: Request, scheduleId: number) {
  const s = await queryOne(
    `SELECT es.*, x.school_id, x.status AS exam_status, x.grading_scale_id, x.name AS exam_name
       FROM examination_schedules es JOIN examinations x ON x.id = es.examination_id WHERE es.id = ?`, [scheduleId],
  );
  const ctx = auth(req);
  if (!s || (!ctx.roles.includes('super_admin') && s.school_id !== ctx.schoolId)) throw notFound('Examination schedule');
  await assertSectionAccess(ctx, s.class_section_id);
  return s;
}

export async function scheduleResults(req: Request, res: Response) {
  const schedule = await loadSchedule(req, idParam(req, 'scheduleId'));
  const rows = await query(
    `SELECT s.id, s.student_no, s.first_name, s.last_name, er.marks, er.percentage, er.grade, er.is_absent, er.remarks
       FROM student_enrollments e JOIN students s ON s.id = e.student_id
       LEFT JOIN examination_results er ON er.student_id = s.id AND er.examination_schedule_id = ?
      WHERE e.class_section_id = ? AND e.status = 'active' ORDER BY s.last_name, s.first_name`,
    [schedule.id, schedule.class_section_id],
  );
  ok(res, {
    maxMarks: schedule.max_marks, examStatus: schedule.exam_status,
    rows: rows.map((r) => ({
      studentId: r.id, studentNo: r.student_no, name: `${r.first_name} ${r.last_name}`, marks: r.marks,
      percentage: r.percentage, grade: r.grade, isAbsent: !!r.is_absent, remarks: r.remarks,
    })),
  });
}

async function gradingScale(scaleId: number | null): Promise<GradeBand[]> {
  if (!scaleId) return DEFAULT_SCALE;
  const rows = await query(`SELECT grade, min_percent, max_percent, grade_point FROM grading_scale_details WHERE grading_scale_id = ?`, [scaleId]);
  return rows.length ? rows.map((r) => ({ grade: r.grade, minPercent: Number(r.min_percent), maxPercent: Number(r.max_percent), gradePoint: r.grade_point })) : DEFAULT_SCALE;
}

export const resultsSchema = z.object({
  scheduleId: z.number().int().positive(),
  results: z.array(z.object({
    studentId: z.number().int().positive(),
    marks: z.number().nullable().optional(),
    isAbsent: z.boolean().optional(),
    remarks: z.string().trim().max(255).optional(),
  })).min(1).max(200),
});

/** POST /examinations/:id/results — FR-113..FR-116, DBR-008. */
export async function submitResults(req: Request, res: Response) {
  const ctx = auth(req);
  if (!hasPermission(ctx, 'exams.enter_marks') && !hasPermission(ctx, 'exams.manage')) throw forbidden();
  const examId = idParam(req);
  const body = req.body as z.infer<typeof resultsSchema>;
  const schedule = await loadSchedule(req, body.scheduleId);
  if (schedule.examination_id !== examId) throw badRequest('Schedule does not belong to this examination');
  if (['pending_approval', 'approved', 'published'].includes(schedule.exam_status)) {
    throw badRequest('Marks are locked once the examination is submitted for approval');
  }
  if (ctx.teacherId && !isSchoolWide(ctx)) {
    const teaches = await queryOne(
      `SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class_section_id = ? AND (subject_id = ? OR is_class_teacher = 1) LIMIT 1`,
      [ctx.teacherId, schedule.class_section_id, schedule.subject_id],
    );
    if (!teaches) throw forbidden('You do not teach this subject in this class');
  }
  const enrolled = new Set((await query<{ student_id: number }>(
    `SELECT student_id FROM student_enrollments WHERE class_section_id = ? AND status = 'active'`, [schedule.class_section_id],
  )).map((r) => r.student_id));
  const maxMarks = Number(schedule.max_marks);
  const errors: { path: string; message: string }[] = [];
  body.results.forEach((r, i) => {
    if (!enrolled.has(r.studentId)) errors.push({ path: `results.${i}.studentId`, message: 'Student is not in this class' });
    if (!r.isAbsent) {
      if (r.marks === null || r.marks === undefined) errors.push({ path: `results.${i}.marks`, message: 'Marks are required unless absent' });
      else {
        const e = validateMarks(r.marks, maxMarks);
        if (e) errors.push({ path: `results.${i}.marks`, message: e });
      }
    }
  });
  if (errors.length) throw badRequest('Some marks are invalid', errors);
  const scale = await gradingScale(schedule.grading_scale_id);
  await transaction(async (conn) => {
    for (const r of body.results) {
      const pct = r.isAbsent || r.marks === null || r.marks === undefined ? null : percentage(r.marks, maxMarks);
      await execute(
        `INSERT INTO examination_results (examination_schedule_id, student_id, marks, percentage, grade, is_absent, remarks, recorded_by)
         VALUES (?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE marks = VALUES(marks), percentage = VALUES(percentage), grade = VALUES(grade),
           is_absent = VALUES(is_absent), remarks = VALUES(remarks), recorded_by = VALUES(recorded_by), updated_at = UTC_TIMESTAMP()`,
        [schedule.id, r.studentId, r.isAbsent ? null : r.marks, pct, pct === null ? null : gradeFor(pct, scale), r.isAbsent ? 1 : 0, r.remarks || null, ctx.userId],
        conn,
      );
    }
    if (schedule.exam_status === 'scheduled' || schedule.exam_status === 'draft') {
      await execute(`UPDATE examinations SET status = 'marks_entry' WHERE id = ?`, [examId], conn);
    }
  });
  await audit(req, 'exam.results_entered', 'examination_schedule', schedule.id, { count: body.results.length });
  ok(res, { saved: body.results.length });
}

export const statusSchema = z.object({ status: z.enum(STATUSES) });

const TRANSITIONS: Record<string, { to: string[]; permission: string }> = {
  pending_approval: { to: ['marks_entry', 'scheduled'], permission: 'exams.enter_marks' },
  marks_entry: { to: ['pending_approval'], permission: 'exams.approve' }, // send back for correction
  approved: { to: ['pending_approval'], permission: 'exams.approve' },
  published: { to: ['approved'], permission: 'exams.publish' },
  scheduled: { to: ['draft'], permission: 'exams.manage' },
};

/** POST /examinations/:id/status — FR-121 approval and publication workflow. */
export async function changeStatus(req: Request, res: Response) {
  const ctx = auth(req);
  const exam = await loadExam(req, idParam(req));
  const { status } = req.body as z.infer<typeof statusSchema>;
  const rule = TRANSITIONS[status];
  if (!rule || !rule.to.includes(exam.status)) throw badRequest(`Cannot move an examination from ${exam.status} to ${status}`);
  if (!hasPermission(ctx, rule.permission) && !hasPermission(ctx, 'exams.manage')) throw forbidden();
  if (status === 'approved' || status === 'published') {
    if (!hasPermission(ctx, status === 'approved' ? 'exams.approve' : 'exams.publish')) throw forbidden();
  }
  await execute(
    `UPDATE examinations SET status = ?, updated_at = UTC_TIMESTAMP()
       ${status === 'approved' ? ', approved_by = ?, approved_at = UTC_TIMESTAMP()' : ''}
       ${status === 'published' ? ', published_at = UTC_TIMESTAMP()' : ''}
     WHERE id = ?`,
    status === 'approved' ? [status, ctx.userId, exam.id] : [status, exam.id],
  );
  if (status === 'published') {
    const students = await query<{ student_id: number; first_name: string; user_id: number | null }>(
      `SELECT DISTINCT er.student_id, s.first_name, s.user_id FROM examination_results er
         JOIN examination_schedules es ON es.id = er.examination_schedule_id JOIN students s ON s.id = er.student_id
        WHERE es.examination_id = ?`, [exam.id],
    );
    const notifications: NotificationInput[] = [];
    for (const s of students) {
      for (const userId of await guardianUserIds(s.student_id)) {
        notifications.push({ userId, schoolId: exam.school_id, category: 'result', title: `${exam.name} results are available for ${s.first_name}`, link: `/students/${s.student_id}?tab=grades`, dedupeKey: `exam-pub:${exam.id}:${s.student_id}` });
      }
      if (s.user_id) notifications.push({ userId: s.user_id, schoolId: exam.school_id, category: 'result', title: `${exam.name} results are available`, link: '/dashboard', dedupeKey: `exam-pub:${exam.id}` });
    }
    await notify(notifications);
  }
  await audit(req, 'exam.status_changed', 'examination', exam.id, { from: exam.status, to: status });
  ok(res, { ok: true, status });
}
