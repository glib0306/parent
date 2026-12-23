import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { auth, schoolScope } from '../middleware/auth';
import { assertSectionAccess, currentYearId } from '../services/access.service';
import { audit } from '../services/audit.service';
import { STUDENT_SELECT, mapStudent } from '../repositories/student.repository';
import { badRequest } from '../utils/errors';
import { created, idParam, ok } from '../utils/http';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export async function listYears(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const years = await query(`SELECT id, name, start_date, end_date, is_current FROM academic_years WHERE school_id = ? ORDER BY start_date DESC`, [schoolId]);
  const terms = years.length
    ? await query(`SELECT id, academic_year_id, name, start_date, end_date FROM academic_terms WHERE academic_year_id IN (?) ORDER BY sequence_no`, [years.map((y) => y.id)])
    : [];
  ok(res, years.map((y) => ({
    id: y.id, name: y.name, startDate: y.start_date, endDate: y.end_date, isCurrent: !!y.is_current,
    terms: terms.filter((t) => t.academic_year_id === y.id).map((t) => ({ id: t.id, name: t.name, startDate: t.start_date, endDate: t.end_date })),
  })));
}

export const createYearSchema = z.object({
  name: z.string().trim().min(1).max(40),
  startDate: dateStr,
  endDate: dateStr,
  isCurrent: z.boolean().optional(),
  terms: z.array(z.object({ name: z.string().trim().min(1).max(60), startDate: dateStr, endDate: dateStr })).max(6).optional(),
}).refine((v) => v.startDate < v.endDate, { message: 'endDate must be after startDate', path: ['endDate'] });

/** FR-021/FR-022/FR-074. Marking a year current un-marks the previous one. */
export async function createYear(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const body = req.body as z.infer<typeof createYearSchema>;
  const id = await transaction(async (conn) => {
    if (body.isCurrent) await execute(`UPDATE academic_years SET is_current = 0 WHERE school_id = ?`, [schoolId], conn);
    const r = await execute(
      `INSERT INTO academic_years (school_id, name, start_date, end_date, is_current) VALUES (?,?,?,?,?)`,
      [schoolId, body.name, body.startDate, body.endDate, body.isCurrent ? 1 : 0], conn,
    );
    let seq = 1;
    for (const t of body.terms || []) {
      await execute(`INSERT INTO academic_terms (academic_year_id, name, start_date, end_date, sequence_no) VALUES (?,?,?,?,?)`,
        [r.insertId, t.name, t.startDate, t.endDate, seq++], conn);
    }
    return r.insertId;
  });
  await audit(req, 'academic_year.created', 'academic_year', id);
  created(res, { id });
}

export async function listClasses(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const yearId = req.query.academicYearId ? Number(req.query.academicYearId) : await currentYearId(schoolId);
  if (!yearId) return ok(res, []);
  const classes = await query(
    `SELECT c.id, c.name, c.academic_year_id, g.name AS grade_level FROM classes c LEFT JOIN grade_levels g ON g.id = c.grade_level_id
      WHERE c.school_id = ? AND c.academic_year_id = ? ORDER BY g.level_order, c.name`,
    [schoolId, yearId],
  );
  const sections = classes.length ? await query(
    `SELECT cs.id, cs.class_id, cs.name, CONCAT(u.first_name, ' ', u.last_name) AS class_teacher_name,
            (SELECT COUNT(*) FROM student_enrollments e WHERE e.class_section_id = cs.id AND e.status = 'active') AS student_count
       FROM class_sections cs LEFT JOIN teachers t ON t.id = cs.class_teacher_id LEFT JOIN users u ON u.id = t.user_id
      WHERE cs.class_id IN (?) ORDER BY cs.name`,
    [classes.map((c) => c.id)],
  ) : [];
  ok(res, classes.map((c) => ({
    id: c.id, name: c.name, academicYearId: c.academic_year_id, gradeLevel: c.grade_level,
    sections: sections.filter((s) => s.class_id === c.id).map((s) => ({
      id: s.id, name: s.name, label: `${c.name} - ${s.name}`, studentCount: Number(s.student_count), classTeacherName: s.class_teacher_name,
    })),
  })));
}

export const createClassSchema = z.object({
  name: z.string().trim().min(1).max(60),
  academicYearId: z.number().int().positive().optional(),
  gradeLevelId: z.number().int().positive().optional(),
  branchId: z.number().int().positive().optional(),
  sections: z.array(z.string().trim().min(1).max(40)).max(26).optional(),
});

export async function createClass(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const body = req.body as z.infer<typeof createClassSchema>;
  const yearId = body.academicYearId || (await currentYearId(schoolId));
  if (!yearId) throw badRequest('Create an academic year first');
  const year = await queryOne(`SELECT id FROM academic_years WHERE id = ? AND school_id = ?`, [yearId, schoolId]);
  if (!year) throw badRequest('Academic year not found');
  const id = await transaction(async (conn) => {
    const r = await execute(`INSERT INTO classes (school_id, branch_id, academic_year_id, grade_level_id, name) VALUES (?,?,?,?,?)`,
      [schoolId, body.branchId || null, yearId, body.gradeLevelId || null, body.name], conn);
    for (const s of body.sections && body.sections.length ? body.sections : ['A']) {
      await execute(`INSERT INTO class_sections (class_id, name) VALUES (?,?)`, [r.insertId, s], conn);
    }
    return r.insertId;
  });
  await audit(req, 'class.created', 'class', id);
  created(res, { id });
}

export async function sectionStudents(req: Request, res: Response) {
  const sectionId = idParam(req);
  await assertSectionAccess(auth(req), sectionId);
  const rows = await query(`${STUDENT_SELECT} WHERE e.class_section_id = ? ORDER BY s.last_name, s.first_name`, [sectionId]);
  ok(res, rows.map(mapStudent));
}

export async function listSubjects(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const rows = await query(`SELECT id, code, name, description FROM subjects WHERE school_id = ? ORDER BY name`, [schoolId]);
  ok(res, rows.map((r) => ({ id: r.id, code: r.code, name: r.name, description: r.description })));
}

export const createSubjectSchema = z.object({
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  departmentId: z.number().int().positive().optional(),
});

export async function createSubject(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const body = req.body as z.infer<typeof createSubjectSchema>;
  const r = await execute(`INSERT INTO subjects (school_id, department_id, code, name, description) VALUES (?,?,?,?,?)`,
    [schoolId, body.departmentId || null, body.code.toUpperCase(), body.name, body.description || null]);
  await audit(req, 'subject.created', 'subject', r.insertId);
  created(res, { id: r.insertId });
}

export async function listGradingScales(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const scales = await query(`SELECT id, name, is_default FROM grading_scales WHERE school_id = ?`, [schoolId]);
  const details = scales.length
    ? await query(`SELECT grading_scale_id, grade, min_percent, max_percent, grade_point FROM grading_scale_details WHERE grading_scale_id IN (?) ORDER BY min_percent DESC`, [scales.map((s) => s.id)])
    : [];
  ok(res, scales.map((s) => ({
    id: s.id, name: s.name, isDefault: !!s.is_default,
    details: details.filter((d) => d.grading_scale_id === s.id).map((d) => ({ grade: d.grade, minPercent: d.min_percent, maxPercent: d.max_percent, gradePoint: d.grade_point })),
  })));
}
