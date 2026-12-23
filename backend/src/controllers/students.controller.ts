import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { auth, hasPermission, schoolScope } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess, behaviorVisibilityFilter, currentYearId, isSchoolWide, teacherSectionIds, parentStudentIds } from '../services/access.service';
import { audit } from '../services/audit.service';
import { createUser } from '../services/user.service';
import {
  STUDENT_SELECT, attendanceSummary, findStudent, mapStudent, studentGrades, studentHomework, studentPortfolio, studentProgress,
} from '../repositories/student.repository';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok, optionalInt, paging } from '../utils/http';
import { isoFromSql, toSqlDate } from '../utils/dates';
import { parse } from '../middleware/validate';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** FR-037 search with role-based scoping (SEC-008/SEC-009/SEC-011). */
export async function listStudents(req: Request, res: Response) {
  const ctx = auth(req);
  const schoolId = schoolScope(req);
  const { page, pageSize, offset } = paging(req);
  const where: string[] = ['s.school_id = ?'];
  const params: unknown[] = [schoolId];

  if (!isSchoolWide(ctx) && !ctx.roles.includes('school_admin')) {
    if (ctx.teacherId) {
      const sections = await teacherSectionIds(ctx.teacherId);
      if (!sections.length) return ok(res, [], { page, pageSize, total: 0 });
      where.push('e.class_section_id IN (?)');
      params.push(sections);
    } else if (ctx.parentId) {
      const ids = await parentStudentIds(ctx.parentId);
      if (!ids.length) return ok(res, [], { page, pageSize, total: 0 });
      where.push('s.id IN (?)');
      params.push(ids);
    } else if (ctx.studentId) {
      where.push('s.id = ?');
      params.push(ctx.studentId);
    } else {
      throw forbidden();
    }
  }
  const search = String(req.query.search || '').trim();
  if (search) {
    where.push(`(s.first_name LIKE ? OR s.last_name LIKE ? OR s.student_no LIKE ? OR CONCAT(s.first_name, ' ', s.last_name) LIKE ?)`);
    const like = `%${search.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    params.push(like, like, like, like);
  }
  const sectionId = optionalInt(req.query.classSectionId);
  if (sectionId) { where.push('e.class_section_id = ?'); params.push(sectionId); }
  if (req.query.status) { where.push('s.status = ?'); params.push(String(req.query.status)); }

  const whereSql = where.join(' AND ');
  const totalRow = await queryOne<{ total: number }>(
    `SELECT COUNT(*) AS total FROM students s LEFT JOIN student_enrollments e ON e.student_id = s.id AND e.status = 'active' WHERE ${whereSql}`,
    params,
  );
  const rows = await query(`${STUDENT_SELECT} WHERE ${whereSql} ORDER BY s.last_name, s.first_name LIMIT ? OFFSET ?`, [...params, pageSize, offset]);
  ok(res, rows.map(mapStudent), { page, pageSize, total: Number(totalRow ? totalRow.total : 0) });
}

export const createStudentSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  dateOfBirth: dateStr.optional(),
  gender: z.string().trim().max(20).optional(),
  admissionDate: dateStr.optional(),
  classSectionId: z.number().int().positive().optional(),
  studentNo: z.string().trim().min(1).max(40).optional(),
  createAccount: z.object({ email: z.string().trim().toLowerCase().email() }).optional(),
});

/** FR-026/FR-027: register a student and optionally enroll them. */
export async function createStudent(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const body = req.body as z.infer<typeof createStudentSchema>;
  const yearId = await currentYearId(schoolId);
  if (body.classSectionId) await assertSectionAccess(auth(req), body.classSectionId);

  const result = await transaction(async (conn) => {
    let studentNo = body.studentNo;
    if (!studentNo) {
      // Lock the school's student rows so concurrent registrations can't pick the same number.
      const row = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM students WHERE school_id = ? FOR UPDATE`, [schoolId], conn);
      studentNo = `STU-${new Date().getUTCFullYear()}-${String(Number(row ? row.n : 0) + 1).padStart(4, '0')}`;
    }
    let userId: number | null = null;
    let temporaryPassword: string | undefined;
    if (body.createAccount) {
      const u = await createUser(conn, { schoolId, email: body.createAccount.email, firstName: body.firstName, lastName: body.lastName, role: 'student' });
      userId = u.id;
      temporaryPassword = u.temporaryPassword;
    }
    const ins = await execute(
      `INSERT INTO students (school_id, user_id, student_no, first_name, last_name, date_of_birth, gender, admission_date)
       VALUES (?,?,?,?,?,?,?,?)`,
      [schoolId, userId, studentNo, body.firstName, body.lastName, body.dateOfBirth || null, body.gender || null, body.admissionDate || toSqlDate()],
      conn,
    );
    if (body.classSectionId) {
      if (!yearId) throw badRequest('No academic year configured');
      await execute(
        `INSERT INTO student_enrollments (student_id, academic_year_id, class_section_id, enrolled_on) VALUES (?,?,?,?)`,
        [ins.insertId, yearId, body.classSectionId, toSqlDate()], conn,
      );
    }
    await execute(`INSERT INTO portfolios (student_id) VALUES (?)`, [ins.insertId], conn);
    return { id: ins.insertId, studentNo, temporaryPassword };
  });
  await audit(req, 'student.created', 'student', result.id);
  created(res, { ...(await findStudent(result.id)), temporaryPassword: result.temporaryPassword });
}

export async function getStudent(req: Request, res: Response) {
  const id = idParam(req);
  await assertStudentAccess(auth(req), id);
  const student = await findStudent(id);
  if (!student) throw notFound('Student');
  ok(res, student);
}

export const updateStudentSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  dateOfBirth: dateStr.nullable().optional(),
  gender: z.string().trim().max(20).nullable().optional(),
  admissionDate: dateStr.nullable().optional(),
  status: z.enum(['active', 'inactive', 'graduated', 'transferred', 'withdrawn', 'suspended']).optional(),
  classSectionId: z.number().int().positive().optional(),
});

/** FR-028/FR-035/FR-036: update profile, status, or move to another section (transfer). */
export async function updateStudent(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const { schoolId } = await assertStudentAccess(ctx, id);
  if (!hasPermission(ctx, 'students.manage')) throw forbidden();
  const body = req.body as z.infer<typeof updateStudentSchema>;
  const fields: Record<string, unknown> = {
    first_name: body.firstName, last_name: body.lastName, date_of_birth: body.dateOfBirth,
    gender: body.gender, admission_date: body.admissionDate, status: body.status,
  };
  const sets = Object.keys(fields).filter((k) => fields[k] !== undefined);
  await transaction(async (conn) => {
    if (sets.length) {
      await execute(
        `UPDATE students SET ${sets.map((k) => `${k} = ?`).join(', ')}, updated_at = UTC_TIMESTAMP() WHERE id = ?`,
        [...sets.map((k) => fields[k]), id], conn,
      );
    }
    if (body.classSectionId) {
      const yearId = await currentYearId(schoolId);
      const current = await queryOne(`SELECT id, class_section_id FROM student_enrollments WHERE student_id = ? AND status = 'active'`, [id], conn);
      if (!current || current.class_section_id !== body.classSectionId) {
        if (current) {
          await execute(`UPDATE student_enrollments SET class_section_id = ? WHERE id = ?`, [body.classSectionId, current.id], conn);
          await execute(
            `INSERT INTO student_transfers (student_id, from_section_id, to_section_id, transfer_date, reason, recorded_by) VALUES (?,?,?,?,?,?)`,
            [id, current.class_section_id, body.classSectionId, toSqlDate(), 'Section change', ctx.userId], conn,
          );
        } else {
          await execute(
            `INSERT INTO student_enrollments (student_id, academic_year_id, class_section_id, enrolled_on) VALUES (?,?,?,?)`,
            [id, yearId, body.classSectionId, toSqlDate()], conn,
          );
        }
      }
    }
  });
  await audit(req, 'student.updated', 'student', id, { fields: sets, classSectionId: body.classSectionId });
  ok(res, await findStudent(id));
}

const isFamily = (relation: string) => relation === 'parent' || relation === 'self';

export async function getProgress(req: Request, res: Response) {
  const id = idParam(req);
  const { relation } = await assertStudentAccess(auth(req), id);
  ok(res, await studentProgress(id, isFamily(relation)));
}

export async function getAttendance(req: Request, res: Response) {
  const id = idParam(req);
  await assertStudentAccess(auth(req), id);
  const from = req.query.from ? parse(dateStr, req.query.from) : undefined;
  const to = req.query.to ? parse(dateStr, req.query.to) : undefined;
  const params: unknown[] = [id];
  let where = 'a.student_id = ?';
  if (from) { where += ' AND a.attendance_date >= ?'; params.push(from); }
  if (to) { where += ' AND a.attendance_date <= ?'; params.push(to); }
  const records = await query(
    `SELECT a.id, a.attendance_date, a.status, a.remarks, sub.name AS subject_name,
            (SELECT ex.status FROM attendance_explanations ex WHERE ex.attendance_record_id = a.id ORDER BY ex.id DESC LIMIT 1) AS explanation_status
       FROM attendance_records a LEFT JOIN subjects sub ON sub.id = a.subject_id
      WHERE ${where} ORDER BY a.attendance_date DESC LIMIT 500`,
    params,
  );
  ok(res, {
    summary: await attendanceSummary(id, from, to),
    records: records.map((r) => ({
      id: r.id, date: r.attendance_date, status: r.status, remarks: r.remarks, subjectName: r.subject_name,
      explanationStatus: r.explanation_status || null,
    })),
  });
}

export async function getGrades(req: Request, res: Response) {
  const id = idParam(req);
  const { relation } = await assertStudentAccess(auth(req), id);
  ok(res, await studentGrades(id, isFamily(relation)));
}

export async function getHomework(req: Request, res: Response) {
  const id = idParam(req);
  await assertStudentAccess(auth(req), id);
  ok(res, await studentHomework(id));
}

export async function getPortfolio(req: Request, res: Response) {
  const id = idParam(req);
  const { relation } = await assertStudentAccess(auth(req), id);
  // Parents see published items only (FR-145); the student sees their own drafts.
  ok(res, await studentPortfolio(id, relation === 'parent'));
}

/** FR-130/FR-133: behavior visibility filtered by caller. */
export async function getDevelopment(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const { relation } = await assertStudentAccess(ctx, id);
  const visibilities = behaviorVisibilityFilter(ctx, relation);
  const family = isFamily(relation);
  const behavior = await query(
    `SELECT b.id, b.category, b.title, b.description, b.points, b.record_date, b.visibility,
            CONCAT(u.first_name, ' ', u.last_name) AS recorded_by
       FROM behavior_records b LEFT JOIN users u ON u.id = b.recorded_by
      WHERE b.student_id = ? AND b.visibility IN (?) ORDER BY b.record_date DESC`,
    [id, visibilities],
  );
  const achievements = await query(
    `SELECT id, title, description, achievement_date, category FROM student_achievements
      WHERE student_id = ? ${family ? 'AND is_parent_visible = 1' : ''} ORDER BY achievement_date DESC`,
    [id],
  );
  const canSeeConfidential = hasPermission(ctx, 'development.view_restricted');
  const observations = await query(
    `SELECT o.id, o.observation, o.observation_type, o.is_parent_visible, o.created_at, sub.name AS subject_name,
            CONCAT(u.first_name, ' ', u.last_name) AS recorded_by
       FROM teacher_observations o LEFT JOIN subjects sub ON sub.id = o.subject_id LEFT JOIN users u ON u.id = o.recorded_by
      WHERE o.student_id = ? ${family ? 'AND o.is_parent_visible = 1' : canSeeConfidential ? '' : 'AND o.is_confidential = 0'}
      ORDER BY o.created_at DESC`,
    [id],
  );
  ok(res, {
    behavior: behavior.map((b) => ({
      id: b.id, category: b.category, title: b.title, description: b.description, points: b.points,
      recordDate: b.record_date, visibility: family ? undefined : b.visibility, recordedBy: b.recorded_by,
    })),
    achievements: achievements.map((a) => ({ id: a.id, title: a.title, description: a.description, date: a.achievement_date, category: a.category })),
    observations: observations.map((o) => ({
      id: o.id, text: o.observation, type: o.observation_type, isParentVisible: !!o.is_parent_visible,
      subjectName: o.subject_name, recordedBy: o.recorded_by, createdAt: isoFromSql(o.created_at),
    })),
  });
}

export const developmentSchema = z.object({
  kind: z.enum(['behavior', 'achievement', 'observation']).default('behavior'),
  category: z.enum(['positive', 'participation', 'observation', 'leadership', 'cooperation', 'communication', 'extracurricular', 'discipline']).optional(),
  title: z.string().trim().min(1).max(191).optional(),
  description: z.string().trim().max(5000).optional(),
  points: z.number().int().min(-100).max(100).optional(),
  recordDate: dateStr.optional(),
  visibility: z.enum(['staff_only', 'counselor_only', 'parent_visible']).optional(),
  subjectId: z.number().int().positive().optional(),
  observationType: z.enum(['feedback', 'support_recommendation', 'counseling']).optional(),
  parentVisible: z.boolean().optional(),
});

/** FR-123..FR-132: record development information. Discipline defaults to restricted. */
export async function addDevelopment(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const { schoolId, relation } = await assertStudentAccess(ctx, id);
  if (!hasPermission(ctx, 'development.record') || isFamily(relation)) throw forbidden();
  const b = req.body as z.infer<typeof developmentSchema>;
  let newId: number;
  if (b.kind === 'achievement') {
    if (!b.title) throw badRequest('title is required');
    const r = await execute(
      `INSERT INTO student_achievements (school_id, student_id, title, description, achievement_date, category, is_parent_visible, recorded_by)
       VALUES (?,?,?,?,?,?,?,?)`,
      [schoolId, id, b.title, b.description || null, b.recordDate || toSqlDate(), b.category || null, b.parentVisible === false ? 0 : 1, ctx.userId],
    );
    newId = r.insertId;
  } else if (b.kind === 'observation') {
    if (!b.description) throw badRequest('description is required');
    const type = b.observationType || 'feedback';
    if (type === 'counseling' && !ctx.roles.includes('counselor')) throw forbidden('Only counselors can record counseling notes');
    const r = await execute(
      `INSERT INTO teacher_observations (school_id, student_id, subject_id, observation, observation_type, is_parent_visible, is_confidential, recorded_by)
       VALUES (?,?,?,?,?,?,?,?)`,
      [schoolId, id, b.subjectId || null, b.description, type, type === 'counseling' ? 0 : b.parentVisible ? 1 : 0, type === 'counseling' ? 1 : 0, ctx.userId],
    );
    newId = r.insertId;
  } else {
    if (!b.title || !b.category) throw badRequest('title and category are required');
    // FR-126: discipline incidents are never parent-visible by default.
    const visibility = b.visibility || (b.category === 'discipline' ? 'staff_only' : 'parent_visible');
    const r = await execute(
      `INSERT INTO behavior_records (school_id, student_id, category, title, description, points, record_date, visibility, recorded_by)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [schoolId, id, b.category, b.title, b.description || null, b.points === undefined ? null : b.points, b.recordDate || toSqlDate(), visibility, ctx.userId],
    );
    newId = r.insertId;
  }
  await audit(req, `development.${b.kind}_recorded`, 'student', id, { recordId: newId });
  created(res, { id: newId });
}

export async function getGuardians(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const { relation } = await assertStudentAccess(ctx, id);
  if (isFamily(relation)) throw forbidden();
  const rows = await query(
    `SELECT p.id AS parent_id, u.id AS user_id, CONCAT(u.first_name, ' ', u.last_name) AS name, u.email, u.phone,
            g.relationship, g.is_primary, g.is_emergency_contact
       FROM student_guardians g JOIN parents p ON p.id = g.parent_id JOIN users u ON u.id = p.user_id
      WHERE g.student_id = ? ORDER BY g.is_primary DESC`,
    [id],
  );
  ok(res, rows.map((r) => ({
    parentId: r.parent_id, userId: r.user_id, name: r.name, email: r.email, phone: r.phone,
    relationship: r.relationship, isPrimary: !!r.is_primary, isEmergencyContact: !!r.is_emergency_contact,
  })));
}
