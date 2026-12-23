import PDFDocument from 'pdfkit';
import { query, queryOne, execute } from '../database/pool';
import { AuthContext, hasPermission } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess, currentYearId } from './access.service';
import { storeFile } from './file.service';
import { notify } from './notification.service';
import { attendanceSummary, studentProgress } from '../repositories/student.repository';
import { badRequest, forbidden } from '../utils/errors';
import { gradeFor, GradeBand, DEFAULT_SCALE } from '../utils/grading';
import { toCsv, toXlsx } from '../utils/tabular';
import { logger } from '../utils/logger';
import { env } from '../config/env';

/**
 * Report generation (FR-195..FR-209). Requests are recorded in generated_reports and processed by
 * an in-process background queue so large reports never block the API (NFR-005). The generated
 * file is stored through the file service (category "report") and downloaded with authorization.
 */

export type ReportFormat = 'pdf' | 'xlsx' | 'csv';
export type ReportParam = 'studentId' | 'classSectionId' | 'subjectId' | 'examinationId' | 'from' | 'to';
export interface ReportParams { studentId?: number; classSectionId?: number; subjectId?: number; examinationId?: number; from?: string; to?: string; termId?: number }

type Cell = string | number | null;
export interface ReportSection { heading: string; header: string[]; rows: Cell[][]; note?: string }
export interface ReportDoc { title: string; subtitle?: string; meta: [string, string][]; sections: ReportSection[] }

type Audience = 'admin' | 'teacher' | 'family';
interface ReportType {
  type: string; title: string; description: string; formats: ReportFormat[]; params: ReportParam[]; required: ReportParam[];
  audiences: Audience[]; roles: string[];
}

const ALL: ReportFormat[] = ['pdf', 'xlsx', 'csv'];
const ADMIN_ROLES = ['school_admin', 'principal', 'academic_director', 'exam_officer'];
export const REPORT_TYPES: ReportType[] = [
  { type: 'student_progress', title: 'Student progress report', description: 'Subject averages, attendance and recent results for one student', formats: ALL, params: ['studentId'], required: ['studentId'], audiences: ['admin', 'teacher', 'family'], roles: [...ADMIN_ROLES, 'teacher', 'parent', 'student'] },
  { type: 'report_card', title: 'Report card', description: 'Term report card with grades per subject', formats: ['pdf'], params: ['studentId'], required: ['studentId'], audiences: ['admin', 'teacher', 'family'], roles: [...ADMIN_ROLES, 'teacher', 'parent', 'student'] },
  { type: 'attendance', title: 'Attendance report', description: 'Attendance counts and rate per student for a class and period', formats: ALL, params: ['classSectionId', 'from', 'to'], required: ['classSectionId'], audiences: ['admin', 'teacher'], roles: [...ADMIN_ROLES, 'teacher'] },
  { type: 'class_performance', title: 'Class performance report', description: 'Average per subject for every student in a class', formats: ALL, params: ['classSectionId', 'examinationId'], required: ['classSectionId'], audiences: ['admin', 'teacher'], roles: [...ADMIN_ROLES, 'teacher'] },
  { type: 'subject_performance', title: 'Subject performance report', description: 'Average and pass rate for a subject across classes', formats: ALL, params: ['subjectId', 'from', 'to'], required: ['subjectId'], audiences: ['admin'], roles: ADMIN_ROLES },
  { type: 'school_performance', title: 'School performance report', description: 'Academic average and attendance rate per class', formats: ALL, params: ['from', 'to'], required: [], audiences: ['admin'], roles: ADMIN_ROLES },
  { type: 'homework', title: 'Homework completion report', description: 'Assigned, submitted, late and graded counts per homework', formats: ALL, params: ['classSectionId', 'from', 'to'], required: ['classSectionId'], audiences: ['admin', 'teacher'], roles: [...ADMIN_ROLES, 'teacher'] },
  { type: 'examination', title: 'Examination report', description: 'Results summary per subject and class for one examination', formats: ALL, params: ['examinationId'], required: ['examinationId'], audiences: ['admin'], roles: ADMIN_ROLES },
  { type: 'development', title: 'Student development report', description: 'Behavior, achievements and observations summary', formats: ALL, params: ['classSectionId', 'from', 'to'], required: ['classSectionId'], audiences: ['admin', 'teacher'], roles: [...ADMIN_ROLES, 'teacher', 'counselor'] },
  { type: 'parent_engagement', title: 'Parent engagement report', description: 'Logins, messages, meetings and explanations per parent', formats: ALL, params: ['from', 'to'], required: [], audiences: ['admin'], roles: ADMIN_ROLES },
];

export function audienceOf(ctx: AuthContext): Audience | null {
  if (hasPermission(ctx, 'reports.view')) return 'admin';
  if (ctx.teacherId || ctx.roles.includes('counselor')) return 'teacher';
  if (ctx.parentId || ctx.studentId) return 'family';
  return null;
}

export function typesFor(ctx: AuthContext) {
  const a = audienceOf(ctx);
  return REPORT_TYPES.filter((t) => a && t.audiences.includes(a));
}

/** Validates the request and object-level access before anything is queued. */
export async function authorizeReport(ctx: AuthContext, type: string, format: string, params: ReportParams): Promise<ReportType> {
  const def = REPORT_TYPES.find((t) => t.type === type);
  if (!def) throw badRequest(`Unknown report type ${type}`);
  if (!def.formats.includes(format as ReportFormat)) throw badRequest(`${def.title} is available as ${def.formats.join(', ')}`);
  const audience = audienceOf(ctx);
  if (!audience || !def.audiences.includes(audience)) throw forbidden('You cannot run this report');
  for (const p of def.required) if (!params[p]) throw badRequest(`${p} is required for this report`, [{ path: `params.${p}`, message: 'Required' }]);
  for (const d of [params.from, params.to]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw badRequest('Dates must be YYYY-MM-DD');
  if (params.studentId) await assertStudentAccess(ctx, params.studentId);
  if (params.classSectionId) await assertSectionAccess(ctx, params.classSectionId);
  if (params.examinationId) {
    const x = await queryOne(`SELECT school_id FROM examinations WHERE id = ?`, [params.examinationId]);
    if (!x || x.school_id !== ctx.schoolId) throw badRequest('Examination not found');
  }
  if (params.subjectId) {
    const s = await queryOne(`SELECT school_id FROM subjects WHERE id = ?`, [params.subjectId]);
    if (!s || s.school_id !== ctx.schoolId) throw badRequest('Subject not found');
  }
  return def;
}

// ------------------------------------------------------------------------------------- builders

const round = (n: unknown) => (n === null || n === undefined ? null : Math.round(Number(n) * 10) / 10);
const range = (p: ReportParams) => (p.from || p.to ? `${p.from || '…'} to ${p.to || '…'}` : 'All dates');
const dateWhere = (col: string, p: ReportParams, params: unknown[]) => {
  let sql = '';
  if (p.from) { sql += ` AND ${col} >= ?`; params.push(p.from); }
  if (p.to) { sql += ` AND ${col} <= ?`; params.push(p.to); }
  return sql;
};

async function schoolName(schoolId: number): Promise<string> {
  const s = await queryOne(`SELECT name FROM schools WHERE id = ?`, [schoolId]);
  return s ? s.name : '';
}

async function sectionLabel(sectionId: number): Promise<string> {
  const r = await queryOne(`SELECT CONCAT(c.name, ' - ', cs.name) AS label FROM class_sections cs JOIN classes c ON c.id = cs.class_id WHERE cs.id = ?`, [sectionId]);
  return r ? r.label : `Section ${sectionId}`;
}

async function gradingScale(schoolId: number): Promise<GradeBand[]> {
  const rows = await query(
    `SELECT d.grade, d.min_percent, d.max_percent, d.grade_point FROM grading_scale_details d JOIN grading_scales g ON g.id = d.grading_scale_id
      WHERE g.school_id = ? AND g.is_default = 1 ORDER BY d.min_percent DESC`, [schoolId],
  );
  if (!rows.length) return DEFAULT_SCALE;
  return rows.map((r) => ({ grade: r.grade, minPercent: Number(r.min_percent), maxPercent: Number(r.max_percent), gradePoint: r.grade_point === null ? null : Number(r.grade_point) }));
}

async function studentHeader(studentId: number) {
  return queryOne(
    `SELECT s.id, s.student_no, s.first_name, s.last_name, s.school_id, CONCAT(c.name, ' - ', cs.name) AS label
       FROM students s LEFT JOIN student_enrollments e ON e.student_id = s.id AND e.status = 'active'
       LEFT JOIN class_sections cs ON cs.id = e.class_section_id LEFT JOIN classes c ON c.id = cs.class_id WHERE s.id = ?`, [studentId],
  );
}

async function buildStudentProgress(schoolId: number, p: ReportParams, familyOnly: boolean): Promise<ReportDoc> {
  const st = await studentHeader(p.studentId!);
  if (!st) throw badRequest('Student not found');
  const progress = await studentProgress(p.studentId!, familyOnly);
  const att = await attendanceSummary(p.studentId!);
  const scale = await gradingScale(schoolId);
  const results = await query(
    `SELECT x.name, sub.name AS subject, es.exam_date, er.marks, es.max_marks, er.percentage, er.grade, er.is_absent
       FROM examination_results er JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN examinations x ON x.id = es.examination_id JOIN subjects sub ON sub.id = es.subject_id
      WHERE er.student_id = ? ${familyOnly ? "AND x.status = 'published'" : ''} ORDER BY es.exam_date DESC LIMIT 30`, [p.studentId],
  );
  return {
    title: 'Student Progress Report',
    subtitle: `${st.first_name} ${st.last_name} (${st.student_no})`,
    meta: [['School', await schoolName(schoolId)], ['Class', st.label || '-'], ['Overall average', progress.overallAverage === null ? '-' : `${progress.overallAverage}%`],
      ['Attendance rate', att.rate === null ? '-' : `${att.rate}%`], ['Generated', new Date().toISOString().slice(0, 10)]],
    sections: [
      { heading: 'Subject averages', header: ['Subject', 'Average %', 'Grade', 'Results'], rows: progress.subjects.map((s) => [s.subjectName, s.average, gradeFor(s.average, scale), s.results.length]) },
      { heading: 'Attendance', header: ['Present', 'Absent', 'Late', 'Excused', 'Total days', 'Rate %'], rows: [[att.present, att.absent, att.late, att.excused + att.sickLeave, att.total, att.rate]] },
      { heading: 'Recent examination results', header: ['Examination', 'Subject', 'Date', 'Marks', 'Max', '%', 'Grade'], rows: results.map((r) => [r.name, r.subject, r.exam_date, r.is_absent ? 'Absent' : r.marks, r.max_marks, r.percentage, r.grade]) },
    ],
  };
}

export async function buildReportCard(schoolId: number, studentId: number, termId: number | undefined, familyOnly: boolean): Promise<ReportDoc> {
  const st = await studentHeader(studentId);
  if (!st) throw badRequest('Student not found');
  const yearId = await currentYearId(schoolId);
  const term = termId
    ? await queryOne(`SELECT t.id, t.name, t.start_date, t.end_date FROM academic_terms t JOIN academic_years y ON y.id = t.academic_year_id WHERE t.id = ? AND y.school_id = ?`, [termId, schoolId])
    : await queryOne(`SELECT id, name, start_date, end_date FROM academic_terms WHERE academic_year_id = ? AND start_date <= UTC_DATE() ORDER BY start_date DESC LIMIT 1`, [yearId]);
  if (termId && !term) throw badRequest('Term not found');
  const scale = await gradingScale(schoolId);
  const params: unknown[] = [studentId];
  let termSql = '';
  if (term) { termSql = ' AND (x.academic_term_id = ? OR (x.academic_term_id IS NULL AND es.exam_date BETWEEN ? AND ?))'; params.push(term.id, term.start_date, term.end_date); }
  const rows = await query(
    `SELECT sub.name AS subject, x.name AS exam, x.weight, er.percentage, er.is_absent
       FROM examination_results er JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN examinations x ON x.id = es.examination_id JOIN subjects sub ON sub.id = es.subject_id
      WHERE er.student_id = ? ${familyOnly ? "AND x.status = 'published'" : "AND x.status IN ('approved','published')"}${termSql}
      ORDER BY sub.name`, params,
  );
  const bySubject = new Map<string, { sum: number; w: number; exams: string[] }>();
  for (const r of rows) {
    if (r.percentage === null) continue;
    const e = bySubject.get(r.subject) || { sum: 0, w: 0, exams: [] };
    e.sum += Number(r.percentage) * Number(r.weight || 100);
    e.w += Number(r.weight || 100);
    e.exams.push(r.exam);
    bySubject.set(r.subject, e);
  }
  const subjects = Array.from(bySubject.entries()).map(([subject, e]) => {
    const avg = Math.round((e.sum / e.w) * 10) / 10;
    return [subject, avg, gradeFor(avg, scale), Array.from(new Set(e.exams)).join(', ')] as Cell[];
  });
  const overall = subjects.length ? Math.round((subjects.reduce((s, r) => s + Number(r[1]), 0) / subjects.length) * 10) / 10 : null;
  const att = await attendanceSummary(studentId, term ? term.start_date : undefined, term ? term.end_date : undefined);
  const remarks = await query(
    `SELECT o.observation FROM teacher_observations o WHERE o.student_id = ? AND o.is_parent_visible = 1 AND o.is_confidential = 0
      ${term ? 'AND DATE(o.created_at) BETWEEN ? AND ?' : ''} ORDER BY o.created_at DESC LIMIT 3`,
    term ? [studentId, term.start_date, term.end_date] : [studentId],
  );
  return {
    title: 'Report Card',
    subtitle: `${st.first_name} ${st.last_name} (${st.student_no})`,
    meta: [['School', await schoolName(schoolId)], ['Class', st.label || '-'], ['Term', term ? term.name : 'All terms'],
      ['Overall average', overall === null ? '-' : `${overall}% (${gradeFor(overall, scale)})`],
      ['Attendance', att.rate === null ? '-' : `${att.rate}% (${att.present + att.late + att.earlyDeparture} of ${att.total} days)`]],
    sections: [
      { heading: 'Results', header: ['Subject', 'Average %', 'Grade', 'Assessments'], rows: subjects, note: subjects.length ? undefined : 'No results have been released for this term yet.' },
      { heading: 'Teacher remarks', header: ['Remark'], rows: remarks.map((r) => [r.observation]), note: remarks.length ? undefined : 'No remarks.' },
    ],
  };
}

async function buildAttendance(schoolId: number, p: ReportParams): Promise<ReportDoc> {
  const params: unknown[] = [p.classSectionId];
  const dates = dateWhere('a.attendance_date', p, params);
  const rows = await query(
    `SELECT s.student_no, CONCAT(s.first_name, ' ', s.last_name) AS name,
            SUM(a.status = 'present') AS present, SUM(a.status = 'absent') AS absent, SUM(a.status = 'late') AS late,
            SUM(a.status IN ('excused','sick_leave')) AS excused, SUM(a.status = 'early_departure') AS early, COUNT(a.id) AS total
       FROM student_enrollments e JOIN students s ON s.id = e.student_id
       LEFT JOIN attendance_records a ON a.student_id = s.id AND a.session_key = 'DAY'${dates}
      WHERE e.class_section_id = ? AND e.status = 'active' GROUP BY s.id, s.student_no, s.first_name, s.last_name ORDER BY s.last_name`,
    [...params.slice(1), p.classSectionId],
  );
  const data = rows.map((r) => {
    const total = Number(r.total);
    const attended = Number(r.present) + Number(r.late) + Number(r.early);
    return [r.student_no, r.name, Number(r.present), Number(r.absent), Number(r.late), Number(r.excused), Number(r.early), total, total ? round((attended / total) * 100) : null] as Cell[];
  });
  return {
    title: 'Attendance Report', subtitle: await sectionLabel(p.classSectionId!),
    meta: [['School', await schoolName(schoolId)], ['Period', range(p)], ['Students', String(rows.length)]],
    sections: [{ heading: 'Attendance per student', header: ['Student No', 'Name', 'Present', 'Absent', 'Late', 'Excused', 'Early leave', 'Days', 'Rate %'], rows: data }],
  };
}

async function buildClassPerformance(schoolId: number, p: ReportParams): Promise<ReportDoc> {
  const params: unknown[] = [p.classSectionId];
  let examSql = '';
  if (p.examinationId) { examSql = ' AND x.id = ?'; params.push(p.examinationId); }
  const rows = await query(
    `SELECT s.id, CONCAT(s.first_name, ' ', s.last_name) AS name, sub.name AS subject, AVG(er.percentage) AS pct
       FROM examination_results er JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN examinations x ON x.id = es.examination_id JOIN subjects sub ON sub.id = es.subject_id JOIN students s ON s.id = er.student_id
      WHERE es.class_section_id = ? AND er.percentage IS NOT NULL${examSql}
      GROUP BY s.id, s.first_name, s.last_name, sub.name ORDER BY s.last_name, sub.name`, params,
  );
  const subjects = Array.from(new Set(rows.map((r) => r.subject as string))).sort();
  const students = new Map<number, { name: string; vals: Record<string, number> }>();
  for (const r of rows) {
    const e = students.get(r.id) || { name: r.name as string, vals: {} as Record<string, number> };
    e.vals[String(r.subject)] = Number(r.pct);
    students.set(r.id, e);
  }
  const data: Cell[][] = Array.from(students.values()).map((s) => {
    const vals = subjects.map((sub) => (s.vals[sub] === undefined ? null : round(s.vals[sub])));
    const present = vals.filter((v) => v !== null) as number[];
    return [s.name, ...vals, present.length ? round(present.reduce((a, b) => a + b, 0) / present.length) : null];
  }).sort((a, b) => Number(b[b.length - 1] || 0) - Number(a[a.length - 1] || 0));
  const exam = p.examinationId ? await queryOne(`SELECT name FROM examinations WHERE id = ?`, [p.examinationId]) : null;
  const classAvg = subjects.map((sub) => {
    const v = Array.from(students.values()).map((s) => s.vals[sub]).filter((x) => x !== undefined);
    return [sub, v.length ? round(v.reduce((a, b) => a + b, 0) / v.length) : null, v.length] as Cell[];
  });
  return {
    title: 'Class Performance Report', subtitle: await sectionLabel(p.classSectionId!),
    meta: [['School', await schoolName(schoolId)], ['Examination', exam ? exam.name : 'All examinations'], ['Students', String(students.size)]],
    sections: [
      { heading: 'Subject averages', header: ['Subject', 'Class average %', 'Students'], rows: classAvg },
      { heading: 'Students (ranked by average)', header: ['Student', ...subjects, 'Average %'], rows: data },
    ],
  };
}

async function buildSubjectPerformance(schoolId: number, p: ReportParams): Promise<ReportDoc> {
  const params: unknown[] = [p.subjectId];
  const dates = dateWhere('es.exam_date', p, params);
  const rows = await query(
    `SELECT CONCAT(c.name, ' - ', cs.name) AS label, COUNT(er.id) AS n, AVG(er.percentage) AS pct,
            SUM(es.pass_marks IS NOT NULL AND er.marks >= es.pass_marks) AS passed, SUM(es.pass_marks IS NOT NULL AND er.is_absent = 0) AS graded
       FROM examination_results er JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN class_sections cs ON cs.id = es.class_section_id JOIN classes c ON c.id = cs.class_id
      WHERE es.subject_id = ? AND er.percentage IS NOT NULL${dates}
      GROUP BY c.name, cs.name ORDER BY c.name, cs.name`, params,
  );
  const subject = await queryOne(`SELECT name FROM subjects WHERE id = ?`, [p.subjectId]);
  return {
    title: 'Subject Performance Report', subtitle: subject ? subject.name : '',
    meta: [['School', await schoolName(schoolId)], ['Period', range(p)]],
    sections: [{
      heading: 'Results per class', header: ['Class', 'Results', 'Average %', 'Pass rate %'],
      rows: rows.map((r) => [r.label, Number(r.n), round(r.pct), Number(r.graded) ? round((Number(r.passed) / Number(r.graded)) * 100) : null]),
    }],
  };
}

async function buildSchoolPerformance(schoolId: number, p: ReportParams): Promise<ReportDoc> {
  const yearId = await currentYearId(schoolId);
  const ep: unknown[] = [yearId];
  const examDates = dateWhere('es.exam_date', p, ep);
  const exams = await query(
    `SELECT cs.id, AVG(er.percentage) AS pct FROM examination_results er JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN class_sections cs ON cs.id = es.class_section_id JOIN classes c ON c.id = cs.class_id
      WHERE c.academic_year_id = ? AND er.percentage IS NOT NULL${examDates} GROUP BY cs.id`, ep,
  );
  const ap: unknown[] = [yearId];
  const attDates = dateWhere('a.attendance_date', p, ap);
  const att = await query(
    `SELECT cs.id, SUM(a.status IN ('present','late','early_departure')) AS attended, COUNT(a.id) AS total
       FROM attendance_records a JOIN class_sections cs ON cs.id = a.class_section_id JOIN classes c ON c.id = cs.class_id
      WHERE c.academic_year_id = ? AND a.session_key = 'DAY'${attDates} GROUP BY cs.id`, ap,
  );
  const sections = await query(
    `SELECT cs.id, CONCAT(c.name, ' - ', cs.name) AS label,
            (SELECT COUNT(*) FROM student_enrollments e WHERE e.class_section_id = cs.id AND e.status = 'active') AS students
       FROM class_sections cs JOIN classes c ON c.id = cs.class_id WHERE c.academic_year_id = ? ORDER BY c.name, cs.name`, [yearId],
  );
  const rows = sections.map((s) => {
    const e = exams.find((x) => x.id === s.id);
    const a = att.find((x) => x.id === s.id);
    return [s.label, Number(s.students), e ? round(e.pct) : null, a && Number(a.total) ? round((Number(a.attended) / Number(a.total)) * 100) : null] as Cell[];
  });
  const students = rows.reduce((sum, r) => sum + Number(r[1]), 0);
  return {
    title: 'School Performance Report', subtitle: await schoolName(schoolId),
    meta: [['Period', range(p)], ['Classes', String(rows.length)], ['Students', String(students)]],
    sections: [{ heading: 'Per class', header: ['Class', 'Students', 'Average %', 'Attendance %'], rows }],
  };
}

async function buildHomework(schoolId: number, p: ReportParams): Promise<ReportDoc> {
  const params: unknown[] = [p.classSectionId];
  const dates = dateWhere('DATE(h.due_at)', p, params);
  const rows = await query(
    `SELECT h.title, sub.name AS subject, h.due_at, COUNT(ha.id) AS assigned,
            SUM(ha.status IN ('submitted','late','graded')) AS submitted, SUM(ha.status = 'late') AS late, SUM(ha.status = 'graded') AS graded
       FROM homework h JOIN subjects sub ON sub.id = h.subject_id LEFT JOIN homework_assignments ha ON ha.homework_id = h.id
      WHERE h.class_section_id = ?${dates} GROUP BY h.id, h.title, sub.name, h.due_at ORDER BY h.due_at DESC`, params,
  );
  return {
    title: 'Homework Completion Report', subtitle: await sectionLabel(p.classSectionId!),
    meta: [['School', await schoolName(schoolId)], ['Period', range(p)], ['Homework', String(rows.length)]],
    sections: [{
      heading: 'Homework', header: ['Title', 'Subject', 'Due', 'Assigned', 'Submitted', 'Late', 'Graded', 'Completion %'],
      rows: rows.map((r) => [r.title, r.subject, String(r.due_at).slice(0, 10), Number(r.assigned), Number(r.submitted || 0), Number(r.late || 0), Number(r.graded || 0),
        Number(r.assigned) ? round((Number(r.submitted || 0) / Number(r.assigned)) * 100) : null]),
    }],
  };
}

async function buildExamination(schoolId: number, p: ReportParams): Promise<ReportDoc> {
  const exam = await queryOne(`SELECT name, exam_type, status FROM examinations WHERE id = ?`, [p.examinationId]);
  const rows = await query(
    `SELECT CONCAT(c.name, ' - ', cs.name) AS label, sub.name AS subject, es.exam_date, es.max_marks, es.pass_marks,
            COUNT(er.id) AS entered, SUM(er.is_absent) AS absent, AVG(er.percentage) AS pct, MAX(er.percentage) AS best, MIN(er.percentage) AS worst,
            SUM(es.pass_marks IS NOT NULL AND er.marks >= es.pass_marks) AS passed
       FROM examination_schedules es JOIN class_sections cs ON cs.id = es.class_section_id JOIN classes c ON c.id = cs.class_id
       JOIN subjects sub ON sub.id = es.subject_id LEFT JOIN examination_results er ON er.examination_schedule_id = es.id
      WHERE es.examination_id = ? GROUP BY es.id, c.name, cs.name, sub.name, es.exam_date, es.max_marks, es.pass_marks ORDER BY c.name, cs.name, sub.name`,
    [p.examinationId],
  );
  return {
    title: 'Examination Report', subtitle: exam ? `${exam.name} (${exam.exam_type})` : '',
    meta: [['School', await schoolName(schoolId)], ['Status', exam ? exam.status : '-']],
    sections: [{
      heading: 'Results per paper', header: ['Class', 'Subject', 'Date', 'Max', 'Entered', 'Absent', 'Average %', 'Highest %', 'Lowest %', 'Pass rate %'],
      rows: rows.map((r) => {
        const sat = Number(r.entered) - Number(r.absent || 0);
        return [r.label, r.subject, r.exam_date, r.max_marks, Number(r.entered), Number(r.absent || 0), round(r.pct), round(r.best), round(r.worst),
          r.pass_marks !== null && sat ? round((Number(r.passed) / sat) * 100) : null];
      }),
    }],
  };
}

async function buildDevelopment(schoolId: number, p: ReportParams, restricted: boolean): Promise<ReportDoc> {
  const params: unknown[] = [];
  const dates = dateWhere('b.record_date', p, params);
  const visibility = restricted ? '' : " AND b.category <> 'discipline' AND b.visibility <> 'counselor_only'";
  const rows = await query(
    `SELECT s.student_no, CONCAT(s.first_name, ' ', s.last_name) AS name,
            (SELECT COUNT(*) FROM behavior_records b WHERE b.student_id = s.id AND b.category <> 'discipline'${visibility}${dates}) AS positive,
            (SELECT COUNT(*) FROM behavior_records b WHERE b.student_id = s.id AND b.category = 'discipline'${restricted ? '' : ' AND 1 = 0'}${dates}) AS discipline,
            (SELECT COALESCE(SUM(b.points), 0) FROM behavior_records b WHERE b.student_id = s.id${visibility}${dates}) AS points,
            (SELECT COUNT(*) FROM student_achievements a WHERE a.student_id = s.id) AS achievements,
            (SELECT COUNT(*) FROM teacher_observations o WHERE o.student_id = s.id AND o.is_confidential = 0) AS observations
       FROM student_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_section_id = ? AND e.status = 'active' ORDER BY s.last_name`,
    [...params, ...params, ...params, p.classSectionId],
  );
  return {
    title: 'Student Development Report', subtitle: await sectionLabel(p.classSectionId!),
    meta: [['School', await schoolName(schoolId)], ['Period', range(p)], ['Discipline records', restricted ? 'Included' : 'Not included (restricted)']],
    sections: [{
      heading: 'Per student', header: ['Student No', 'Name', 'Positive records', 'Discipline', 'Points', 'Achievements', 'Observations'],
      rows: rows.map((r) => [r.student_no, r.name, Number(r.positive), restricted ? Number(r.discipline) : null, Number(r.points), Number(r.achievements), Number(r.observations)]),
    }],
  };
}

async function buildParentEngagement(schoolId: number, p: ReportParams): Promise<ReportDoc> {
  const mp: unknown[] = [];
  const msgDates = dateWhere('DATE(m.created_at)', p, mp);
  const meetDates = dateWhere('DATE(pm.created_at)', p, []);
  const exDates = dateWhere('DATE(x.created_at)', p, []);
  const rows = await query(
    `SELECT CONCAT(u.first_name, ' ', u.last_name) AS name, u.email, u.last_login_at,
            (SELECT COUNT(*) FROM student_guardians g WHERE g.parent_id = p.id) AS children,
            (SELECT COUNT(*) FROM messages m WHERE m.sender_id = u.id${msgDates}) AS messages,
            (SELECT COUNT(*) FROM parent_meetings pm WHERE pm.parent_id = p.id${meetDates}) AS meetings,
            (SELECT COUNT(*) FROM attendance_explanations x WHERE x.submitted_by = u.id${exDates}) AS explanations,
            (SELECT COUNT(*) FROM notifications n WHERE n.user_id = u.id AND n.read_at IS NOT NULL) AS read_notifications
       FROM parents p JOIN users u ON u.id = p.user_id WHERE p.school_id = ? ORDER BY u.last_name`,
    [...mp, ...mp, ...mp, schoolId],
  );
  return {
    title: 'Parent Engagement Report', subtitle: await schoolName(schoolId),
    meta: [['Period', range(p)], ['Parents', String(rows.length)], ['Logged in at least once', String(rows.filter((r) => r.last_login_at).length)]],
    sections: [{
      heading: 'Per parent', header: ['Parent', 'E-mail', 'Children', 'Last login', 'Messages sent', 'Meetings', 'Explanations', 'Notifications read'],
      rows: rows.map((r) => [r.name, r.email, Number(r.children), r.last_login_at ? String(r.last_login_at).slice(0, 10) : 'Never', Number(r.messages), Number(r.meetings), Number(r.explanations), Number(r.read_notifications)]),
    }],
  };
}

export async function buildReport(type: string, schoolId: number, params: ReportParams, opts: { familyOnly: boolean; restricted: boolean }): Promise<ReportDoc> {
  switch (type) {
    case 'student_progress': return buildStudentProgress(schoolId, params, opts.familyOnly);
    case 'report_card': return buildReportCard(schoolId, params.studentId!, params.termId, opts.familyOnly);
    case 'attendance': return buildAttendance(schoolId, params);
    case 'class_performance': return buildClassPerformance(schoolId, params);
    case 'subject_performance': return buildSubjectPerformance(schoolId, params);
    case 'school_performance': return buildSchoolPerformance(schoolId, params);
    case 'homework': return buildHomework(schoolId, params);
    case 'examination': return buildExamination(schoolId, params);
    case 'development': return buildDevelopment(schoolId, params, opts.restricted);
    case 'parent_engagement': return buildParentEngagement(schoolId, params);
    default: throw badRequest(`Unknown report type ${type}`);
  }
}

// ------------------------------------------------------------------------------------ renderers

const fmt = (v: Cell) => (v === null || v === undefined || v === '' ? '-' : String(v));

export function renderPdf(doc: ReportDoc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 48, info: { Title: doc.title, Creator: 'SLPPCS' } });
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    const left = pdf.page.margins.left;
    const width = pdf.page.width - left - pdf.page.margins.right;
    const bottom = () => pdf.page.height - pdf.page.margins.bottom;

    pdf.fillColor('#1a3d7c').font('Helvetica-Bold').fontSize(18).text(doc.title, left, pdf.y);
    if (doc.subtitle) pdf.fillColor('#333').font('Helvetica').fontSize(12).text(doc.subtitle);
    pdf.moveDown(0.5);
    pdf.fontSize(9).fillColor('#333');
    for (const [k, v] of doc.meta) {
      pdf.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(v);
    }
    pdf.moveDown(0.8);

    for (const section of doc.sections) {
      if (pdf.y > bottom() - 60) pdf.addPage();
      pdf.fillColor('#1a3d7c').font('Helvetica-Bold').fontSize(12).text(section.heading, left, pdf.y);
      pdf.moveDown(0.3);
      const cols = section.header.length;
      // First column gets more room when it is a name/title.
      const firstW = cols > 2 ? Math.min(width * 0.32, Math.max(width / cols, 110)) : width / cols;
      const restW = cols > 1 ? (width - firstW) / (cols - 1) : width;
      const colX = (i: number) => left + (i === 0 ? 0 : firstW + (i - 1) * restW);
      const colW = (i: number) => (i === 0 ? firstW : restW);
      const fontSize = cols > 8 ? 7 : 8;
      const drawRow = (cells: string[], header: boolean, shade: boolean) => {
        pdf.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
        const h = Math.max(...cells.map((c, i) => pdf.heightOfString(c, { width: colW(i) - 6 }))) + 6;
        if (pdf.y + h > bottom()) {
          pdf.addPage();
          if (!header) drawRow(section.header, true, false);
        }
        const y = pdf.y;
        if (header) pdf.rect(left, y, width, h).fill('#e8eef8');
        else if (shade) pdf.rect(left, y, width, h).fill('#f7f7f7');
        pdf.fillColor('#222');
        cells.forEach((c, i) => pdf.text(c, colX(i) + 3, y + 3, { width: colW(i) - 6 }));
        pdf.x = left;
        pdf.y = y + h;
      };
      drawRow(section.header, true, false);
      section.rows.forEach((r, idx) => drawRow(r.map(fmt), false, idx % 2 === 1));
      if (section.note || !section.rows.length) {
        pdf.moveDown(0.3).font('Helvetica-Oblique').fontSize(8).fillColor('#666').text(section.note || 'No data for the selected filters.', left, pdf.y);
      }
      pdf.moveDown(1);
    }
    pdf.font('Helvetica').fontSize(7).fillColor('#888').text(`Generated by SLPPCS on ${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`, left, pdf.y);
    pdf.end();
  });
}

export async function renderReport(doc: ReportDoc, format: ReportFormat): Promise<{ buffer: Buffer; ext: string }> {
  if (format === 'pdf') return { buffer: await renderPdf(doc), ext: 'pdf' };
  if (format === 'xlsx') {
    const summary = { name: 'Summary', header: ['Field', 'Value'], rows: [['Report', doc.title], ['Subject', doc.subtitle || ''], ...doc.meta] as unknown[][] };
    const sheets = doc.sections.map((s, i) => ({ name: `${i + 1} ${s.heading}`.replace(/[\\/?*[\]:]/g, ' '), header: s.header, rows: s.rows }));
    return { buffer: await toXlsx([summary, ...sheets]), ext: 'xlsx' };
  }
  const parts = doc.sections.map((s) => (doc.sections.length > 1 ? `${s.heading}\r\n` : '') + toCsv(s.header, s.rows).replace(/^﻿/, ''));
  return { buffer: Buffer.from('﻿' + parts.join('\r\n\r\n'), 'utf8'), ext: 'csv' };
}

// ---------------------------------------------------------------------------------------- queue

const pending: number[] = [];
let running = 0;

export function enqueueReport(id: number): void {
  pending.push(id);
  setImmediate(drain);
}

function drain(): void {
  while (running < Math.max(1, env.reportWorkerConcurrency) && pending.length) {
    const id = pending.shift()!;
    running += 1;
    processReport(id)
      .catch((err) => logger.error('Report job crashed', { id, error: (err as Error).message }))
      .finally(() => { running -= 1; setImmediate(drain); });
  }
}

async function processReport(id: number): Promise<void> {
  const job = await queryOne(`SELECT * FROM generated_reports WHERE id = ? AND status = 'queued'`, [id]);
  if (!job) return;
  await execute(`UPDATE generated_reports SET status = 'running' WHERE id = ?`, [id]);
  try {
    const stored = JSON.parse(job.parameters || '{}');
    const doc = await buildReport(job.report_type, job.school_id, stored.params || {}, { familyOnly: !!stored.familyOnly, restricted: !!stored.restricted });
    const { buffer, ext } = await renderReport(doc, job.format);
    const name = `${job.report_type}-${new Date().toISOString().slice(0, 10)}.${ext}`;
    const file = await storeFile({ buffer, originalName: name, category: 'report', schoolId: job.school_id, uploadedBy: job.requested_by, ownerType: 'report', ownerId: id, allowedExts: ['pdf', 'xlsx', 'csv'] });
    await execute(`UPDATE generated_reports SET status = 'completed', file_id = ?, completed_at = UTC_TIMESTAMP(), title = COALESCE(title, ?) WHERE id = ?`, [file.id, doc.title, id]);
    await notify([{ userId: job.requested_by, schoolId: job.school_id, category: 'system', title: `Your report is ready: ${job.title || doc.title}`, link: '/reports', dedupeKey: `report:${id}` }]);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Report generation failed';
    logger.error('Report generation failed', { id, error: message });
    await execute(`UPDATE generated_reports SET status = 'failed', error_message = ?, completed_at = UTC_TIMESTAMP() WHERE id = ?`, [message.slice(0, 500), id]);
  }
}

/** Picks up jobs that were queued or running when the server last stopped. */
export async function resumePendingReports(): Promise<void> {
  try {
    await execute(`UPDATE generated_reports SET status = 'queued' WHERE status = 'running'`);
    const rows = await query<{ id: number }>(`SELECT id FROM generated_reports WHERE status = 'queued' ORDER BY id`);
    rows.forEach((r) => enqueueReport(r.id));
  } catch (err) {
    logger.warn('Could not resume report jobs', { error: (err as Error).message });
  }
}
