import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { auth, hasPermission, schoolScope } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess, currentYearId } from '../services/access.service';
import { audit } from '../services/audit.service';
import { createUser } from '../services/user.service';
import { AppError, badRequest, conflict, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok, optionalInt } from '../utils/http';
import { toSqlDate } from '../utils/dates';

/** School administration (FR-016..FR-025, FR-059..FR-074). */

// ------------------------------------------------------------------------------------- school

const mapSchool = (s: Record<string, unknown>) => ({
  id: s.id, code: s.code, name: s.name, schoolType: s.school_type, address: s.address, phone: s.phone, email: s.email, website: s.website, isActive: !!s.is_active,
});

export async function getSchool(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const s = await queryOne(`SELECT * FROM schools WHERE id = ?`, [schoolId]);
  if (!s) throw notFound('School');
  ok(res, mapSchool(s));
}

const optText = (max: number) => z.string().trim().max(max).nullable().optional();
export const schoolSchema = z.object({
  name: z.string().trim().min(1).max(191).optional(),
  schoolType: z.string().trim().min(1).max(40).optional(),
  address: optText(255),
  phone: optText(40),
  email: z.string().trim().email().max(191).nullable().optional().or(z.literal('')),
  website: optText(191),
});

export async function updateSchool(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const b = req.body as z.infer<typeof schoolSchema>;
  const fields: Record<string, unknown> = { name: b.name, school_type: b.schoolType, address: b.address, phone: b.phone, email: b.email === '' ? null : b.email, website: b.website };
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
  if (keys.length) {
    await execute(`UPDATE schools SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [...keys.map((k) => fields[k]), schoolId]);
  }
  await audit(req, 'school.updated', 'school', schoolId, { fields: keys });
  ok(res, mapSchool((await queryOne(`SELECT * FROM schools WHERE id = ?`, [schoolId]))!));
}

// ------------------------------------------------------------------------------------ branches

const mapBranch = (b: Record<string, unknown>) => ({ id: b.id, name: b.name, address: b.address, phone: b.phone, isMain: !!b.is_main, isActive: !!b.is_active });

export async function listBranches(req: Request, res: Response) {
  const rows = await query(`SELECT * FROM school_branches WHERE school_id = ? ORDER BY is_main DESC, name`, [schoolScope(req)]);
  ok(res, rows.map(mapBranch));
}

export const branchSchema = z.object({
  name: z.string().trim().min(1).max(191),
  address: optText(255),
  phone: optText(40),
  isMain: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export async function createBranch(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const b = req.body as z.infer<typeof branchSchema>;
  const id = await transaction(async (conn) => {
    if (b.isMain) await execute(`UPDATE school_branches SET is_main = 0 WHERE school_id = ?`, [schoolId], conn);
    const r = await execute(`INSERT INTO school_branches (school_id, name, address, phone, is_main, is_active) VALUES (?,?,?,?,?,?)`,
      [schoolId, b.name, b.address || null, b.phone || null, b.isMain ? 1 : 0, b.isActive === false ? 0 : 1], conn);
    return r.insertId;
  });
  await audit(req, 'branch.created', 'branch', id);
  created(res, mapBranch((await queryOne(`SELECT * FROM school_branches WHERE id = ?`, [id]))!));
}

export async function updateBranch(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const id = idParam(req);
  const existing = await queryOne(`SELECT id FROM school_branches WHERE id = ? AND school_id = ?`, [id, schoolId]);
  if (!existing) throw notFound('Branch');
  const b = req.body as Partial<z.infer<typeof branchSchema>>;
  await transaction(async (conn) => {
    if (b.isMain) await execute(`UPDATE school_branches SET is_main = 0 WHERE school_id = ?`, [schoolId], conn);
    const fields: Record<string, unknown> = {
      name: b.name, address: b.address, phone: b.phone, is_main: b.isMain === undefined ? undefined : b.isMain ? 1 : 0,
      is_active: b.isActive === undefined ? undefined : b.isActive ? 1 : 0,
    };
    const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
    if (keys.length) await execute(`UPDATE school_branches SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [...keys.map((k) => fields[k]), id], conn);
  });
  await audit(req, 'branch.updated', 'branch', id);
  ok(res, mapBranch((await queryOne(`SELECT * FROM school_branches WHERE id = ?`, [id]))!));
}

// ---------------------------------------------------------------------------------- departments

export async function listDepartments(req: Request, res: Response) {
  const rows = await query(
    `SELECT d.id, d.name, d.head_teacher_id, CONCAT(u.first_name, ' ', u.last_name) AS head_name,
            (SELECT COUNT(*) FROM teachers t WHERE t.department_id = d.id) AS teachers
       FROM departments d LEFT JOIN teachers t ON t.id = d.head_teacher_id LEFT JOIN users u ON u.id = t.user_id
      WHERE d.school_id = ? ORDER BY d.name`, [schoolScope(req)],
  );
  ok(res, rows.map((r) => ({ id: r.id, name: r.name, headTeacherId: r.head_teacher_id, headTeacherName: r.head_name, teacherCount: Number(r.teachers) })));
}

export const departmentSchema = z.object({ name: z.string().trim().min(1).max(191), headTeacherId: z.number().int().positive().nullable().optional() });

export async function createDepartment(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const b = req.body as z.infer<typeof departmentSchema>;
  if (b.headTeacherId) {
    const t = await queryOne(`SELECT id FROM teachers WHERE id = ? AND school_id = ?`, [b.headTeacherId, schoolId]);
    if (!t) throw badRequest('Teacher not found');
  }
  const r = await execute(`INSERT INTO departments (school_id, name, head_teacher_id) VALUES (?,?,?)`, [schoolId, b.name, b.headTeacherId || null]);
  await audit(req, 'department.created', 'department', r.insertId);
  created(res, { id: r.insertId });
}

// ------------------------------------------------------------------------------------- settings

/** Known settings with their validators (FR-020). */
const SETTINGS: Record<string, { default: string; validate: (v: string) => string | null }> = {
  attendance_late_cutoff: { default: '08:15', validate: (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : 'Use HH:MM') },
  timezone: { default: 'UTC', validate: (v) => (/^[A-Za-z_]+(\/[A-Za-z_+-]+)*$|^UTC$/.test(v) && v.length <= 60 ? null : 'Use an IANA time zone such as Africa/Nairobi') },
  data_retention_days_logs: { default: '365', validate: (v) => (/^\d+$/.test(v) && Number(v) >= 30 && Number(v) <= 3650 ? null : 'Between 30 and 3650 days') },
  low_attendance_threshold: { default: '85', validate: (v) => (/^\d+(\.\d+)?$/.test(v) && Number(v) <= 100 ? null : 'A percentage between 0 and 100') },
};

export async function schoolSetting(schoolId: number, key: string): Promise<string> {
  const row = await queryOne(`SELECT setting_value FROM school_settings WHERE school_id = ? AND setting_key = ?`, [schoolId, key]);
  return row && row.setting_value !== null ? row.setting_value : (SETTINGS[key] ? SETTINGS[key].default : '');
}

export async function getSettings(req: Request, res: Response) {
  const rows = await query(`SELECT setting_key, setting_value FROM school_settings WHERE school_id = ?`, [schoolScope(req)]);
  const map = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
  ok(res, Object.keys(SETTINGS).map((key) => ({ key, value: map.has(key) ? map.get(key) : SETTINGS[key].default })));
}

export const settingsSchema = z.array(z.object({ key: z.string().min(1).max(100), value: z.string().trim().max(500) })).min(1).max(20);

export async function updateSettings(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const items = req.body as z.infer<typeof settingsSchema>;
  const details = [];
  for (const [i, it] of items.entries()) {
    const def = SETTINGS[it.key];
    if (!def) details.push({ path: `${i}.key`, message: `Unknown setting ${it.key}` });
    else {
      const err = def.validate(it.value);
      if (err) details.push({ path: `${i}.value`, message: `${it.key}: ${err}` });
    }
  }
  if (details.length) throw badRequest('Invalid settings', details);
  for (const it of items) {
    await execute(
      `INSERT INTO school_settings (school_id, setting_key, setting_value) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = UTC_TIMESTAMP()`, [schoolId, it.key, it.value],
    );
  }
  await audit(req, 'settings.updated', 'school', schoolId, { keys: items.map((i) => i.key) });
  return getSettings(req, res);
}

// ----------------------------------------------------------------------- sections, grading scales

export const sectionSchema = z.object({ name: z.string().trim().min(1).max(40), capacity: z.number().int().positive().max(500).optional(), classTeacherId: z.number().int().positive().optional() });

export async function createSection(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const classId = idParam(req);
  const cls = await queryOne(`SELECT id FROM classes WHERE id = ? AND school_id = ?`, [classId, schoolId]);
  if (!cls) throw notFound('Class');
  const b = req.body as z.infer<typeof sectionSchema>;
  const dup = await queryOne(`SELECT id FROM class_sections WHERE class_id = ? AND name = ?`, [classId, b.name]);
  if (dup) throw conflict('A section with this name already exists in the class');
  const r = await execute(`INSERT INTO class_sections (class_id, name, capacity, class_teacher_id) VALUES (?,?,?,?)`, [classId, b.name, b.capacity || null, b.classTeacherId || null]);
  await audit(req, 'section.created', 'class_section', r.insertId);
  created(res, { id: r.insertId });
}

export const gradingScaleSchema = z.object({
  name: z.string().trim().min(1).max(100),
  isDefault: z.boolean().optional(),
  details: z.array(z.object({
    grade: z.string().trim().min(1).max(10),
    minPercent: z.number().min(0).max(100),
    maxPercent: z.number().min(0).max(100),
    gradePoint: z.number().min(0).max(10).nullable().optional(),
  })).min(2).max(20),
});

/** FR-065/FR-116: bands must not overlap and must cover 0..100. */
export function validateBands(details: { grade: string; minPercent: number; maxPercent: number }[]): string | null {
  const sorted = [...details].sort((a, b) => a.minPercent - b.minPercent);
  if (sorted.some((d) => d.minPercent > d.maxPercent)) return 'Each band must have minPercent ≤ maxPercent';
  if (sorted[0].minPercent !== 0) return 'The lowest band must start at 0';
  if (sorted[sorted.length - 1].maxPercent < 100) return 'The highest band must reach 100';
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].minPercent <= sorted[i - 1].maxPercent) return `Bands ${sorted[i - 1].grade} and ${sorted[i].grade} overlap`;
    if (sorted[i].minPercent - sorted[i - 1].maxPercent > 0.011) return `There is a gap between ${sorted[i - 1].grade} and ${sorted[i].grade}`;
  }
  if (new Set(details.map((d) => d.grade.toUpperCase())).size !== details.length) return 'Grades must be unique';
  return null;
}

export async function createGradingScale(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const b = req.body as z.infer<typeof gradingScaleSchema>;
  const err = validateBands(b.details);
  if (err) throw badRequest(err, [{ path: 'details', message: err }]);
  const id = await transaction(async (conn) => {
    if (b.isDefault) await execute(`UPDATE grading_scales SET is_default = 0 WHERE school_id = ?`, [schoolId], conn);
    const r = await execute(`INSERT INTO grading_scales (school_id, name, is_default) VALUES (?,?,?)`, [schoolId, b.name, b.isDefault ? 1 : 0], conn);
    await execute(`INSERT INTO grading_scale_details (grading_scale_id, grade, min_percent, max_percent, grade_point) VALUES ?`,
      [b.details.map((d) => [r.insertId, d.grade, d.minPercent, d.maxPercent, d.gradePoint === undefined ? null : d.gradePoint])], conn);
    return r.insertId;
  });
  await audit(req, 'grading_scale.created', 'grading_scale', id);
  created(res, { id });
}

// ------------------------------------------------------------------------------ platform admin

export async function listSchools(_req: Request, res: Response) {
  const rows = await query(
    `SELECT s.*, (SELECT COUNT(*) FROM students st WHERE st.school_id = s.id AND st.status = 'active') AS students,
            (SELECT COUNT(*) FROM teachers t WHERE t.school_id = s.id AND t.employment_status = 'active') AS teachers
       FROM schools s ORDER BY s.name`,
  );
  ok(res, rows.map((r) => ({ ...mapSchool(r), students: Number(r.students), teachers: Number(r.teachers) })));
}

export const createSchoolSchema = z.object({
  code: z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_-]+$/, 'Letters, digits, - and _ only'),
  name: z.string().trim().min(1).max(191),
  schoolType: z.string().trim().min(1).max(40).default('primary'),
  address: optText(255),
  phone: optText(40),
  email: z.string().trim().email().max(191).optional(),
  admin: z.object({ email: z.string().trim().toLowerCase().email().max(191), firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100) }),
});

/** FR-016: platform administrators onboard a school with its first administrator. */
export async function createSchool(req: Request, res: Response) {
  const b = req.body as z.infer<typeof createSchoolSchema>;
  const dup = await queryOne(`SELECT id FROM schools WHERE code = ?`, [b.code.toUpperCase()]);
  if (dup) throw conflict('A school with this code already exists');
  const result = await transaction(async (conn) => {
    const s = await execute(`INSERT INTO schools (code, name, school_type, address, phone, email) VALUES (?,?,?,?,?,?)`,
      [b.code.toUpperCase(), b.name, b.schoolType, b.address || null, b.phone || null, b.email || null], conn);
    await execute(`INSERT INTO school_branches (school_id, name, address, is_main) VALUES (?,?,?,1)`, [s.insertId, 'Main campus', b.address || null], conn);
    const g = await execute(`INSERT INTO grading_scales (school_id, name, is_default) VALUES (?, 'Standard', 1)`, [s.insertId], conn);
    await execute(`INSERT INTO grading_scale_details (grading_scale_id, grade, min_percent, max_percent, grade_point) VALUES ?`, [[
      [g.insertId, 'A+', 90, 100, 4.0], [g.insertId, 'A', 80, 89.99, 3.7], [g.insertId, 'B', 70, 79.99, 3.0],
      [g.insertId, 'C', 60, 69.99, 2.0], [g.insertId, 'D', 50, 59.99, 1.0], [g.insertId, 'F', 0, 49.99, 0],
    ]], conn);
    const admin = await createUser(conn, { schoolId: s.insertId, email: b.admin.email, firstName: b.admin.firstName, lastName: b.admin.lastName, role: 'school_admin' });
    return { id: s.insertId, adminUserId: admin.id, temporaryPassword: admin.temporaryPassword };
  });
  await audit(req, 'school.created', 'school', result.id, { code: b.code });
  created(res, result);
}

export const updateSchoolStatusSchema = z.object({ name: z.string().trim().min(1).max(191).optional(), isActive: z.boolean().optional() });

export async function updateSchoolById(req: Request, res: Response) {
  const id = idParam(req);
  const b = req.body as z.infer<typeof updateSchoolStatusSchema>;
  const s = await queryOne(`SELECT id FROM schools WHERE id = ?`, [id]);
  if (!s) throw notFound('School');
  if (b.name !== undefined) await execute(`UPDATE schools SET name = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [b.name, id]);
  if (b.isActive !== undefined) {
    await execute(`UPDATE schools SET is_active = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [b.isActive ? 1 : 0, id]);
    if (!b.isActive) {
      // Deactivating a school ends every session of its users.
      await execute(`UPDATE user_sessions s JOIN users u ON u.id = s.user_id SET s.revoked_at = UTC_TIMESTAMP() WHERE u.school_id = ? AND s.revoked_at IS NULL`, [id]);
    }
  }
  await audit(req, 'school.updated', 'school', id, b);
  ok(res, mapSchool((await queryOne(`SELECT * FROM schools WHERE id = ?`, [id]))!));
}

// ------------------------------------------------------------------------------ curriculum (FR-068)

export async function listGradeLevels(req: Request, res: Response) {
  const rows = await query(`SELECT id, name, level_order FROM grade_levels WHERE school_id = ? ORDER BY level_order, name`, [schoolScope(req)]);
  ok(res, rows.map((r) => ({ id: r.id, name: r.name, levelOrder: r.level_order })));
}

export async function listCurricula(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const params: unknown[] = [schoolId];
  let where = 'cu.school_id = ?';
  const subjectId = optionalInt(req.query.subjectId);
  if (subjectId) { where += ' AND cu.subject_id = ?'; params.push(subjectId); }
  const yearId = optionalInt(req.query.academicYearId) || (await currentYearId(schoolId));
  if (yearId) { where += ' AND cu.academic_year_id = ?'; params.push(yearId); }
  const rows = await query(
    `SELECT cu.id, cu.name, cu.subject_id, sub.name AS subject_name, g.name AS grade_level, cu.grade_level_id,
            (SELECT COUNT(*) FROM learning_objectives o WHERE o.curriculum_id = cu.id) AS objectives
       FROM curricula cu JOIN subjects sub ON sub.id = cu.subject_id LEFT JOIN grade_levels g ON g.id = cu.grade_level_id
      WHERE ${where} ORDER BY sub.name, g.level_order, cu.name`, params,
  );
  ok(res, rows.map((r) => ({ id: r.id, name: r.name, subjectId: r.subject_id, subjectName: r.subject_name, gradeLevelId: r.grade_level_id, gradeLevel: r.grade_level, objectiveCount: Number(r.objectives) })));
}

export const curriculumSchema = z.object({
  name: z.string().trim().min(1).max(191),
  subjectId: z.number().int().positive(),
  gradeLevelId: z.number().int().positive().optional(),
  description: z.string().trim().max(5000).optional(),
});

export async function createCurriculum(req: Request, res: Response) {
  const ctx = auth(req);
  const schoolId = schoolScope(req);
  const b = req.body as z.infer<typeof curriculumSchema>;
  const yearId = await currentYearId(schoolId);
  if (!yearId) throw badRequest('Create an academic year first');
  const sub = await queryOne(`SELECT id FROM subjects WHERE id = ? AND school_id = ?`, [b.subjectId, schoolId]);
  if (!sub) throw badRequest('Subject not found');
  if (b.gradeLevelId) {
    const g = await queryOne(`SELECT id FROM grade_levels WHERE id = ? AND school_id = ?`, [b.gradeLevelId, schoolId]);
    if (!g) throw badRequest('Grade level not found');
  }
  const r = await execute(`INSERT INTO curricula (school_id, academic_year_id, subject_id, grade_level_id, name, description, created_by) VALUES (?,?,?,?,?,?,?)`,
    [schoolId, yearId, b.subjectId, b.gradeLevelId || null, b.name, b.description || null, ctx.userId]);
  await audit(req, 'curriculum.created', 'curriculum', r.insertId);
  created(res, { id: r.insertId });
}

async function loadCurriculum(req: Request, id: number) {
  const cu = await queryOne(
    `SELECT cu.*, sub.name AS subject_name, g.name AS grade_level FROM curricula cu JOIN subjects sub ON sub.id = cu.subject_id
       LEFT JOIN grade_levels g ON g.id = cu.grade_level_id WHERE cu.id = ? AND cu.school_id = ?`, [id, schoolScope(req)],
  );
  if (!cu) throw notFound('Curriculum');
  return cu;
}

export async function getCurriculum(req: Request, res: Response) {
  const cu = await loadCurriculum(req, idParam(req));
  const objectives = await query(
    `SELECT o.id, o.code, o.description, o.sequence_no, o.academic_term_id, t.name AS term_name FROM learning_objectives o
       LEFT JOIN academic_terms t ON t.id = o.academic_term_id WHERE o.curriculum_id = ? ORDER BY o.sequence_no, o.code`, [cu.id],
  );
  ok(res, {
    id: cu.id, name: cu.name, subjectId: cu.subject_id, subjectName: cu.subject_name, gradeLevelId: cu.grade_level_id, gradeLevel: cu.grade_level,
    description: cu.description, objectiveCount: objectives.length,
    objectives: objectives.map((o) => ({ id: o.id, code: o.code, description: o.description, sequenceNo: o.sequence_no, academicTermId: o.academic_term_id, termName: o.term_name })),
  });
}

export const objectiveSchema = z.object({
  code: z.string().trim().min(1).max(40),
  description: z.string().trim().min(1).max(1000),
  academicTermId: z.number().int().positive().optional(),
});

export async function addObjective(req: Request, res: Response) {
  const cu = await loadCurriculum(req, idParam(req));
  const b = req.body as z.infer<typeof objectiveSchema>;
  if (b.academicTermId) {
    const t = await queryOne(`SELECT id FROM academic_terms WHERE id = ? AND academic_year_id = ?`, [b.academicTermId, cu.academic_year_id]);
    if (!t) throw badRequest('Term not found in this academic year');
  }
  const seq = await queryOne<{ n: number }>(`SELECT COALESCE(MAX(sequence_no), 0) + 1 AS n FROM learning_objectives WHERE curriculum_id = ?`, [cu.id]);
  const dup = await queryOne(`SELECT id FROM learning_objectives WHERE curriculum_id = ? AND code = ?`, [cu.id, b.code]);
  if (dup) throw conflict(`Objective ${b.code} already exists`);
  const r = await execute(`INSERT INTO learning_objectives (curriculum_id, code, description, academic_term_id, sequence_no) VALUES (?,?,?,?,?)`,
    [cu.id, b.code, b.description, b.academicTermId || null, seq ? seq.n : 1]);
  await execute(`UPDATE curricula SET updated_at = UTC_TIMESTAMP() WHERE id = ?`, [cu.id]);
  created(res, { id: r.insertId });
}

export async function deleteObjective(req: Request, res: Response) {
  const id = idParam(req, 'objectiveId');
  const o = await queryOne(`SELECT o.id FROM learning_objectives o JOIN curricula cu ON cu.id = o.curriculum_id WHERE o.id = ? AND cu.school_id = ?`, [id, schoolScope(req)]);
  if (!o) throw notFound('Objective');
  await execute(`DELETE FROM learning_objectives WHERE id = ?`, [id]);
  await audit(req, 'curriculum.objective_deleted', 'learning_objective', id);
  ok(res, { ok: true });
}

// --------------------------------------------------------------------------- timetable (FR-070)

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function listTimetable(req: Request, res: Response) {
  const ctx = auth(req);
  const schoolId = schoolScope(req);
  let sectionId = optionalInt(req.query.classSectionId);
  let teacherId = optionalInt(req.query.teacherId);
  if (!sectionId && !teacherId) {
    let studentId = optionalInt(req.query.studentId) || ctx.studentId || undefined;
    if (!studentId && ctx.parentId) {
      const first = await queryOne<{ student_id: number }>(`SELECT student_id FROM student_guardians WHERE parent_id = ? ORDER BY is_primary DESC, id LIMIT 1`, [ctx.parentId]);
      studentId = first ? first.student_id : undefined;
    }
    if (studentId) {
      await assertStudentAccess(ctx, studentId);
      const e = await queryOne<{ class_section_id: number }>(`SELECT class_section_id FROM student_enrollments WHERE student_id = ? AND status = 'active'`, [studentId]);
      if (!e) return ok(res, []);
      sectionId = e.class_section_id;
    } else if (ctx.teacherId) {
      teacherId = ctx.teacherId;
    } else {
      throw badRequest('classSectionId or teacherId is required');
    }
  } else if (sectionId && (ctx.parentId || ctx.studentId) && !hasPermission(ctx, 'students.view_all')) {
    // Families may only see the section of a child they are linked to.
    const linked = await queryOne(
      `SELECT e.id FROM student_enrollments e WHERE e.class_section_id = ? AND e.status = 'active' AND (e.student_id = ? OR e.student_id IN (SELECT student_id FROM student_guardians WHERE parent_id = ?))`,
      [sectionId, ctx.studentId || 0, ctx.parentId || 0],
    );
    if (!linked) throw forbidden();
  } else if (teacherId && !(ctx.teacherId === teacherId || hasPermission(ctx, 'students.view_all') || ctx.roles.includes('school_admin'))) {
    throw forbidden();
  }
  const yearId = await currentYearId(schoolId);
  const where = ['ts.school_id = ?', 'ts.academic_year_id = ?'];
  const params: unknown[] = [schoolId, yearId];
  if (sectionId) { where.push('ts.class_section_id = ?'); params.push(sectionId); }
  if (teacherId) { where.push('ts.teacher_id = ?'); params.push(teacherId); }
  const rows = await query(
    `SELECT ts.id, ts.class_section_id, CONCAT(c.name, ' - ', cs.name) AS label, ts.subject_id, sub.name AS subject_name,
            ts.teacher_id, CONCAT(u.first_name, ' ', u.last_name) AS teacher_name, ts.day_of_week,
            TIME_FORMAT(ts.start_time, '%H:%i') AS start_time, TIME_FORMAT(ts.end_time, '%H:%i') AS end_time, ts.room
       FROM timetable_slots ts JOIN class_sections cs ON cs.id = ts.class_section_id JOIN classes c ON c.id = cs.class_id
       JOIN subjects sub ON sub.id = ts.subject_id LEFT JOIN teachers t ON t.id = ts.teacher_id LEFT JOIN users u ON u.id = t.user_id
      WHERE ${where.join(' AND ')} ORDER BY ts.day_of_week, ts.start_time`, params,
  );
  ok(res, rows.map((r) => ({
    id: r.id, classSectionId: r.class_section_id, label: r.label, subjectId: r.subject_id, subjectName: r.subject_name,
    teacherId: r.teacher_id, teacherName: r.teacher_name, dayOfWeek: r.day_of_week, startTime: r.start_time, endTime: r.end_time, room: r.room,
  })));
}

export const timetableSchema = z.object({
  classSectionId: z.number().int().positive(),
  subjectId: z.number().int().positive(),
  teacherId: z.number().int().positive().optional(),
  dayOfWeek: z.number().int().min(1).max(7),
  startTime: z.string().regex(TIME_RE, 'Use HH:MM'),
  endTime: z.string().regex(TIME_RE, 'Use HH:MM'),
  room: z.string().trim().max(60).optional(),
});

/** POST /timetable — 409 when the section or teacher is already booked (FR-243). */
export async function createTimetableSlot(req: Request, res: Response) {
  const ctx = auth(req);
  const b = req.body as z.infer<typeof timetableSchema>;
  if (b.endTime <= b.startTime) throw badRequest('endTime must be after startTime', [{ path: 'endTime', message: 'Must be after the start' }]);
  const { schoolId } = await assertSectionAccess(ctx, b.classSectionId);
  const yearId = await queryOne<{ academic_year_id: number }>(`SELECT c.academic_year_id FROM class_sections cs JOIN classes c ON c.id = cs.class_id WHERE cs.id = ?`, [b.classSectionId]);
  const sub = await queryOne(`SELECT id FROM subjects WHERE id = ? AND school_id = ?`, [b.subjectId, schoolId]);
  if (!sub) throw badRequest('Subject not found');
  if (b.teacherId) {
    const t = await queryOne(`SELECT id FROM teachers WHERE id = ? AND school_id = ?`, [b.teacherId, schoolId]);
    if (!t) throw badRequest('Teacher not found');
  }
  const id = await transaction(async (conn) => {
    const clash = await queryOne(
      `SELECT ts.id, ts.class_section_id, ts.teacher_id, TIME_FORMAT(ts.start_time, '%H:%i') AS s, TIME_FORMAT(ts.end_time, '%H:%i') AS e
         FROM timetable_slots ts WHERE ts.academic_year_id = ? AND ts.day_of_week = ? AND ts.start_time < ? AND ts.end_time > ?
          AND (ts.class_section_id = ? ${b.teacherId ? 'OR ts.teacher_id = ?' : ''}) LIMIT 1 FOR UPDATE`,
      [yearId!.academic_year_id, b.dayOfWeek, b.endTime, b.startTime, b.classSectionId, ...(b.teacherId ? [b.teacherId] : [])], conn,
    );
    if (clash) {
      const who = clash.class_section_id === b.classSectionId ? 'This class' : 'The teacher';
      throw new AppError(409, 'CONFLICT', `${who} is already booked ${clash.s}–${clash.e} on that day`);
    }
    const r = await execute(
      `INSERT INTO timetable_slots (school_id, academic_year_id, class_section_id, subject_id, teacher_id, day_of_week, start_time, end_time, room) VALUES (?,?,?,?,?,?,?,?,?)`,
      [schoolId, yearId!.academic_year_id, b.classSectionId, b.subjectId, b.teacherId || null, b.dayOfWeek, b.startTime, b.endTime, b.room || null], conn,
    );
    return r.insertId;
  });
  await audit(req, 'timetable.created', 'timetable_slot', id);
  created(res, { id });
}

export async function deleteTimetableSlot(req: Request, res: Response) {
  const id = idParam(req);
  const slot = await queryOne(`SELECT id, class_section_id FROM timetable_slots WHERE id = ? AND school_id = ?`, [id, schoolScope(req)]);
  if (!slot) throw notFound('Timetable slot');
  await assertSectionAccess(auth(req), slot.class_section_id);
  await execute(`DELETE FROM timetable_slots WHERE id = ?`, [id]);
  await audit(req, 'timetable.deleted', 'timetable_slot', id);
  ok(res, { ok: true });
}

// --------------------------------------------------------------------------- year rollover (FR-074)

export const rolloverSchema = z.object({
  targetAcademicYearId: z.number().int().positive(),
  promotions: z.array(z.object({ fromClassSectionId: z.number().int().positive(), toClassSectionId: z.number().int().positive().nullable() })).min(1).max(500),
  makeCurrent: z.boolean().optional(),
});

export async function rolloverYear(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const sourceId = idParam(req);
  const b = req.body as z.infer<typeof rolloverSchema>;
  if (sourceId === b.targetAcademicYearId) throw badRequest('Choose a different target year');
  const years = await query(`SELECT id FROM academic_years WHERE school_id = ? AND id IN (?)`, [schoolId, [sourceId, b.targetAcademicYearId]]);
  if (years.length !== 2) throw notFound('Academic year');
  const sectionYear = new Map((await query(
    `SELECT cs.id, c.academic_year_id FROM class_sections cs JOIN classes c ON c.id = cs.class_id WHERE c.school_id = ?`, [schoolId],
  )).map((r) => [r.id as number, r.academic_year_id as number]));
  const details = [];
  const seen = new Set<number>();
  for (const [i, p] of b.promotions.entries()) {
    if (sectionYear.get(p.fromClassSectionId) !== sourceId) details.push({ path: `promotions.${i}.fromClassSectionId`, message: 'Not a section of the source year' });
    if (p.toClassSectionId !== null && sectionYear.get(p.toClassSectionId) !== b.targetAcademicYearId) details.push({ path: `promotions.${i}.toClassSectionId`, message: 'Not a section of the target year' });
    if (seen.has(p.fromClassSectionId)) details.push({ path: `promotions.${i}.fromClassSectionId`, message: 'Listed twice' });
    seen.add(p.fromClassSectionId);
  }
  if (details.length) throw badRequest('Invalid promotion plan', details);
  const today = toSqlDate();
  const result = await transaction(async (conn) => {
    let promoted = 0;
    let graduated = 0;
    let skipped = 0;
    for (const p of b.promotions) {
      const enrolled = await query<{ id: number; student_id: number }>(
        `SELECT e.id, e.student_id FROM student_enrollments e JOIN students s ON s.id = e.student_id
          WHERE e.class_section_id = ? AND e.academic_year_id = ? AND e.status = 'active' AND s.status = 'active' FOR UPDATE`, [p.fromClassSectionId, sourceId], conn,
      );
      for (const e of enrolled) {
        const already = await queryOne(`SELECT id FROM student_enrollments WHERE student_id = ? AND academic_year_id = ?`, [e.student_id, b.targetAcademicYearId], conn);
        if (already) { skipped += 1; continue; }
        await execute(`UPDATE student_enrollments SET status = 'completed', left_on = ? WHERE id = ?`, [today, e.id], conn);
        if (p.toClassSectionId === null) {
          await execute(`UPDATE students SET status = 'graduated', updated_at = UTC_TIMESTAMP() WHERE id = ?`, [e.student_id], conn);
          graduated += 1;
        } else {
          await execute(`INSERT INTO student_enrollments (student_id, academic_year_id, class_section_id, enrolled_on) VALUES (?,?,?,?)`,
            [e.student_id, b.targetAcademicYearId, p.toClassSectionId, today], conn);
          promoted += 1;
        }
      }
    }
    if (b.makeCurrent !== false) {
      await execute(`UPDATE academic_years SET is_current = (id = ?) WHERE school_id = ?`, [b.targetAcademicYearId, schoolId], conn);
    }
    return { promoted, graduated, skipped };
  });
  await audit(req, 'academic_year.rollover', 'academic_year', sourceId, { target: b.targetAcademicYearId, ...result });
  ok(res, result);
}
