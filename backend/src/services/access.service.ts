import { AuthContext, hasPermission } from '../middleware/auth';
import { query, queryOne } from '../database/pool';
import { forbidden, notFound } from '../utils/errors';

/**
 * Central object-level authorization (SEC-008 .. SEC-012, DBR-013).
 * Every endpoint that takes a student id must go through assertStudentAccess.
 */

export function isSchoolWide(ctx: AuthContext): boolean {
  return ctx.roles.includes('super_admin') || hasPermission(ctx, 'students.view_all');
}

export async function currentYearId(schoolId: number): Promise<number | null> {
  const row = await queryOne<{ id: number }>(
    `SELECT id FROM academic_years WHERE school_id = ? ORDER BY is_current DESC, start_date DESC LIMIT 1`,
    [schoolId],
  );
  return row ? row.id : null;
}

/** Sections a teacher is assigned to (any subject, or as class teacher). */
export async function teacherSectionIds(teacherId: number): Promise<number[]> {
  const rows = await query<{ class_section_id: number }>(
    `SELECT DISTINCT class_section_id FROM teacher_assignments WHERE teacher_id = ?`,
    [teacherId],
  );
  return rows.map((r) => r.class_section_id);
}

export async function parentStudentIds(parentId: number): Promise<number[]> {
  const rows = await query<{ student_id: number }>(`SELECT student_id FROM student_guardians WHERE parent_id = ?`, [parentId]);
  return rows.map((r) => r.student_id);
}

export type StudentRelation = 'admin' | 'teacher' | 'parent' | 'self';

/**
 * Throws 404 when the student is outside the caller's school (no existence leak),
 * 403 when inside the school but not related to the caller.
 */
export async function assertStudentAccess(ctx: AuthContext, studentId: number): Promise<{ schoolId: number; relation: StudentRelation }> {
  const student = await queryOne<{ id: number; school_id: number }>(`SELECT id, school_id FROM students WHERE id = ?`, [studentId]);
  if (!student) throw notFound('Student');
  if (!ctx.roles.includes('super_admin') && student.school_id !== ctx.schoolId) throw notFound('Student');
  if (isSchoolWide(ctx)) return { schoolId: student.school_id, relation: 'admin' };

  if (ctx.studentId && ctx.studentId === studentId) return { schoolId: student.school_id, relation: 'self' };

  if (ctx.parentId) {
    const link = await queryOne(`SELECT id FROM student_guardians WHERE parent_id = ? AND student_id = ?`, [ctx.parentId, studentId]);
    if (link) return { schoolId: student.school_id, relation: 'parent' };
  }
  if (ctx.teacherId) {
    const enrolled = await queryOne(
      `SELECT e.id FROM student_enrollments e
        JOIN teacher_assignments ta ON ta.class_section_id = e.class_section_id
       WHERE e.student_id = ? AND ta.teacher_id = ? AND e.status = 'active' LIMIT 1`,
      [studentId, ctx.teacherId],
    );
    if (enrolled) return { schoolId: student.school_id, relation: 'teacher' };
  }
  throw forbidden('You are not authorized to view this student');
}

/** Teacher may act on a section only if assigned (school-wide staff always may within the school). */
export async function assertSectionAccess(ctx: AuthContext, sectionId: number): Promise<{ schoolId: number }> {
  const section = await queryOne<{ id: number; school_id: number }>(
    `SELECT cs.id, c.school_id FROM class_sections cs JOIN classes c ON c.id = cs.class_id WHERE cs.id = ?`,
    [sectionId],
  );
  if (!section) throw notFound('Class section');
  if (!ctx.roles.includes('super_admin') && section.school_id !== ctx.schoolId) throw notFound('Class section');
  if (isSchoolWide(ctx) || ctx.roles.includes('school_admin')) return { schoolId: section.school_id };
  if (ctx.teacherId) {
    const ok = await queryOne(`SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class_section_id = ? LIMIT 1`, [ctx.teacherId, sectionId]);
    if (ok) return { schoolId: section.school_id };
  }
  throw forbidden('You are not assigned to this class');
}

/** Fine-grained flags for development records (FR-126/FR-133, SEC-012). */
export function behaviorVisibilityFilter(ctx: AuthContext, relation: StudentRelation): string[] {
  if (relation === 'parent' || relation === 'self') return ['parent_visible'];
  if (hasPermission(ctx, 'development.view_restricted')) return ['parent_visible', 'staff_only', 'counselor_only'];
  return ['parent_visible', 'staff_only'];
}
