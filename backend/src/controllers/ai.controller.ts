import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { AuthContext, auth, hasPermission } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess } from '../services/access.service';
import { audit } from '../services/audit.service';
import { callAi } from '../services/ai.client';
import { guardianUserIds, notify } from '../services/notification.service';
import { attendanceSummary } from '../repositories/student.repository';
import { camelize, slopePer30Days } from '../utils/case';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok } from '../utils/http';
import { isoFromSql } from '../utils/dates';

interface AiStudentAnalysis {
  advisory: boolean;
  model_version: string;
  risk: { level: string; probability: number | null; confidence: number | null; factors: unknown[] };
  overall: { predicted_next?: unknown };
  subjects: { subject_id: number; subject_name: string; predicted_next?: unknown; trend: string }[];
  recommendations: { subject_id?: number | null; category: string; priority: string; text: string; rationale: string }[];
  [key: string]: unknown;
}

function requireStaffAi(ctx: AuthContext) {
  if (!hasPermission(ctx, 'ai.view')) throw forbidden('AI analytics are available to authorized staff only');
}

/** Assembles the minimum data the model needs (data minimisation, section 9.4). No names or demographics are sent. */
async function studentPayload(studentId: number) {
  const exams = await query(
    `SELECT es.subject_id, sub.name AS subject_name, es.exam_date AS d, er.percentage AS pct
       FROM examination_results er JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN subjects sub ON sub.id = es.subject_id
      WHERE er.student_id = ? AND er.percentage IS NOT NULL ORDER BY es.exam_date`,
    [studentId],
  );
  const assessments = await query(
    `SELECT a.subject_id, sub.name AS subject_name, a.assessment_date AS d, ROUND(ar.marks / a.max_marks * 100, 2) AS pct
       FROM assessment_results ar JOIN assessments a ON a.id = ar.assessment_id JOIN subjects sub ON sub.id = a.subject_id
      WHERE ar.student_id = ? AND ar.marks IS NOT NULL ORDER BY a.assessment_date`,
    [studentId],
  );
  const att = await attendanceSummary(studentId);
  const recent = await query(
    `SELECT attendance_date AS date, status FROM attendance_records WHERE student_id = ? AND session_key = 'DAY' ORDER BY attendance_date DESC LIMIT 30`,
    [studentId],
  );
  const hw = await queryOne(
    `SELECT COUNT(*) AS assigned,
            SUM(CASE WHEN ha.status IN ('submitted','late','graded') THEN 1 ELSE 0 END) AS submitted,
            SUM(CASE WHEN ha.status = 'late' OR hs.is_late = 1 THEN 1 ELSE 0 END) AS late,
            SUM(CASE WHEN ha.status = 'assigned' AND h.due_at < UTC_TIMESTAMP() THEN 1 ELSE 0 END) AS missing,
            AVG(CASE WHEN hs.marks IS NOT NULL AND h.max_marks > 0 THEN hs.marks / h.max_marks * 100 END) AS avg_pct
       FROM homework_assignments ha JOIN homework h ON h.id = ha.homework_id
       LEFT JOIN homework_submissions hs ON hs.homework_assignment_id = ha.id
      WHERE ha.student_id = ? AND (h.due_at < UTC_TIMESTAMP() OR ha.status <> 'assigned')`,
    [studentId],
  );
  const obs = await queryOne(
    `SELECT SUM(CASE WHEN category IN ('positive','participation','leadership','cooperation','communication','extracurricular') THEN 1 ELSE 0 END) AS positive,
            SUM(CASE WHEN category = 'discipline' THEN 1 ELSE 0 END) AS concerns
       FROM behavior_records WHERE student_id = ?`,
    [studentId],
  );
  const toNum = (v: unknown) => Number(v || 0);
  return {
    student_id: studentId,
    assessments: [...exams, ...assessments].map((r) => ({ subject_id: r.subject_id, subject_name: r.subject_name, date: r.d, percentage: Number(r.pct) })),
    attendance: {
      total: att.total, present: att.present, absent: att.absent, late: att.late, excused: att.excused,
      sick_leave: att.sickLeave, early_departure: att.earlyDeparture,
      recent: recent.reverse().map((r) => ({ date: r.date, status: r.status })),
    },
    homework: {
      assigned: toNum(hw && hw.assigned), submitted: toNum(hw && hw.submitted), late: toNum(hw && hw.late),
      missing: toNum(hw && hw.missing), average_percentage: hw && hw.avg_pct !== null ? Math.round(Number(hw.avg_pct) * 100) / 100 : null,
    },
    observations: { positive: toNum(obs && obs.positive), concerns: toNum(obs && obs.concerns) },
  };
}

/** Runs the analysis and stores it in prediction history (FR-185/FR-186). */
async function analyze(ctx: AuthContext, studentId: number, schoolId: number) {
  const result = await callAi<AiStudentAnalysis>('POST', '/v1/analyze/student', await studentPayload(studentId));
  const saved = await execute(
    `INSERT INTO ai_predictions (school_id, student_id, prediction_type, model_version, result_json, confidence, requested_by) VALUES (?,?,?,?,?,?,?)`,
    [schoolId, studentId, 'student_analysis', result.model_version, JSON.stringify(result),
      result.risk && typeof result.risk.confidence === 'number' ? result.risk.confidence : null, ctx.userId],
  );
  return { predictionId: saved.insertId, result };
}

export async function studentAnalysis(req: Request, res: Response) {
  const ctx = auth(req);
  requireStaffAi(ctx);
  const studentId = idParam(req, 'studentId');
  const { schoolId, relation } = await assertStudentAccess(ctx, studentId);
  if (relation === 'parent' || relation === 'self') throw forbidden();
  const { predictionId, result } = await analyze(ctx, studentId, schoolId);
  ok(res, { predictionId, isEstimate: true, ...camelize<Record<string, unknown>>(result) });
}

export async function learningRisks(req: Request, res: Response) {
  const ctx = auth(req);
  requireStaffAi(ctx);
  const studentId = idParam(req, 'studentId');
  const { schoolId } = await assertStudentAccess(ctx, studentId);
  const { result } = await analyze(ctx, studentId, schoolId);
  ok(res, { advisory: true, isEstimate: true, modelVersion: result.model_version, ...camelize<Record<string, unknown>>(result.risk) });
}

export const predictSchema = z.object({ studentId: z.number().int().positive() });

export async function predictPerformance(req: Request, res: Response) {
  const ctx = auth(req);
  requireStaffAi(ctx);
  const { studentId } = req.body as z.infer<typeof predictSchema>;
  const { schoolId } = await assertStudentAccess(ctx, studentId);
  const { result } = await analyze(ctx, studentId, schoolId);
  ok(res, camelize({
    advisory: true, is_estimate: true, model_version: result.model_version,
    overall: { predicted_next: result.overall.predicted_next },
    subjects: result.subjects.map((s) => ({ subject_id: s.subject_id, subject_name: s.subject_name, trend: s.trend, predicted_next: s.predicted_next })),
    disclaimer: result.disclaimer,
  }));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapRecommendation(r: any) {
  return {
    id: r.id, studentId: r.student_id, subjectName: r.subject_name,
    text: r.status === 'overridden' && r.override_text ? r.override_text : r.recommendation,
    originalText: r.recommendation, rationale: r.rationale, source: r.source, status: r.status,
    visibleToParent: !!r.visible_to_parent, visibleToStudent: !!r.visible_to_student, reviewedBy: r.reviewed_by_name,
    reviewedAt: isoFromSql(r.reviewed_at), createdAt: isoFromSql(r.created_at),
  };
}

const RECOMMENDATION_SELECT = `
  SELECT lr.*, sub.name AS subject_name, CONCAT(u.first_name, ' ', u.last_name) AS reviewed_by_name
    FROM learning_recommendations lr
    LEFT JOIN subjects sub ON sub.id = lr.subject_id
    LEFT JOIN users u ON u.id = lr.reviewed_by`;

/** Role-filtered: families see only teacher-approved items flagged for them (FR-188/FR-250). */
export async function recommendationsFor(studentId: number, relation: string) {
  let filter = '';
  if (relation === 'parent') filter = "AND lr.status IN ('approved','overridden') AND lr.visible_to_parent = 1";
  else if (relation === 'self') filter = "AND lr.status IN ('approved','overridden') AND lr.visible_to_student = 1";
  const rows = await query(`${RECOMMENDATION_SELECT} WHERE lr.student_id = ? ${filter} ORDER BY lr.created_at DESC LIMIT 50`, [studentId]);
  return rows.map(mapRecommendation);
}

export async function listRecommendations(req: Request, res: Response) {
  const ctx = auth(req);
  const studentId = idParam(req, 'studentId');
  const { relation } = await assertStudentAccess(ctx, studentId);
  if ((relation === 'admin' || relation === 'teacher') && !hasPermission(ctx, 'ai.view')) throw forbidden();
  ok(res, await recommendationsFor(studentId, relation));
}

/** Creates pending_review recommendations from a fresh analysis (FR-182/FR-189). */
export async function generateRecommendations(req: Request, res: Response) {
  const ctx = auth(req);
  if (!hasPermission(ctx, 'ai.review')) throw forbidden();
  const studentId = idParam(req, 'studentId');
  const { schoolId, relation } = await assertStudentAccess(ctx, studentId);
  if (relation === 'parent' || relation === 'self') throw forbidden();
  const { predictionId, result } = await analyze(ctx, studentId, schoolId);
  const recs = result.recommendations || [];
  await transaction(async (conn) => {
    // Earlier unreviewed AI suggestions are superseded by the new analysis.
    await execute(`DELETE FROM learning_recommendations WHERE student_id = ? AND source = 'ai' AND status = 'pending_review'`, [studentId], conn);
    for (const r of recs) {
      await execute(
        `INSERT INTO learning_recommendations (school_id, student_id, prediction_id, subject_id, recommendation, rationale, source, status)
         VALUES (?,?,?,?,?,?,'ai','pending_review')`,
        [schoolId, studentId, predictionId, r.subject_id || null, r.text, `[${r.priority}] ${r.rationale}`], conn,
      );
    }
  });
  await audit(req, 'ai.recommendations_generated', 'student', studentId, { predictionId, count: recs.length, modelVersion: result.model_version });
  created(res, { predictionId, created: recs.length, recommendations: await recommendationsFor(studentId, 'teacher') });
}

export const reviewSchema = z.object({
  action: z.enum(['approve', 'override', 'reject']),
  overrideText: z.string().trim().min(1).max(5000).optional(),
  visibleToParent: z.boolean().optional(),
  visibleToStudent: z.boolean().optional(),
});

/** FR-189: teachers approve, override or reject before anything reaches families. */
export async function reviewRecommendation(req: Request, res: Response) {
  const ctx = auth(req);
  if (!hasPermission(ctx, 'ai.review')) throw forbidden();
  const id = idParam(req, 'recommendationId');
  const body = req.body as z.infer<typeof reviewSchema>;
  const rec = await queryOne(`SELECT id, student_id, school_id, status FROM learning_recommendations WHERE id = ?`, [id]);
  if (!rec) throw notFound('Recommendation');
  const { relation } = await assertStudentAccess(ctx, rec.student_id);
  if (relation === 'parent' || relation === 'self') throw forbidden();
  if (body.action === 'override' && !body.overrideText) throw badRequest('overrideText is required to override a recommendation');
  const status = body.action === 'approve' ? 'approved' : body.action === 'override' ? 'overridden' : 'rejected';
  const visibleToParent = status !== 'rejected' && !!body.visibleToParent;
  const visibleToStudent = status !== 'rejected' && !!body.visibleToStudent;
  await execute(
    `UPDATE learning_recommendations SET status = ?, override_text = ?, visible_to_parent = ?, visible_to_student = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP() WHERE id = ?`,
    [status, body.action === 'override' ? body.overrideText : null, visibleToParent ? 1 : 0, visibleToStudent ? 1 : 0, ctx.userId, id],
  );
  if (visibleToParent) {
    const student = await queryOne(`SELECT first_name FROM students WHERE id = ?`, [rec.student_id]);
    const guardians = await guardianUserIds(rec.student_id);
    await notify(guardians.map((userId) => ({
      userId, schoolId: rec.school_id, category: 'progress' as const,
      title: `New learning suggestion for ${student ? student.first_name : 'your child'}`, link: '/dashboard', dedupeKey: `rec:${id}`,
    })));
  }
  await audit(req, 'ai.recommendation_reviewed', 'learning_recommendation', id, { action: body.action, visibleToParent, visibleToStudent });
  ok(res, { ok: true, status });
}

/** FR-183: class-level analytics. */
export async function classAnalytics(req: Request, res: Response) {
  const ctx = auth(req);
  requireStaffAi(ctx);
  const sectionId = idParam(req, 'classSectionId');
  const { schoolId } = await assertSectionAccess(ctx, sectionId);
  const students = await query<{ id: number; first_name: string; last_name: string }>(
    `SELECT s.id, s.first_name, s.last_name FROM student_enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.class_section_id = ? AND e.status = 'active'`, [sectionId],
  );
  if (!students.length) return ok(res, { advisory: true, isEstimate: true, summary: { students: 0 }, clusters: [], outliers: [] });
  const ids = students.map((s) => s.id);
  const results = await query<{ student_id: number; d: string; pct: number }>(
    `SELECT er.student_id, es.exam_date AS d, er.percentage AS pct FROM examination_results er
       JOIN examination_schedules es ON es.id = er.examination_schedule_id WHERE er.student_id IN (?) AND er.percentage IS NOT NULL`, [ids],
  );
  const att = await query<{ student_id: number; total: number; attended: number }>(
    `SELECT student_id, COUNT(*) AS total, SUM(CASE WHEN status IN ('present','late','early_departure') THEN 1 ELSE 0 END) AS attended
       FROM attendance_records WHERE student_id IN (?) AND session_key = 'DAY' GROUP BY student_id`, [ids],
  );
  const hw = await query<{ student_id: number; total: number; done: number }>(
    `SELECT ha.student_id, COUNT(*) AS total, SUM(CASE WHEN ha.status IN ('submitted','late','graded') THEN 1 ELSE 0 END) AS done
       FROM homework_assignments ha JOIN homework h ON h.id = ha.homework_id
      WHERE ha.student_id IN (?) AND (h.due_at < UTC_TIMESTAMP() OR ha.status <> 'assigned') GROUP BY ha.student_id`, [ids],
  );
  const round = (n: number) => Math.round(n * 100) / 100;
  const payload = {
    class_section_id: sectionId,
    students: students.map((s) => {
      const mine = results.filter((r) => r.student_id === s.id).sort((a, b) => a.d.localeCompare(b.d));
      const a = att.find((x) => x.student_id === s.id);
      const h = hw.find((x) => x.student_id === s.id);
      return {
        student_id: s.id,
        name: `${s.first_name} ${s.last_name.charAt(0)}.`,
        average: mine.length ? round(mine.reduce((sum, r) => sum + Number(r.pct), 0) / mine.length) : null,
        attendance_rate: a && Number(a.total) ? round((Number(a.attended) / Number(a.total)) * 100) : null,
        homework_completion: h && Number(h.total) ? round((Number(h.done) / Number(h.total)) * 100) : null,
        trend_slope: slopePer30Days(mine.map((r) => ({ date: r.d, value: Number(r.pct) }))),
      };
    }),
  };
  const result = await callAi<Record<string, unknown>>('POST', '/v1/analyze/class', payload);
  await execute(
    `INSERT INTO ai_predictions (school_id, class_section_id, prediction_type, model_version, result_json, requested_by) VALUES (?,?,?,?,?,?)`,
    [schoolId, sectionId, 'class_analytics', String(result.model_version || 'unknown'), JSON.stringify(result), ctx.userId],
  );
  ok(res, { isEstimate: true, ...camelize<Record<string, unknown>>(result) });
}

export async function listModels(req: Request, res: Response) {
  requireStaffAi(auth(req));
  const result = await callAi<{ models: unknown[] }>('GET', '/v1/models');
  ok(res, camelize(result));
}
