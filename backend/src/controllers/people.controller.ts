import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { AuthContext, auth, hasPermission, schoolScope } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess, currentYearId } from '../services/access.service';
import { audit } from '../services/audit.service';
import { createUser } from '../services/user.service';
import { notify } from '../services/notification.service';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok, paging } from '../utils/http';

const like = (s: string) => `%${s.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
const relationship = z.enum(['mother', 'father', 'legal_guardian', 'grandparent', 'sibling', 'other']);

// ---------------------------------------------------------------- parents

export async function listParents(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const { page, pageSize, offset } = paging(req);
  const search = String(req.query.search || '').trim();
  const where = ['p.school_id = ?'];
  const params: unknown[] = [schoolId];
  if (search) {
    where.push(`(u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?)`);
    params.push(like(search), like(search), like(search));
  }
  const total = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM parents p JOIN users u ON u.id = p.user_id WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT p.id, p.user_id, u.first_name, u.last_name, u.email, u.phone, u.status, p.is_verified,
            (SELECT COUNT(*) FROM student_guardians g WHERE g.parent_id = p.id) AS children
       FROM parents p JOIN users u ON u.id = p.user_id WHERE ${where.join(' AND ')}
      ORDER BY u.last_name, u.first_name LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );
  ok(res, rows.map((r) => ({
    id: r.id, userId: r.user_id, firstName: r.first_name, lastName: r.last_name, email: r.email, phone: r.phone,
    status: r.status, isVerified: !!r.is_verified, children: Number(r.children),
  })), { page, pageSize, total: Number(total ? total.n : 0) });
}

export const createParentSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(191),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(40).optional(),
  occupation: z.string().trim().max(120).optional(),
  students: z.array(z.object({ studentId: z.number().int().positive(), relationship, isPrimary: z.boolean().optional() })).max(10).optional(),
});

/** FR-041..FR-046. */
export async function createParent(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const body = req.body as z.infer<typeof createParentSchema>;
  for (const s of body.students || []) {
    const st = await queryOne(`SELECT id FROM students WHERE id = ? AND school_id = ?`, [s.studentId, schoolId]);
    if (!st) throw badRequest(`Student ${s.studentId} not found in this school`);
  }
  const result = await transaction(async (conn) => {
    const user = await createUser(conn, { schoolId, email: body.email, firstName: body.firstName, lastName: body.lastName, phone: body.phone, role: 'parent' });
    const p = await execute(
      `INSERT INTO parents (school_id, user_id, occupation, is_verified, verified_at) VALUES (?,?,?,1,UTC_TIMESTAMP())`,
      [schoolId, user.id, body.occupation || null], conn,
    );
    for (const s of body.students || []) {
      await execute(
        `INSERT INTO student_guardians (student_id, parent_id, relationship, is_primary, verified_at) VALUES (?,?,?,?,UTC_TIMESTAMP())`,
        [s.studentId, p.insertId, s.relationship, s.isPrimary ? 1 : 0], conn,
      );
    }
    return { id: p.insertId, userId: user.id, temporaryPassword: user.temporaryPassword };
  });
  await audit(req, 'parent.created', 'parent', result.id, { students: (body.students || []).map((s) => s.studentId) });
  created(res, result);
}

export const linkStudentSchema = z.object({
  studentId: z.number().int().positive(),
  relationship,
  isPrimary: z.boolean().optional(),
  isEmergencyContact: z.boolean().optional(),
});

export async function linkStudent(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const parentId = idParam(req);
  const body = req.body as z.infer<typeof linkStudentSchema>;
  const parent = await queryOne(`SELECT id FROM parents WHERE id = ? AND school_id = ?`, [parentId, schoolId]);
  const student = await queryOne(`SELECT id FROM students WHERE id = ? AND school_id = ?`, [body.studentId, schoolId]);
  if (!parent) throw notFound('Parent');
  if (!student) throw notFound('Student');
  await execute(
    `INSERT INTO student_guardians (student_id, parent_id, relationship, is_primary, is_emergency_contact, verified_at)
     VALUES (?,?,?,?,?,UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE relationship = VALUES(relationship), is_primary = VALUES(is_primary), is_emergency_contact = VALUES(is_emergency_contact)`,
    [body.studentId, parentId, body.relationship, body.isPrimary ? 1 : 0, body.isEmergencyContact ? 1 : 0],
  );
  await audit(req, 'guardian.linked', 'parent', parentId, { studentId: body.studentId });
  created(res, { ok: true });
}

/** Parents may only ask about themselves (SEC-008). */
function assertParentSelfOrAdmin(req: Request, parentId: number) {
  const ctx = auth(req);
  if (ctx.parentId === parentId) return;
  if (hasPermission(ctx, 'parents.manage') || hasPermission(ctx, 'students.view_all')) return;
  throw forbidden();
}

export async function parentChildren(parentId: number) {
  const rows = await query(
    `SELECT s.id, s.first_name, s.last_name, s.student_no, c.name AS class_name, cs.name AS section_name, g.relationship
       FROM student_guardians g JOIN students s ON s.id = g.student_id
       LEFT JOIN student_enrollments e ON e.student_id = s.id AND e.status = 'active'
       LEFT JOIN class_sections cs ON cs.id = e.class_section_id
       LEFT JOIN classes c ON c.id = cs.class_id
      WHERE g.parent_id = ? ORDER BY s.first_name`,
    [parentId],
  );
  return rows.map((r) => ({
    studentId: r.id, name: `${r.first_name} ${r.last_name}`, studentNo: r.student_no,
    className: r.class_name, sectionName: r.section_name, relationship: r.relationship,
  }));
}

export async function getParentStudents(req: Request, res: Response) {
  const parentId = idParam(req);
  assertParentSelfOrAdmin(req, parentId);
  const parent = await queryOne(`SELECT school_id FROM parents WHERE id = ?`, [parentId]);
  if (!parent || (!auth(req).roles.includes('super_admin') && parent.school_id !== auth(req).schoolId)) throw notFound('Parent');
  ok(res, await parentChildren(parentId));
}

export const feedbackSchema = z.object({ studentId: z.number().int().positive(), message: z.string().trim().min(1).max(5000) });

/** POST /parents/:id/feedback — opens a conversation with the child's class teacher. */
export async function parentFeedback(req: Request, res: Response) {
  const ctx = auth(req);
  const parentId = idParam(req);
  if (ctx.parentId !== parentId) throw forbidden();
  const body = req.body as z.infer<typeof feedbackSchema>;
  const { schoolId } = await assertStudentAccess(ctx, body.studentId);
  const teacher = await queryOne(
    `SELECT t.user_id FROM student_enrollments e
       JOIN teacher_assignments ta ON ta.class_section_id = e.class_section_id AND ta.is_class_teacher = 1
       JOIN teachers t ON t.id = ta.teacher_id
      WHERE e.student_id = ? AND e.status = 'active' LIMIT 1`,
    [body.studentId],
  );
  if (!teacher) throw badRequest('No class teacher is assigned to this student yet');
  const conversationId = await transaction(async (conn) => {
    const c = await execute(
      `INSERT INTO conversations (school_id, subject, student_id, created_by, last_message_at) VALUES (?,?,?,?,UTC_TIMESTAMP())`,
      [schoolId, 'Parent feedback', body.studentId, ctx.userId], conn,
    );
    await execute(`INSERT INTO conversation_participants (conversation_id, user_id, last_read_at) VALUES (?,?,UTC_TIMESTAMP()),(?,?,NULL)`,
      [c.insertId, ctx.userId, c.insertId, teacher.user_id], conn);
    await execute(`INSERT INTO messages (conversation_id, sender_id, body) VALUES (?,?,?)`, [c.insertId, ctx.userId, body.message], conn);
    return c.insertId;
  });
  await notify([{ userId: teacher.user_id, schoolId, category: 'message', title: 'New parent feedback', link: `/messages?c=${conversationId}` }]);
  created(res, { conversationId });
}

// ---------------------------------------------------------------- teachers

export async function listTeachers(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const search = String(req.query.search || '').trim();
  const where = ['t.school_id = ?'];
  const params: unknown[] = [schoolId];
  if (search) {
    where.push(`(u.first_name LIKE ? OR u.last_name LIKE ? OR t.employee_no LIKE ?)`);
    params.push(like(search), like(search), like(search));
  }
  const rows = await query(
    `SELECT t.id, t.user_id, t.employee_no, t.employment_status, t.department_id, t.qualification, u.first_name, u.last_name, u.email, u.phone,
            d.name AS department_name
       FROM teachers t JOIN users u ON u.id = t.user_id LEFT JOIN departments d ON d.id = t.department_id
      WHERE ${where.join(' AND ')} ORDER BY u.last_name, u.first_name`,
    params,
  );
  ok(res, rows.map(mapTeacher));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapTeacher(r: any) {
  return {
    id: r.id, userId: r.user_id, employeeNo: r.employee_no, employmentStatus: r.employment_status, qualification: r.qualification,
    firstName: r.first_name, lastName: r.last_name, email: r.email, phone: r.phone, departmentName: r.department_name,
    departmentId: r.department_id || null,
  };
}

export const createTeacherSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(191),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(40).optional(),
  employeeNo: z.string().trim().min(1).max(40).optional(),
  departmentId: z.number().int().positive().optional(),
  qualification: z.string().trim().max(191).optional(),
  hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** FR-053..FR-055. */
export async function createTeacher(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const body = req.body as z.infer<typeof createTeacherSchema>;
  const result = await transaction(async (conn) => {
    const user = await createUser(conn, { schoolId, email: body.email, firstName: body.firstName, lastName: body.lastName, phone: body.phone, role: 'teacher' });
    let employeeNo = body.employeeNo;
    if (!employeeNo) {
      const n = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM teachers WHERE school_id = ? FOR UPDATE`, [schoolId], conn);
      employeeNo = `EMP-${String(Number(n ? n.n : 0) + 1).padStart(4, '0')}`;
    }
    const t = await execute(
      `INSERT INTO teachers (school_id, user_id, employee_no, department_id, qualification, hire_date) VALUES (?,?,?,?,?,?)`,
      [schoolId, user.id, employeeNo, body.departmentId || null, body.qualification || null, body.hireDate || null], conn,
    );
    return { id: t.insertId, userId: user.id, employeeNo, temporaryPassword: user.temporaryPassword };
  });
  await audit(req, 'teacher.created', 'teacher', result.id);
  created(res, result);
}

async function loadTeacher(req: Request, id: number) {
  const row = await queryOne(
    `SELECT t.id, t.school_id, t.user_id, t.employee_no, t.employment_status, t.department_id, t.qualification, u.first_name, u.last_name, u.email, u.phone,
            d.name AS department_name
       FROM teachers t JOIN users u ON u.id = t.user_id LEFT JOIN departments d ON d.id = t.department_id WHERE t.id = ?`,
    [id],
  );
  const ctx = auth(req);
  if (!row || (!ctx.roles.includes('super_admin') && row.school_id !== ctx.schoolId)) throw notFound('Teacher');
  return row;
}

export async function getTeacher(req: Request, res: Response) {
  ok(res, mapTeacher(await loadTeacher(req, idParam(req))));
}

export const updateTeacherSchema = z.object({
  phone: z.string().trim().max(40).optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  qualification: z.string().trim().max(191).optional(),
  employmentStatus: z.enum(['active', 'on_leave', 'resigned', 'retired', 'terminated']).optional(),
});

export async function updateTeacher(req: Request, res: Response) {
  const id = idParam(req);
  const t = await loadTeacher(req, id);
  const body = req.body as z.infer<typeof updateTeacherSchema>;
  await transaction(async (conn) => {
    if (body.phone !== undefined) await execute(`UPDATE users SET phone = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [body.phone, t.user_id], conn);
    const fields: Record<string, unknown> = { department_id: body.departmentId, qualification: body.qualification, employment_status: body.employmentStatus };
    const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
    if (keys.length) {
      await execute(`UPDATE teachers SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [...keys.map((k) => fields[k]), id], conn);
    }
    // FR-061: leaving staff lose system access.
    if (body.employmentStatus && ['resigned', 'retired', 'terminated'].includes(body.employmentStatus)) {
      await execute(`UPDATE users SET status = 'inactive' WHERE id = ?`, [t.user_id], conn);
      await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL`, [t.user_id], conn);
    }
  });
  await audit(req, 'teacher.updated', 'teacher', id, body);
  ok(res, mapTeacher(await loadTeacher(req, id)));
}

export async function teacherClasses(teacherId: number) {
  const rows = await query(
    `SELECT ta.id, ta.class_section_id, c.name AS class_name, cs.name AS section_name, ta.subject_id, sub.name AS subject_name,
            ta.is_class_teacher,
            (SELECT COUNT(*) FROM student_enrollments e WHERE e.class_section_id = ta.class_section_id AND e.status = 'active') AS student_count
       FROM teacher_assignments ta
       JOIN class_sections cs ON cs.id = ta.class_section_id
       JOIN classes c ON c.id = cs.class_id
       LEFT JOIN subjects sub ON sub.id = ta.subject_id
      WHERE ta.teacher_id = ? ORDER BY c.name, cs.name, sub.name`,
    [teacherId],
  );
  return rows.map((r) => ({
    assignmentId: r.id, classSectionId: r.class_section_id, className: r.class_name, sectionName: r.section_name,
    label: `${r.class_name} - ${r.section_name}`, subjectId: r.subject_id, subjectName: r.subject_name,
    isClassTeacher: !!r.is_class_teacher, studentCount: Number(r.student_count),
  }));
}

export async function getTeacherClasses(req: Request, res: Response) {
  const id = idParam(req);
  const ctx = auth(req);
  await loadTeacher(req, id);
  if (ctx.teacherId !== id && !hasPermission(ctx, 'teachers.manage') && !hasPermission(ctx, 'students.view_all')) throw forbidden();
  ok(res, await teacherClasses(id));
}

export const assignmentSchema = z.object({
  classSectionId: z.number().int().positive(),
  subjectId: z.number().int().positive().optional(),
  isClassTeacher: z.boolean().optional(),
});

/** FR-057/FR-058/FR-060. */
export async function addAssignment(req: Request, res: Response) {
  const id = idParam(req);
  const t = await loadTeacher(req, id);
  const body = req.body as z.infer<typeof assignmentSchema>;
  await assertSectionAccess(auth(req), body.classSectionId);
  const yearId = await currentYearId(t.school_id);
  const r = await execute(
    `INSERT INTO teacher_assignments (teacher_id, class_section_id, subject_id, academic_year_id, is_class_teacher) VALUES (?,?,?,?,?)`,
    [id, body.classSectionId, body.subjectId || null, yearId, body.isClassTeacher ? 1 : 0],
  );
  if (body.isClassTeacher) await execute(`UPDATE class_sections SET class_teacher_id = ? WHERE id = ?`, [id, body.classSectionId]);
  await audit(req, 'teacher.assigned', 'teacher', id, body);
  created(res, { id: r.insertId });
}

// ---------------------------------------------------------------- contacts

/** Users the caller may start a conversation with (FR-156). */
export async function contactList(ctx: AuthContext) {
  let rows: { user_id: number; name: string; role: string; context: string }[] = [];
  if (ctx.parentId) {
    rows = await query(
      `SELECT DISTINCT u.id AS user_id, CONCAT(u.first_name, ' ', u.last_name) AS name, 'teacher' AS role,
              CONCAT(IFNULL(sub.name, 'Class teacher'), ' · ', s.first_name) AS context
         FROM student_guardians g
         JOIN student_enrollments e ON e.student_id = g.student_id AND e.status = 'active'
         JOIN students s ON s.id = g.student_id
         JOIN teacher_assignments ta ON ta.class_section_id = e.class_section_id
         JOIN teachers t ON t.id = ta.teacher_id JOIN users u ON u.id = t.user_id
         LEFT JOIN subjects sub ON sub.id = ta.subject_id
        WHERE g.parent_id = ? AND u.status = 'active' ORDER BY name`,
      [ctx.parentId],
    );
  } else if (ctx.teacherId) {
    rows = await query(
      `SELECT DISTINCT u.id AS user_id, CONCAT(u.first_name, ' ', u.last_name) AS name, 'parent' AS role,
              CONCAT('Parent of ', s.first_name, ' ', s.last_name) AS context
         FROM teacher_assignments ta
         JOIN student_enrollments e ON e.class_section_id = ta.class_section_id AND e.status = 'active'
         JOIN students s ON s.id = e.student_id
         JOIN student_guardians g ON g.student_id = s.id
         JOIN parents p ON p.id = g.parent_id JOIN users u ON u.id = p.user_id
        WHERE ta.teacher_id = ? AND u.status = 'active' ORDER BY name`,
      [ctx.teacherId],
    );
  } else if (ctx.studentId) {
    rows = await query(
      `SELECT DISTINCT u.id AS user_id, CONCAT(u.first_name, ' ', u.last_name) AS name, 'teacher' AS role, IFNULL(sub.name, 'Class teacher') AS context
         FROM student_enrollments e JOIN teacher_assignments ta ON ta.class_section_id = e.class_section_id
         JOIN teachers t ON t.id = ta.teacher_id JOIN users u ON u.id = t.user_id LEFT JOIN subjects sub ON sub.id = ta.subject_id
        WHERE e.student_id = ? AND e.status = 'active' ORDER BY name`,
      [ctx.studentId],
    );
  }
  // School staff may also message colleagues and any parent in their school.
  if (!ctx.parentId && !ctx.studentId && ctx.schoolId) {
    const staff = await query<{ user_id: number; name: string; role: string; context: string }>(
      `SELECT u.id AS user_id, CONCAT(u.first_name, ' ', u.last_name) AS name, MIN(r.code) AS role, 'Staff' AS context
         FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
        WHERE u.school_id = ? AND u.status = 'active' AND u.id <> ? AND r.code NOT IN ('parent', 'student')
        GROUP BY u.id, u.first_name, u.last_name ORDER BY name`,
      [ctx.schoolId, ctx.userId],
    );
    rows = rows.concat(staff);
  }
  // One entry per person; merge the reasons they are a contact.
  const byUser = new Map<number, { userId: number; name: string; role: string; contexts: string[] }>();
  for (const r of rows) {
    const entry = byUser.get(r.user_id) || { userId: r.user_id, name: r.name, role: r.role, contexts: [] };
    if (!entry.contexts.includes(r.context)) entry.contexts.push(r.context);
    byUser.set(r.user_id, entry);
  }
  return Array.from(byUser.values()).map((e) => ({ userId: e.userId, name: e.name, role: e.role, context: e.contexts.join('; ') }));
}

export async function contacts(req: Request, res: Response) {
  ok(res, await contactList(auth(req)));
}

