import { Request, Response } from 'express';
import { query, queryOne } from '../database/pool';
import { AuthContext, auth, hasPermission, schoolScope } from '../middleware/auth';
import { assertStudentAccess, currentYearId, parentStudentIds } from '../services/access.service';
import {
  attendanceSummary, findStudent, studentAchievements, studentFeedback, studentGrades, studentHomework, studentPortfolio, studentProgress,
} from '../repositories/student.repository';
import { parentChildren, teacherClasses } from './people.controller';
import { mapEvent } from './communication.controller';
import { recommendationsFor } from './ai.controller';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { idParam, ok, optionalInt } from '../utils/http';
import { isoFromSql, toSqlDate } from '../utils/dates';

async function unreadMessages(userId: number) {
  const row = await queryOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM conversation_participants me JOIN messages m ON m.conversation_id = me.conversation_id
      WHERE me.user_id = ? AND m.sender_id <> ? AND (me.last_read_at IS NULL OR m.created_at > me.last_read_at)`,
    [userId, userId],
  );
  return Number(row ? row.n : 0);
}

async function recentAnnouncements(schoolId: number, userId: number, limit = 5) {
  const rows = await query(
    `SELECT DISTINCT a.id, a.title, a.body, a.audience, a.published_at, CONCAT(u.first_name, ' ', u.last_name) AS author_name
       FROM announcements a JOIN users u ON u.id = a.created_by
       LEFT JOIN announcement_recipients ar ON ar.announcement_id = a.id AND ar.user_id = ?
      WHERE a.school_id = ? AND a.published_at <= UTC_TIMESTAMP() AND (a.audience = 'school' OR ar.user_id IS NOT NULL)
      ORDER BY a.published_at DESC LIMIT ?`,
    [userId, schoolId, limit],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, body: r.body, audience: r.audience, label: null, authorName: r.author_name, publishedAt: isoFromSql(r.published_at) }));
}

async function upcomingEvents(schoolId: number, limit = 5) {
  const rows = await query(
    `SELECT id, title, description, event_type, start_at, end_at, location FROM school_events
      WHERE school_id = ? AND start_at >= UTC_DATE() ORDER BY start_at LIMIT ?`, [schoolId, limit],
  );
  return rows.map(mapEvent);
}

/** FR-251..FR-261. */
export async function adminDashboard(req: Request, res: Response) {
  const ctx = auth(req);
  if (!hasPermission(ctx, 'students.view_all') && !hasPermission(ctx, 'school.manage')) throw forbidden();
  const schoolId = schoolScope(req);
  const yearId = await currentYearId(schoolId);
  const totals = await queryOne(
    `SELECT (SELECT COUNT(*) FROM students WHERE school_id = ? AND status = 'active') AS students,
            (SELECT COUNT(*) FROM parents WHERE school_id = ?) AS parents,
            (SELECT COUNT(*) FROM teachers WHERE school_id = ? AND employment_status = 'active') AS teachers,
            (SELECT COUNT(*) FROM classes WHERE school_id = ? AND academic_year_id = ?) AS classes,
            (SELECT COUNT(*) FROM class_sections cs JOIN classes c ON c.id = cs.class_id WHERE c.school_id = ? AND c.academic_year_id = ?) AS sections`,
    [schoolId, schoolId, schoolId, schoolId, yearId, schoolId, yearId],
  );
  const today = toSqlDate();
  const todayRows = await query<{ status: string; n: number }>(
    `SELECT status, COUNT(*) AS n FROM attendance_records WHERE school_id = ? AND attendance_date = ? AND session_key = 'DAY' GROUP BY status`, [schoolId, today],
  );
  const count = (s: string) => Number((todayRows.find((r) => r.status === s) || { n: 0 }).n);
  const recorded = todayRows.reduce((s, r) => s + Number(r.n), 0);
  const trend = await query<{ d: string; total: number; attended: number }>(
    `SELECT attendance_date AS d, COUNT(*) AS total, SUM(CASE WHEN status IN ('present','late','early_departure') THEN 1 ELSE 0 END) AS attended
       FROM attendance_records WHERE school_id = ? AND session_key = 'DAY' AND attendance_date >= DATE_SUB(UTC_DATE(), INTERVAL 30 DAY)
      GROUP BY attendance_date ORDER BY attendance_date DESC LIMIT 14`, [schoolId],
  );
  const perf = await query(
    `SELECT sub.name AS subject_name, ROUND(AVG(er.percentage), 2) AS average
       FROM examination_results er JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN examinations x ON x.id = es.examination_id JOIN subjects sub ON sub.id = es.subject_id
      WHERE x.school_id = ? AND x.academic_year_id = ? AND er.percentage IS NOT NULL GROUP BY sub.name ORDER BY sub.name`, [schoolId, yearId],
  );
  const exams = await queryOne(
    `SELECT COUNT(*) AS total, SUM(status = 'published') AS published, SUM(status = 'pending_approval') AS pending
       FROM examinations WHERE school_id = ? AND academic_year_id = ?`, [schoolId, yearId],
  );
  const activity = await query(
    `SELECT l.id, l.activity, l.created_at, CONCAT(u.first_name, ' ', u.last_name) AS user_name
       FROM user_activity_logs l JOIN users u ON u.id = l.user_id WHERE l.school_id = ? AND l.success = 1 ORDER BY l.id DESC LIMIT 10`, [schoolId],
  );
  ok(res, {
    totals: {
      students: Number(totals!.students), parents: Number(totals!.parents), teachers: Number(totals!.teachers),
      classes: Number(totals!.classes), sections: Number(totals!.sections),
    },
    attendanceToday: {
      recorded, present: count('present'), absent: count('absent'), late: count('late'),
      rate: recorded ? Math.round(((count('present') + count('late') + count('early_departure')) / recorded) * 10000) / 100 : null,
    },
    attendanceTrend: trend.reverse().map((t) => ({ date: t.d, rate: Math.round((Number(t.attended) / Number(t.total)) * 10000) / 100 })),
    performanceBySubject: perf.map((p) => ({ subjectName: p.subject_name, average: Number(p.average) })),
    examStats: { total: Number(exams ? exams.total : 0), published: Number(exams && exams.published || 0), pendingApproval: Number(exams && exams.pending || 0) },
    recentActivity: activity.map((a) => ({ id: a.id, userName: a.user_name, activity: a.activity, createdAt: isoFromSql(a.created_at) })),
    announcements: await recentAnnouncements(schoolId, ctx.userId),
  });
}

/** FR-231..FR-240. */
async function buildTeacherDashboard(ctx: AuthContext, teacherId: number) {
  const teacher = await queryOne(
    `SELECT t.id, t.employee_no, t.school_id, CONCAT(u.first_name, ' ', u.last_name) AS name, u.id AS user_id
       FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.id = ?`, [teacherId],
  );
  if (!teacher || (!ctx.roles.includes('super_admin') && teacher.school_id !== ctx.schoolId)) throw notFound('Teacher');
  const classes = await teacherClasses(teacherId);
  const sectionIds = Array.from(new Set(classes.map((c) => c.classSectionId)));
  const labels = new Map(classes.map((c) => [c.classSectionId, c.label]));
  const today = toSqlDate();
  const att = sectionIds.length ? await query<{ class_section_id: number; status: string; n: number }>(
    `SELECT class_section_id, status, COUNT(*) AS n FROM attendance_records
      WHERE class_section_id IN (?) AND attendance_date = ? AND session_key = 'DAY' GROUP BY class_section_id, status`, [sectionIds, today],
  ) : [];
  const homework = await query(
    `SELECT h.id, h.title, h.due_at, h.class_section_id, COUNT(ha.id) AS assigned,
            SUM(CASE WHEN ha.status IN ('submitted','late','graded') THEN 1 ELSE 0 END) AS submitted,
            SUM(CASE WHEN ha.status = 'graded' THEN 1 ELSE 0 END) AS graded
       FROM homework h LEFT JOIN homework_assignments ha ON ha.homework_id = h.id
      WHERE h.teacher_id = ? GROUP BY h.id, h.title, h.due_at, h.class_section_id ORDER BY h.due_at DESC LIMIT 8`, [teacherId],
  );
  const exams = sectionIds.length ? await query(
    `SELECT es.id, x.name, sub.name AS subject_name, es.class_section_id, es.exam_date
       FROM examination_schedules es JOIN examinations x ON x.id = es.examination_id JOIN subjects sub ON sub.id = es.subject_id
      WHERE es.class_section_id IN (?) AND es.exam_date >= UTC_DATE() ORDER BY es.exam_date LIMIT 8`, [sectionIds],
  ) : [];
  // FR-240: verified-data rules (not AI) that flag students for attention.
  const support: { studentId: number; name: string; label: string; average: number | null; attendanceRate: number | null; reasons: string[] }[] = [];
  if (sectionIds.length) {
    const rows = await query(
      `SELECT s.id, CONCAT(s.first_name, ' ', s.last_name) AS name, e.class_section_id,
              (SELECT AVG(er.percentage) FROM examination_results er WHERE er.student_id = s.id AND er.percentage IS NOT NULL) AS avg_pct,
              (SELECT COUNT(*) FROM attendance_records a WHERE a.student_id = s.id AND a.session_key = 'DAY') AS att_total,
              (SELECT COUNT(*) FROM attendance_records a WHERE a.student_id = s.id AND a.session_key = 'DAY' AND a.status IN ('present','late','early_departure')) AS att_ok,
              (SELECT COUNT(*) FROM homework_assignments ha JOIN homework h ON h.id = ha.homework_id
                WHERE ha.student_id = s.id AND ha.status = 'assigned' AND h.due_at < UTC_TIMESTAMP()) AS missing_hw
         FROM student_enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.class_section_id IN (?) AND e.status = 'active'`, [sectionIds],
    );
    for (const r of rows) {
      const average = r.avg_pct === null ? null : Math.round(Number(r.avg_pct) * 100) / 100;
      const attendanceRate = Number(r.att_total) ? Math.round((Number(r.att_ok) / Number(r.att_total)) * 10000) / 100 : null;
      const reasons: string[] = [];
      if (average !== null && average < 50) reasons.push(`Exam average ${average}%`);
      if (attendanceRate !== null && attendanceRate < 85) reasons.push(`Attendance ${attendanceRate}%`);
      if (Number(r.missing_hw) >= 2) reasons.push(`${r.missing_hw} overdue homework`);
      if (reasons.length) support.push({ studentId: r.id, name: r.name, label: labels.get(r.class_section_id) || '', average, attendanceRate, reasons });
    }
  }
  const pendingMeetings = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM parent_meetings WHERE teacher_id = ? AND status = 'requested'`, [teacherId]);
  const pendingExplanations = sectionIds.length ? await queryOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM attendance_explanations ex JOIN attendance_records a ON a.id = ex.attendance_record_id
      WHERE ex.status = 'pending' AND a.class_section_id IN (?)`, [sectionIds],
  ) : null;
  return {
    teacher: { id: teacher.id, name: teacher.name, employeeNo: teacher.employee_no },
    classes,
    attendanceToday: sectionIds.map((id) => {
      const rows = att.filter((a) => a.class_section_id === id);
      const total = classes.find((c) => c.classSectionId === id)!.studentCount;
      const n = (s: string) => Number((rows.find((r) => r.status === s) || { n: 0 }).n);
      return { classSectionId: id, label: labels.get(id)!, recorded: rows.length > 0, present: n('present') + n('late'), absent: n('absent'), total };
    }),
    homeworkStats: homework.map((h) => ({
      homeworkId: h.id, title: h.title, label: labels.get(h.class_section_id) || '', dueAt: isoFromSql(h.due_at),
      assigned: Number(h.assigned), submitted: Number(h.submitted || 0), graded: Number(h.graded || 0),
    })),
    upcomingExams: exams.map((e) => ({ scheduleId: e.id, examinationName: e.name, subjectName: e.subject_name, label: labels.get(e.class_section_id) || '', examDate: e.exam_date })),
    studentsNeedingSupport: support.slice(0, 15),
    unreadMessages: await unreadMessages(teacher.user_id),
    pendingMeetings: Number(pendingMeetings ? pendingMeetings.n : 0),
    pendingExplanations: Number(pendingExplanations ? pendingExplanations.n : 0),
  };
}

export async function teacherDashboard(req: Request, res: Response) {
  const ctx = auth(req);
  if (!ctx.teacherId) throw forbidden('No teacher profile is linked to this account');
  ok(res, await buildTeacherDashboard(ctx, ctx.teacherId));
}

export async function teacherDashboardById(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  if (ctx.teacherId !== id && !hasPermission(ctx, 'teachers.manage') && !hasPermission(ctx, 'students.view_all')) throw forbidden();
  ok(res, await buildTeacherDashboard(ctx, id));
}

/** FR-217..FR-230. */
async function buildParentDashboard(ctx: AuthContext, parentId: number, requestedStudentId?: number) {
  const parent = await queryOne(
    `SELECT p.id, p.user_id, p.school_id, u.first_name, u.last_name, u.email FROM parents p JOIN users u ON u.id = p.user_id WHERE p.id = ?`, [parentId],
  );
  if (!parent || (!ctx.roles.includes('super_admin') && parent.school_id !== ctx.schoolId)) throw notFound('Parent');
  const children = await parentChildren(parentId);
  if (!children.length) throw badRequest('No children are linked to this account yet. Please contact the school.');
  const ids = await parentStudentIds(parentId);
  const studentId = requestedStudentId || children[0].studentId;
  if (!ids.includes(studentId)) throw forbidden();
  const student = await findStudent(studentId);
  const homework = await studentHomework(studentId);
  const progress = await studentProgress(studentId, true);
  const notifications = await query(
    `SELECT id, category, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 8`, [parent.user_id],
  );
  return {
    parent: { id: parent.id, name: `${parent.first_name} ${parent.last_name}`, email: parent.email },
    children,
    selectedStudentId: studentId,
    student: { id: student!.id, name: `${student!.firstName} ${student!.lastName}`, studentNo: student!.studentNo, className: student!.className, sectionName: student!.sectionName },
    progress: { overallAverage: progress.overallAverage, subjects: progress.subjects.map((s) => ({ subjectId: s.subjectId, subjectName: s.subjectName, average: s.average })) },
    attendance: await attendanceSummary(studentId),
    homework: {
      pending: homework.filter((h) => h.status === 'assigned' && !h.isOverdue).length,
      submitted: homework.filter((h) => h.status === 'submitted' || h.status === 'late').length,
      overdue: homework.filter((h) => h.isOverdue).length,
      graded: homework.filter((h) => h.status === 'graded').length,
      upcoming: homework.filter((h) => h.status === 'assigned').sort((a, b) => a.dueAt.localeCompare(b.dueAt)).slice(0, 5),
    },
    recentResults: (await studentGrades(studentId, true)).slice(0, 8),
    feedback: await studentFeedback(studentId, true, 5),
    achievements: await studentAchievements(studentId, true, 5),
    portfolioUpdates: (await studentPortfolio(studentId, true)).slice(0, 4),
    upcomingEvents: await upcomingEvents(parent.school_id),
    unreadMessages: await unreadMessages(parent.user_id),
    notifications: notifications.map((n) => ({ id: n.id, category: n.category, title: n.title, body: n.body, link: n.link, readAt: isoFromSql(n.read_at), createdAt: isoFromSql(n.created_at) })),
    recommendations: await recommendationsFor(studentId, 'parent'),
  };
}

export async function parentDashboard(req: Request, res: Response) {
  const ctx = auth(req);
  if (!ctx.parentId) throw forbidden('No parent profile is linked to this account');
  ok(res, await buildParentDashboard(ctx, ctx.parentId, optionalInt(req.query.studentId)));
}

export async function parentDashboardById(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  if (ctx.parentId !== id && !hasPermission(ctx, 'parents.manage')) throw forbidden();
  ok(res, await buildParentDashboard(ctx, id, optionalInt(req.query.studentId)));
}

/** FR-241..FR-250. */
export async function studentDashboard(req: Request, res: Response) {
  const ctx = auth(req);
  if (!ctx.studentId) throw forbidden('No student profile is linked to this account');
  const studentId = ctx.studentId;
  await assertStudentAccess(ctx, studentId);
  const student = await findStudent(studentId);
  const progress = await studentProgress(studentId, true);
  const timetable = student && student.classSectionId ? await query(
    `SELECT IFNULL(sub.name, 'Class teacher') AS subject_name, CONCAT(u.first_name, ' ', u.last_name) AS teacher_name
       FROM teacher_assignments ta JOIN teachers t ON t.id = ta.teacher_id JOIN users u ON u.id = t.user_id
       LEFT JOIN subjects sub ON sub.id = ta.subject_id WHERE ta.class_section_id = ? ORDER BY sub.name`, [student.classSectionId],
  ) : [];
  ok(res, {
    student: { id: student!.id, name: `${student!.firstName} ${student!.lastName}`, studentNo: student!.studentNo, className: student!.className, sectionName: student!.sectionName },
    progress: { overallAverage: progress.overallAverage, subjects: progress.subjects.map((s) => ({ subjectId: s.subjectId, subjectName: s.subjectName, average: s.average })) },
    attendance: await attendanceSummary(studentId),
    homework: (await studentHomework(studentId)).filter((h) => h.status === 'assigned').sort((a, b) => a.dueAt.localeCompare(b.dueAt)),
    recentResults: (await studentGrades(studentId, true)).slice(0, 8),
    achievements: await studentAchievements(studentId, true, 5),
    timetable: timetable.map((t) => ({ subjectName: t.subject_name, teacherName: t.teacher_name })),
    recommendations: await recommendationsFor(studentId, 'self'),
  });
}
