import { query, queryOne, Executor, getPool } from '../database/pool';
import { summarize, AttendanceSummary } from '../utils/attendance';
import { isoFromSql } from '../utils/dates';

export const STUDENT_SELECT = `
  SELECT s.id, s.student_no, s.first_name, s.last_name, s.date_of_birth, s.gender, s.admission_date, s.status, s.photo_file_id,
         e.class_section_id, c.name AS class_name, cs.name AS section_name
    FROM students s
    LEFT JOIN student_enrollments e ON e.student_id = s.id AND e.status = 'active'
    LEFT JOIN class_sections cs ON cs.id = e.class_section_id
    LEFT JOIN classes c ON c.id = cs.class_id`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapStudent(r: any) {
  return {
    id: r.id,
    studentNo: r.student_no,
    firstName: r.first_name,
    lastName: r.last_name,
    dateOfBirth: r.date_of_birth,
    gender: r.gender,
    admissionDate: r.admission_date,
    status: r.status,
    classSectionId: r.class_section_id || null,
    className: r.class_name || null,
    sectionName: r.section_name || null,
    photoFileId: r.photo_file_id || null,
  };
}

export async function findStudent(id: number) {
  const row = await queryOne(`${STUDENT_SELECT} WHERE s.id = ?`, [id]);
  return row ? mapStudent(row) : null;
}

export async function attendanceSummary(studentId: number, from?: string, to?: string, ex: Executor = getPool()): Promise<AttendanceSummary> {
  const params: unknown[] = [studentId];
  let where = 'student_id = ?';
  if (from) { where += ' AND attendance_date >= ?'; params.push(from); }
  if (to) { where += ' AND attendance_date <= ?'; params.push(to); }
  const rows = await query<{ status: string; count: number }>(
    `SELECT status, COUNT(*) AS count FROM attendance_records WHERE ${where} AND session_key = 'DAY' GROUP BY status`, params, ex,
  );
  return summarize(rows.map((r) => ({ status: r.status, count: Number(r.count) })));
}

/**
 * Exam results visible to the caller. Parents/students only see published examinations
 * (FR-119, FR-121).
 */
export async function studentGrades(studentId: number, publishedOnly: boolean) {
  const rows = await query(
    `SELECT er.id, x.name AS examination_name, x.exam_type, sub.name AS subject_name, er.marks, es.max_marks,
            er.percentage, er.grade, er.is_absent, es.exam_date
       FROM examination_results er
       JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN examinations x ON x.id = es.examination_id
       JOIN subjects sub ON sub.id = es.subject_id
      WHERE er.student_id = ? ${publishedOnly ? "AND x.status = 'published'" : ''}
      ORDER BY es.exam_date DESC, sub.name`,
    [studentId],
  );
  return rows.map((r) => ({
    resultId: r.id,
    examinationName: r.examination_name,
    examType: r.exam_type,
    subjectName: r.subject_name,
    marks: r.marks,
    maxMarks: r.max_marks,
    percentage: r.percentage,
    grade: r.grade,
    isAbsent: !!r.is_absent,
    examDate: r.exam_date,
  }));
}

/** Progress per subject combining exam results and graded homework percentages. */
export async function studentProgress(studentId: number, publishedOnly: boolean) {
  const exams = await query(
    `SELECT sub.id AS subject_id, sub.name AS subject_name, x.name AS label, es.exam_date AS d, er.percentage AS pct
       FROM examination_results er
       JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN examinations x ON x.id = es.examination_id
       JOIN subjects sub ON sub.id = es.subject_id
      WHERE er.student_id = ? AND er.percentage IS NOT NULL ${publishedOnly ? "AND x.status = 'published'" : ''}`,
    [studentId],
  );
  const homework = await query(
    `SELECT sub.id AS subject_id, sub.name AS subject_name, h.title AS label, DATE(h.due_at) AS d,
            ROUND(hs.marks / h.max_marks * 100, 2) AS pct
       FROM homework_submissions hs
       JOIN homework_assignments ha ON ha.id = hs.homework_assignment_id
       JOIN homework h ON h.id = ha.homework_id
       JOIN subjects sub ON sub.id = h.subject_id
      WHERE ha.student_id = ? AND hs.marks IS NOT NULL AND h.max_marks > 0`,
    [studentId],
  );
  const bySubject = new Map<number, { subjectId: number; subjectName: string; results: { label: string; date: string; percentage: number; source: string }[] }>();
  for (const [rows, source] of [[exams, 'exam'], [homework, 'homework']] as const) {
    for (const r of rows) {
      if (!bySubject.has(r.subject_id)) bySubject.set(r.subject_id, { subjectId: r.subject_id, subjectName: r.subject_name, results: [] });
      bySubject.get(r.subject_id)!.results.push({ label: r.label, date: r.d, percentage: Number(r.pct), source });
    }
  }
  const subjects = Array.from(bySubject.values()).map((s) => {
    s.results.sort((a, b) => a.date.localeCompare(b.date));
    const examResults = s.results.filter((r) => r.source === 'exam');
    // Exams dominate the average when present; homework fills in otherwise.
    const basis = examResults.length ? examResults : s.results;
    const average = Math.round((basis.reduce((sum, r) => sum + r.percentage, 0) / basis.length) * 100) / 100;
    return { ...s, average };
  }).sort((a, b) => a.subjectName.localeCompare(b.subjectName));
  const overallAverage = subjects.length
    ? Math.round((subjects.reduce((sum, s) => sum + s.average, 0) / subjects.length) * 100) / 100
    : null;
  return { overallAverage, subjects };
}

export async function studentHomework(studentId: number) {
  const rows = await query(
    `SELECT h.id, h.title, sub.name AS subject_name, h.due_at, ha.status, h.max_marks,
            hs.marks, hs.feedback, hs.submitted_at
       FROM homework_assignments ha
       JOIN homework h ON h.id = ha.homework_id
       JOIN subjects sub ON sub.id = h.subject_id
       LEFT JOIN homework_submissions hs ON hs.homework_assignment_id = ha.id
      WHERE ha.student_id = ?
      ORDER BY h.due_at DESC`,
    [studentId],
  );
  const now = Date.now();
  return rows.map((r) => {
    const dueIso = isoFromSql(r.due_at)!;
    return {
      homeworkId: r.id,
      title: r.title,
      subjectName: r.subject_name,
      dueAt: dueIso,
      status: r.status,
      isOverdue: r.status === 'assigned' && new Date(dueIso).getTime() < now, // FR-097
      marks: r.marks,
      maxMarks: r.max_marks,
      feedback: r.feedback,
      submittedAt: isoFromSql(r.submitted_at),
    };
  });
}

export async function studentPortfolio(studentId: number, publishedOnly: boolean) {
  const items = await query(
    `SELECT pi.id, pi.title, pi.item_type, pi.description, pi.status, sub.name AS subject_name, pi.created_at, pi.subject_id,
            f.id AS file_id, f.original_name, f.mime_type, f.size_bytes, CONCAT(u.first_name, ' ', u.last_name) AS submitted_by
       FROM portfolio_items pi
       JOIN portfolios p ON p.id = pi.portfolio_id
       LEFT JOIN subjects sub ON sub.id = pi.subject_id
       LEFT JOIN file_metadata f ON f.id = pi.file_id AND f.deleted_at IS NULL
       LEFT JOIN users u ON u.id = pi.submitted_by
      WHERE p.student_id = ? ${publishedOnly ? "AND pi.status = 'published'" : ''}
      ORDER BY pi.created_at DESC`,
    [studentId],
  );
  if (!items.length) return [];
  const comments = await query(
    `SELECT pc.id, pc.portfolio_item_id, pc.comment, pc.created_at, CONCAT(u.first_name, ' ', u.last_name) AS author
       FROM portfolio_comments pc JOIN users u ON u.id = pc.user_id
      WHERE pc.portfolio_item_id IN (?) ORDER BY pc.created_at`,
    [items.map((i) => i.id)],
  );
  return items.map((i) => ({
    id: i.id,
    title: i.title,
    itemType: i.item_type,
    description: i.description,
    status: i.status,
    subjectName: i.subject_name,
    subjectId: i.subject_id,
    file: i.file_id ? { id: i.file_id, originalName: i.original_name, mimeType: i.mime_type, sizeBytes: Number(i.size_bytes) } : null,
    submittedBy: i.submitted_by || null,
    createdAt: isoFromSql(i.created_at),
    comments: comments.filter((c) => c.portfolio_item_id === i.id).map((c) => ({
      id: c.id, author: c.author, comment: c.comment, createdAt: isoFromSql(c.created_at),
    })),
  }));
}

export async function studentFeedback(studentId: number, parentVisibleOnly: boolean, limit = 10) {
  const rows = await query(
    `SELECT o.id, o.observation, o.created_at, sub.name AS subject_name, CONCAT(u.first_name, ' ', u.last_name) AS teacher_name
       FROM teacher_observations o
       LEFT JOIN subjects sub ON sub.id = o.subject_id
       LEFT JOIN users u ON u.id = o.recorded_by
      WHERE o.student_id = ? AND o.observation_type = 'feedback' ${parentVisibleOnly ? 'AND o.is_parent_visible = 1' : ''}
      ORDER BY o.created_at DESC LIMIT ?`,
    [studentId, limit],
  );
  return rows.map((r) => ({ id: r.id, text: r.observation, teacherName: r.teacher_name, subjectName: r.subject_name, createdAt: isoFromSql(r.created_at) }));
}

export async function studentAchievements(studentId: number, parentVisibleOnly: boolean, limit = 10) {
  const rows = await query(
    `SELECT id, title, achievement_date, category FROM student_achievements
      WHERE student_id = ? ${parentVisibleOnly ? 'AND is_parent_visible = 1' : ''} ORDER BY achievement_date DESC LIMIT ?`,
    [studentId, limit],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, date: r.achievement_date, category: r.category }));
}
