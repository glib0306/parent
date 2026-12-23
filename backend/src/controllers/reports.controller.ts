import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne } from '../database/pool';
import { auth, hasPermission } from '../middleware/auth';
import { assertStudentAccess } from '../services/access.service';
import { audit } from '../services/audit.service';
import { loadFileForDownload } from '../services/file.service';
import { authorizeReport, buildReportCard, enqueueReport, renderPdf, typesFor } from '../services/report.service';
import { AppError, notFound } from '../utils/errors';
import { idParam, ok, optionalInt, paging } from '../utils/http';
import { isoFromSql } from '../utils/dates';

/** GET /reports/types */
export async function reportTypes(req: Request, res: Response) {
  ok(res, typesFor(auth(req)).map((t) => ({
    type: t.type, title: t.title, description: t.description, formats: t.formats, params: t.params, required: t.required, roles: t.roles,
  })));
}

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const reportRequestSchema = z.object({
  type: z.string().min(1).max(60),
  format: z.enum(['pdf', 'xlsx', 'csv']),
  params: z.object({
    studentId: z.number().int().positive().optional(),
    classSectionId: z.number().int().positive().optional(),
    subjectId: z.number().int().positive().optional(),
    examinationId: z.number().int().positive().optional(),
    termId: z.number().int().positive().optional(),
    from: dateStr.optional(),
    to: dateStr.optional(),
  }).default({}),
});

/** POST /reports → 202, generated in the background (NFR-005). */
export async function requestReport(req: Request, res: Response) {
  const ctx = auth(req);
  const body = req.body as z.infer<typeof reportRequestSchema>;
  const def = await authorizeReport(ctx, body.type, body.format, body.params);
  const familyOnly = !hasPermission(ctx, 'reports.view') && !ctx.teacherId && Boolean(ctx.parentId || ctx.studentId);
  const restricted = hasPermission(ctx, 'development.view_restricted');
  // Keep only the parameters this report type understands.
  const params: Record<string, unknown> = {};
  for (const k of [...def.params, 'termId'] as (keyof typeof body.params)[]) {
    if (body.params[k] !== undefined) params[k] = body.params[k];
  }
  const r = await execute(
    `INSERT INTO generated_reports (school_id, report_type, title, format, parameters, status, requested_by) VALUES (?,?,?,?,?, 'queued', ?)`,
    [ctx.schoolId, def.type, def.title, body.format, JSON.stringify({ params, familyOnly, restricted }), ctx.userId],
  );
  enqueueReport(r.insertId);
  await audit(req, 'report.requested', 'report', r.insertId, { type: def.type, format: body.format });
  res.status(202).json({ data: { id: r.insertId, status: 'queued' } });
}

/** GET /reports — own history; report viewers see the school's. */
export async function listReports(req: Request, res: Response) {
  const ctx = auth(req);
  const { page, pageSize, offset } = paging(req);
  const all = hasPermission(ctx, 'reports.view') && req.query.mine !== 'true';
  const where = all ? 'r.school_id = ?' : 'r.requested_by = ?';
  const param = all ? ctx.schoolId : ctx.userId;
  const total = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM generated_reports r WHERE ${where}`, [param]);
  const rows = await query(
    `SELECT r.id, r.report_type, r.title, r.format, r.status, r.error_message, r.created_at, r.completed_at, r.file_id, r.parameters,
            CONCAT(u.first_name, ' ', u.last_name) AS requested_by
       FROM generated_reports r JOIN users u ON u.id = r.requested_by WHERE ${where} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
    [param, pageSize, offset],
  );
  ok(res, rows.map((r) => {
    let params = {};
    try { params = JSON.parse(r.parameters || '{}').params || {}; } catch { /* ignore */ }
    return {
      id: r.id, type: r.report_type, title: r.title, format: r.format, status: r.status, error: r.error_message, params,
      requestedBy: r.requested_by, createdAt: isoFromSql(r.created_at), completedAt: isoFromSql(r.completed_at), fileId: r.file_id,
    };
  }), { page, pageSize, total: Number(total ? total.n : 0) });
}

/** GET /reports/:id/download */
export async function downloadReport(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const report = await queryOne(`SELECT id, school_id, status, file_id, requested_by FROM generated_reports WHERE id = ?`, [id]);
  if (!report || (report.school_id !== ctx.schoolId && !ctx.roles.includes('super_admin'))) throw notFound('Report');
  if (report.requested_by !== ctx.userId && !hasPermission(ctx, 'reports.view')) throw notFound('Report');
  if (report.status !== 'completed' || !report.file_id) throw new AppError(409, 'CONFLICT', `The report is ${report.status}`);
  const { file, full } = await loadFileForDownload(ctx, report.file_id);
  res.setHeader('Content-Type', file.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.original_name)}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(full);
}

/** GET /reports/report-card/:studentId?termId= — PDF on the fly (FR-118). */
export async function reportCard(req: Request, res: Response) {
  const ctx = auth(req);
  const studentId = idParam(req, 'studentId');
  const { relation, schoolId } = await assertStudentAccess(ctx, studentId);
  const doc = await buildReportCard(schoolId, studentId, optionalInt(req.query.termId), relation === 'parent' || relation === 'self');
  const pdf = await renderPdf(doc);
  await audit(req, 'report.report_card', 'student', studentId);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="report-card-${studentId}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}
