import { Request, Response } from 'express';
import { z } from 'zod';
import { execute, query, queryOne, transaction } from '../database/pool';
import { auth, hasPermission, schoolScope } from '../middleware/auth';
import { parse } from '../middleware/validate';
import { assertStudentAccess, currentYearId } from '../services/access.service';
import { audit } from '../services/audit.service';
import { guardianUserIds, notify } from '../services/notification.service';
import { createUser } from '../services/user.service';
import {
  FileCategory, UPLOAD_CATEGORIES, deleteFile, extensionOf, fileRef, loadFileForDownload, storeFile, toFileRef, uploadMiddleware, validateFile,
} from '../services/file.service';
import { STUDENT_SELECT } from '../repositories/student.repository';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { created, idParam, ok } from '../utils/http';
import { isoFromSql, toSqlDate, toSqlDateTime } from '../utils/dates';
import { parseCsv, readXlsx, rowsToObjects, toCsv, toXlsx } from '../utils/tabular';

// ------------------------------------------------------------------------------------------ files

/** Wraps multer so its errors reach the JSON error handler. */
export function receiveUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => uploadMiddleware(req, res, (err?: unknown) => (err ? reject(err) : resolve())));
}

/** Which categories each kind of user may upload. */
function mayUpload(req: Request, category: FileCategory): boolean {
  const ctx = auth(req);
  switch (category) {
    case 'homework': return hasPermission(ctx, 'homework.manage');
    case 'submission': return hasPermission(ctx, 'homework.submit');
    case 'portfolio': return Boolean(ctx.studentId || ctx.teacherId) || hasPermission(ctx, 'students.manage');
    case 'message': return true;
    case 'student_photo':
    case 'student_document': return hasPermission(ctx, 'students.manage');
    case 'explanation': return Boolean(ctx.parentId);
    case 'certificate': return hasPermission(ctx, 'development.record');
    default: return false;
  }
}

/** POST /files (FILE-001..FILE-006) */
export async function uploadFile(req: Request, res: Response) {
  const ctx = auth(req);
  await receiveUpload(req, res);
  const file = req.file;
  if (!file) throw badRequest('Attach a file in the "file" field');
  const category = String((req.body && req.body.category) || '') as FileCategory;
  if (!(UPLOAD_CATEGORIES as readonly string[]).includes(category)) throw badRequest('Unknown file category');
  if (!mayUpload(req, category)) throw forbidden('You cannot upload files of this kind');
  const stored = await storeFile({ buffer: file.buffer, originalName: file.originalname, category, schoolId: ctx.schoolId, uploadedBy: ctx.userId });
  await audit(req, 'file.uploaded', 'file', stored.id, { category, size: stored.sizeBytes });
  created(res, stored);
}

/** GET /files/:id/download (FILE-005, FILE-010) */
export async function downloadFile(req: Request, res: Response) {
  const { file, full } = await loadFileForDownload(auth(req), idParam(req));
  const inline = req.query.inline === 'true' && /^image\//.test(file.mime_type);
  res.setHeader('Content-Type', file.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(file.original_name)}"; filename*=UTF-8''${encodeURIComponent(file.original_name)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(full);
}

// ------------------------------------------------------------------------------- student files

async function claimSingle(conn: import('mysql2/promise').PoolConnection, req: Request, fileId: number, categories: FileCategory[], ownerType: string, ownerId: number) {
  const f = await queryOne(`SELECT id, uploaded_by, owner_type, category FROM file_metadata WHERE id = ? AND deleted_at IS NULL FOR UPDATE`, [fileId], conn);
  if (!f || f.uploaded_by !== auth(req).userId) throw badRequest('File not found among your uploads');
  if (f.owner_type) throw badRequest('This file is already attached elsewhere');
  if (!categories.includes(f.category)) throw badRequest('This file was uploaded for a different purpose');
  await execute(`UPDATE file_metadata SET owner_type = ?, owner_id = ? WHERE id = ?`, [ownerType, ownerId, fileId], conn);
}

export const photoSchema = z.object({ fileId: z.number().int().positive() });

/** PUT /students/:id/photo (FR-031) */
export async function setStudentPhoto(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  await assertStudentAccess(ctx, id);
  const { fileId } = req.body as z.infer<typeof photoSchema>;
  const old = await queryOne<{ photo_file_id: number | null }>(`SELECT photo_file_id FROM students WHERE id = ?`, [id]);
  await transaction(async (conn) => {
    await claimSingle(conn, req, fileId, ['student_photo'], 'student_photo', id);
    await execute(`UPDATE students SET photo_file_id = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [fileId, id], conn);
  });
  if (old && old.photo_file_id && old.photo_file_id !== fileId) await deleteFile(old.photo_file_id);
  await audit(req, 'student.photo_updated', 'student', id);
  ok(res, { photoFileId: fileId });
}

/** GET /students/:id/documents (FR-032) — staff only. */
export async function listStudentDocuments(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const { relation } = await assertStudentAccess(ctx, id);
  if (relation === 'parent' || relation === 'self') throw forbidden();
  const rows = await query(
    `SELECT d.id, d.title, d.document_type, d.created_at, CONCAT(u.first_name, ' ', u.last_name) AS uploaded_by,
            f.id AS fid, f.original_name, f.mime_type, f.size_bytes
       FROM student_documents d JOIN file_metadata f ON f.id = d.file_id AND f.deleted_at IS NULL
       LEFT JOIN users u ON u.id = d.uploaded_by WHERE d.student_id = ? ORDER BY d.created_at DESC`, [id],
  );
  ok(res, rows.map((r) => ({
    id: r.id, title: r.title, documentType: r.document_type, uploadedBy: r.uploaded_by, createdAt: isoFromSql(r.created_at),
    file: toFileRef({ id: r.fid, original_name: r.original_name, mime_type: r.mime_type, size_bytes: r.size_bytes }),
  })));
}

export const documentSchema = z.object({
  fileId: z.number().int().positive(),
  title: z.string().trim().min(1).max(191),
  documentType: z.string().trim().min(1).max(60),
});

export async function addStudentDocument(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  await assertStudentAccess(ctx, id);
  const body = req.body as z.infer<typeof documentSchema>;
  const docId = await transaction(async (conn) => {
    await claimSingle(conn, req, body.fileId, ['student_document'], 'student_document', id);
    const r = await execute(`INSERT INTO student_documents (student_id, file_id, document_type, title, uploaded_by) VALUES (?,?,?,?,?)`,
      [id, body.fileId, body.documentType, body.title, ctx.userId], conn);
    return r.insertId;
  });
  await audit(req, 'student.document_added', 'student', id, { documentId: docId });
  created(res, { id: docId, file: await fileRef(body.fileId) });
}

// ------------------------------------------------------------------------------- import / export

const RELATIONSHIPS = ['mother', 'father', 'legal_guardian', 'grandparent', 'sibling', 'other'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ImportRow {
  row: number; firstName: string; lastName: string; dateOfBirth: string | null; gender: string | null;
  className: string; sectionName: string; sectionId: number; studentNo: string | null;
  parentEmail: string | null; parentFirstName: string | null; parentLastName: string | null; relationship: string;
  existingParentId: number | null;
}

/** POST /students/import (FR-038) — all-or-nothing, with dry run. */
export async function importStudents(req: Request, res: Response) {
  const ctx = auth(req);
  const schoolId = schoolScope(req);
  await receiveUpload(req, res);
  const file = req.file;
  if (!file) throw badRequest('Attach a .csv or .xlsx file in the "file" field');
  const ext = extensionOf(file.originalname);
  if (!['csv', 'xlsx'].includes(ext)) throw badRequest('Only .csv and .xlsx files can be imported');
  validateFile(file.originalname, file.buffer, ['csv', 'xlsx']);
  const dryRun = String((req.body && req.body.dryRun) || 'true') !== 'false';
  const raw = ext === 'csv' ? parseCsv(file.buffer.toString('utf8')) : await readXlsx(file.buffer);
  const records = rowsToObjects(raw);
  if (!records.length) throw badRequest('The file has no data rows');
  if (records.length > 2000) throw badRequest('Import at most 2000 students at a time');

  const yearId = await currentYearId(schoolId);
  if (!yearId) throw badRequest('No academic year configured');
  const sections = await query(
    `SELECT cs.id, c.name AS class_name, cs.name AS section_name FROM class_sections cs JOIN classes c ON c.id = cs.class_id
      WHERE c.school_id = ? AND c.academic_year_id = ?`, [schoolId, yearId],
  );
  const sectionKey = (c: string, s: string) => `${c.trim().toLowerCase()}|${s.trim().toLowerCase()}`;
  const sectionMap = new Map(sections.map((s) => [sectionKey(s.class_name, s.section_name), s.id as number]));
  const existingNos = new Set((await query<{ student_no: string }>(`SELECT student_no FROM students WHERE school_id = ?`, [schoolId])).map((r) => r.student_no.toLowerCase()));
  const emails = Array.from(new Set(records.map((r) => (r.data.parentemail || '').toLowerCase()).filter(Boolean)));
  const existingUsers = emails.length
    ? await query(`SELECT u.id, u.email, u.school_id, p.id AS parent_id FROM users u LEFT JOIN parents p ON p.user_id = u.id WHERE u.email IN (?)`, [emails])
    : [];
  const userByEmail = new Map(existingUsers.map((u) => [String(u.email).toLowerCase(), u]));

  const errors: { row: number; message: string }[] = [];
  const valid: ImportRow[] = [];
  const seenNos = new Set<string>();
  const newParents = new Map<string, { firstName: string; lastName: string }>();
  for (const { line, data } of records) {
    const problems: string[] = [];
    const firstName = (data.firstname || '').slice(0, 100);
    const lastName = (data.lastname || '').slice(0, 100);
    if (!firstName) problems.push('firstName is required');
    if (!lastName) problems.push('lastName is required');
    const dob = data.dateofbirth || '';
    if (dob && (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)))) problems.push('dateOfBirth must be YYYY-MM-DD');
    const className = data.classname || '';
    const sectionName = data.sectionname || '';
    const sectionId = sectionMap.get(sectionKey(className, sectionName));
    if (!className || !sectionName) problems.push('className and sectionName are required');
    else if (!sectionId) problems.push(`Class "${className} - ${sectionName}" does not exist in the current academic year`);
    const studentNo = data.studentno || '';
    if (studentNo) {
      if (studentNo.length > 40) problems.push('studentNo is too long');
      if (existingNos.has(studentNo.toLowerCase())) problems.push(`studentNo ${studentNo} already exists`);
      if (seenNos.has(studentNo.toLowerCase())) problems.push(`studentNo ${studentNo} appears twice in the file`);
      seenNos.add(studentNo.toLowerCase());
    }
    const parentEmail = (data.parentemail || '').toLowerCase();
    let existingParentId: number | null = null;
    const relationship = (data.relationship || 'other').toLowerCase().replace(/\s+/g, '_');
    if (parentEmail) {
      if (!EMAIL_RE.test(parentEmail) || parentEmail.length > 191) problems.push('parentEmail is not a valid e-mail address');
      if (!RELATIONSHIPS.includes(relationship)) problems.push(`relationship must be one of ${RELATIONSHIPS.join(', ')}`);
      const u = userByEmail.get(parentEmail);
      if (u) {
        if (!u.parent_id || u.school_id !== schoolId) problems.push(`${parentEmail} belongs to an account that is not a parent in this school`);
        else existingParentId = u.parent_id;
      } else if (!newParents.has(parentEmail)) {
        if (!data.parentfirstname || !data.parentlastname) problems.push('parentFirstName and parentLastName are required for a new parent');
        else newParents.set(parentEmail, { firstName: data.parentfirstname.slice(0, 100), lastName: data.parentlastname.slice(0, 100) });
      }
    }
    if (problems.length) {
      errors.push({ row: line, message: problems.join('; ') });
      continue;
    }
    valid.push({
      row: line, firstName, lastName, dateOfBirth: dob || null, gender: (data.gender || '').slice(0, 20) || null,
      className, sectionName, sectionId: sectionId!, studentNo: studentNo || null,
      parentEmail: parentEmail || null, parentFirstName: data.parentfirstname || null, parentLastName: data.parentlastname || null,
      relationship, existingParentId,
    });
  }
  const preview = valid.slice(0, 50).map((v) => ({ row: v.row, firstName: v.firstName, lastName: v.lastName, className: v.className, sectionName: v.sectionName, parentEmail: v.parentEmail }));
  const summary = { dryRun, total: records.length, valid: valid.length, created: 0, parentsCreated: 0, errors, preview, credentials: [] as { email: string; temporaryPassword: string }[] };
  if (dryRun || errors.length) return ok(res, { ...summary, dryRun: dryRun || errors.length > 0 });

  const result = await transaction(async (conn) => {
    const parentIds = new Map<string, number>();
    const credentials: { email: string; temporaryPassword: string }[] = [];
    for (const [email, p] of Array.from(newParents.entries())) {
      const u = await createUser(conn, { schoolId, email, firstName: p.firstName, lastName: p.lastName, role: 'parent' });
      const ins = await execute(`INSERT INTO parents (school_id, user_id, is_verified, verified_at) VALUES (?,?,1,UTC_TIMESTAMP())`, [schoolId, u.id], conn);
      parentIds.set(email, ins.insertId);
      if (u.temporaryPassword) credentials.push({ email, temporaryPassword: u.temporaryPassword });
    }
    const countRow = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM students WHERE school_id = ? FOR UPDATE`, [schoolId], conn);
    let seq = Number(countRow ? countRow.n : 0);
    const year = new Date().getUTCFullYear();
    for (const v of valid) {
      let studentNo = v.studentNo;
      if (!studentNo) {
        do { seq += 1; studentNo = `STU-${year}-${String(seq).padStart(4, '0')}`; } while (existingNos.has(studentNo.toLowerCase()) || seenNos.has(studentNo.toLowerCase()));
        seenNos.add(studentNo.toLowerCase());
      }
      const s = await execute(
        `INSERT INTO students (school_id, student_no, first_name, last_name, date_of_birth, gender, admission_date) VALUES (?,?,?,?,?,?,?)`,
        [schoolId, studentNo, v.firstName, v.lastName, v.dateOfBirth, v.gender, toSqlDate()], conn,
      );
      await execute(`INSERT INTO student_enrollments (student_id, academic_year_id, class_section_id, enrolled_on) VALUES (?,?,?,?)`,
        [s.insertId, yearId, v.sectionId, toSqlDate()], conn);
      await execute(`INSERT INTO portfolios (student_id) VALUES (?)`, [s.insertId], conn);
      const parentId = v.existingParentId || (v.parentEmail ? parentIds.get(v.parentEmail) : undefined);
      if (parentId) {
        await execute(`INSERT INTO student_guardians (student_id, parent_id, relationship, is_primary, verified_at) VALUES (?,?,?,1,UTC_TIMESTAMP())`,
          [s.insertId, parentId, v.relationship], conn);
      }
    }
    return { created: valid.length, parentsCreated: parentIds.size, credentials };
  });
  await audit(req, 'student.imported', 'student', null, { created: result.created, parentsCreated: result.parentsCreated, by: ctx.userId });
  ok(res, { ...summary, ...result });
}

/** GET /students/export?format=csv|xlsx (FR-039) */
export async function exportStudents(req: Request, res: Response) {
  const schoolId = schoolScope(req);
  const format = String(req.query.format || 'csv');
  if (!['csv', 'xlsx'].includes(format)) throw badRequest('format must be csv or xlsx');
  const rows = await query(`${STUDENT_SELECT} WHERE s.school_id = ? AND s.anonymized_at IS NULL ORDER BY c.name, cs.name, s.last_name`, [schoolId]);
  const header = ['Student No', 'First Name', 'Last Name', 'Date of Birth', 'Gender', 'Status', 'Class', 'Section'];
  const data = rows.map((r) => [r.student_no, r.first_name, r.last_name, r.date_of_birth, r.gender, r.status, r.class_name, r.section_name]);
  await audit(req, 'student.exported', 'student', null, { count: rows.length, format });
  if (format === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="students.xlsx"');
    return res.send(await toXlsx([{ name: 'Students', header, rows: data }]));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="students.csv"');
  res.send(toCsv(header, data));
}

// ------------------------------------------------------------------------------- term comparison

/** GET /students/:id/term-comparison (FR-122) */
export async function termComparison(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const { relation, schoolId } = await assertStudentAccess(ctx, id);
  const familyOnly = relation === 'parent' || relation === 'self';
  const terms = await query(
    `SELECT t.id, t.name, t.sequence_no, y.start_date FROM academic_terms t JOIN academic_years y ON y.id = t.academic_year_id
      WHERE y.school_id = ? ORDER BY y.start_date, t.sequence_no`, [schoolId],
  );
  const rows = await query(
    `SELECT x.academic_term_id AS term_id, sub.id AS subject_id, sub.name AS subject_name, AVG(er.percentage) AS avg_pct
       FROM examination_results er
       JOIN examination_schedules es ON es.id = er.examination_schedule_id
       JOIN examinations x ON x.id = es.examination_id
       JOIN subjects sub ON sub.id = es.subject_id
      WHERE er.student_id = ? AND er.percentage IS NOT NULL AND x.academic_term_id IS NOT NULL ${familyOnly ? "AND x.status = 'published'" : ''}
      GROUP BY x.academic_term_id, sub.id, sub.name ORDER BY sub.name`, [id],
  );
  const result = terms.map((t) => {
    const subjects = rows.filter((r) => r.term_id === t.id).map((r) => ({
      subjectId: r.subject_id, subjectName: r.subject_name, average: Math.round(Number(r.avg_pct) * 100) / 100,
    }));
    const overall = subjects.length ? Math.round((subjects.reduce((s, x) => s + x.average, 0) / subjects.length) * 100) / 100 : null;
    return { termId: t.id, termName: t.name, overall, subjects };
  }).filter((t) => t.subjects.length);
  ok(res, result);
}

// ------------------------------------------------------------------------- data export / erase

const STUDENT_TABLES = [
  'student_enrollments', 'student_guardians', 'student_transfers', 'attendance_records', 'examination_results', 'assessment_results',
  'homework_assignments', 'behavior_records', 'student_achievements', 'teacher_observations', 'learning_recommendations', 'ai_predictions',
  'parent_meetings', 'student_documents',
];

/** GET /students/:id/data-export (SEC-028) */
export async function studentDataExport(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  await assertStudentAccess(ctx, id);
  const student = await queryOne(`SELECT * FROM students WHERE id = ?`, [id]);
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), student };
  for (const t of STUDENT_TABLES) out[t] = await query(`SELECT * FROM ${t} WHERE student_id = ?`, [id]);
  out.homework_submissions = await query(
    `SELECT hs.* FROM homework_submissions hs JOIN homework_assignments ha ON ha.id = hs.homework_assignment_id WHERE ha.student_id = ?`, [id],
  );
  out.portfolio_items = await query(`SELECT pi.* FROM portfolio_items pi JOIN portfolios p ON p.id = pi.portfolio_id WHERE p.student_id = ?`, [id]);
  out.files = await query(
    `SELECT id, category, original_name, mime_type, size_bytes, sha256, owner_type, owner_id, created_at FROM file_metadata
      WHERE deleted_at IS NULL AND ((owner_type IN ('student_photo','student_document') AND owner_id = ?)
         OR (owner_type = 'portfolio_item' AND owner_id IN (SELECT pi.id FROM portfolio_items pi JOIN portfolios p ON p.id = pi.portfolio_id WHERE p.student_id = ?)))`,
    [id, id],
  );
  if (student && student.user_id) {
    out.account = await queryOne(`SELECT id, email, first_name, last_name, status, last_login_at, created_at FROM users WHERE id = ?`, [student.user_id]);
  }
  await audit(req, 'student.data_exported', 'student', id);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="student-${id}-data.json"`);
  res.send(JSON.stringify(out, null, 2));
}

export const anonymizeSchema = z.object({ confirmStudentNo: z.string().trim().min(1).max(40) });

/** POST /students/:id/anonymize (SEC-028) — keeps aggregate academic records, removes personal data. */
export async function anonymizeStudent(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  await assertStudentAccess(ctx, id);
  const body = req.body as z.infer<typeof anonymizeSchema>;
  const student = await queryOne(`SELECT id, student_no, user_id, photo_file_id, anonymized_at FROM students WHERE id = ?`, [id]);
  if (!student) throw notFound('Student');
  if (student.anonymized_at) throw badRequest('This student has already been anonymized');
  if (student.student_no !== body.confirmStudentNo) throw badRequest('The student number does not match', [{ path: 'confirmStudentNo', message: 'Does not match' }]);
  const fileIds = (await query<{ id: number }>(
    `SELECT id FROM file_metadata WHERE deleted_at IS NULL AND ((owner_type IN ('student_photo','student_document') AND owner_id = ?)
        OR (owner_type = 'portfolio_item' AND owner_id IN (SELECT pi.id FROM portfolio_items pi JOIN portfolios p ON p.id = pi.portfolio_id WHERE p.student_id = ?)))`,
    [id, id],
  )).map((f) => f.id);
  await transaction(async (conn) => {
    await execute(
      `UPDATE students SET first_name = 'Former', last_name = CONCAT('Student ', id), student_no = CONCAT('ANON-', id), date_of_birth = NULL,
              gender = NULL, admission_no = NULL, photo_file_id = NULL, address = NULL, medical_notes = NULL, status = 'withdrawn',
              anonymized_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP(), user_id = NULL WHERE id = ?`, [id], conn,
    );
    await execute(`UPDATE student_enrollments SET status = 'withdrawn', left_on = COALESCE(left_on, ?) WHERE student_id = ? AND status = 'active'`, [toSqlDate(), id], conn);
    for (const t of ['student_documents', 'student_guardians', 'behavior_records', 'teacher_observations', 'student_achievements', 'learning_recommendations', 'ai_predictions']) {
      await execute(`DELETE FROM ${t} WHERE student_id = ?`, [id], conn);
    }
    await execute(`DELETE pi FROM portfolio_items pi JOIN portfolios p ON p.id = pi.portfolio_id WHERE p.student_id = ?`, [id], conn);
    await execute(`UPDATE homework_submissions hs JOIN homework_assignments ha ON ha.id = hs.homework_assignment_id SET hs.content = NULL, hs.feedback = NULL WHERE ha.student_id = ?`, [id], conn);
    await execute(`UPDATE conversations SET student_id = NULL WHERE student_id = ?`, [id], conn);
    if (student.user_id) {
      await execute(
        `UPDATE users SET email = CONCAT('anonymized-', id, '@invalid.local'), first_name = 'Former', last_name = 'Student', phone = NULL,
                status = 'inactive', mfa_enabled = 0, mfa_secret = NULL, updated_at = UTC_TIMESTAMP() WHERE id = ?`, [student.user_id], conn,
      );
      await execute(`UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL`, [student.user_id], conn);
    }
  });
  for (const f of fileIds) await deleteFile(f);
  await audit(req, 'student.anonymized', 'student', id, { filesRemoved: fileIds.length });
  ok(res, { ok: true });
}

// ------------------------------------------------------------------------------------ portfolio

export const portfolioItemSchema = z.object({
  title: z.string().trim().min(1).max(191),
  itemType: z.enum(['image', 'video', 'audio', 'pdf', 'project', 'certificate', 'text']),
  description: z.string().trim().max(5000).optional(),
  subjectId: z.number().int().positive().optional(),
  fileId: z.number().int().positive().optional(),
});

/** POST /students/:id/portfolio (FR-134..FR-140) */
export async function addPortfolioItem(req: Request, res: Response) {
  const ctx = auth(req);
  const id = idParam(req);
  const { relation, schoolId } = await assertStudentAccess(ctx, id);
  if (relation === 'parent') throw forbidden('Parents cannot add portfolio items');
  if (relation === 'admin' && !ctx.teacherId && !hasPermission(ctx, 'students.manage')) throw forbidden();
  const body = req.body as z.infer<typeof portfolioItemSchema>;
  if (!body.fileId && !['text', 'project'].includes(body.itemType)) throw badRequest('Attach a file for this kind of item', [{ path: 'fileId', message: 'Required' }]);
  if (!body.fileId && !body.description) throw badRequest('Add a description or a file', [{ path: 'description', message: 'Required' }]);
  const status = relation === 'self' ? 'draft' : 'reviewed';
  const itemId = await transaction(async (conn) => {
    let portfolio = await queryOne<{ id: number }>(`SELECT id FROM portfolios WHERE student_id = ? ORDER BY id LIMIT 1`, [id], conn);
    if (!portfolio) {
      const p = await execute(`INSERT INTO portfolios (student_id) VALUES (?)`, [id], conn);
      portfolio = { id: p.insertId };
    }
    const r = await execute(
      `INSERT INTO portfolio_items (portfolio_id, subject_id, item_type, title, description, file_id, status, submitted_by, reviewed_by, reviewed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [portfolio.id, body.subjectId || null, body.itemType, body.title, body.description || null, body.fileId || null, status, ctx.userId,
        status === 'reviewed' ? ctx.userId : null, status === 'reviewed' ? toSqlDateTime() : null], conn,
    );
    if (body.fileId) await claimSingle(conn, req, body.fileId, ['portfolio', 'certificate'], 'portfolio_item', r.insertId);
    return r.insertId;
  });
  if (relation === 'self') {
    const teachers = await query<{ user_id: number }>(
      `SELECT DISTINCT t.user_id FROM student_enrollments e JOIN teacher_assignments ta ON ta.class_section_id = e.class_section_id
         JOIN teachers t ON t.id = ta.teacher_id WHERE e.student_id = ? AND e.status = 'active' AND ta.is_class_teacher = 1`, [id],
    );
    await notify(teachers.map((t) => ({
      userId: t.user_id, schoolId, category: 'progress' as const, title: `New portfolio item to review: ${body.title}`,
      link: `/students/${id}?tab=portfolio`, dedupeKey: `portfolio-new:${itemId}`,
    })));
  }
  await audit(req, 'portfolio.item_added', 'portfolio_item', itemId, { studentId: id });
  created(res, { id: itemId, status });
}

async function loadItem(itemId: number) {
  const item = await queryOne(
    `SELECT pi.id, pi.status, pi.title, p.student_id FROM portfolio_items pi JOIN portfolios p ON p.id = pi.portfolio_id WHERE pi.id = ?`, [itemId],
  );
  if (!item) throw notFound('Portfolio item');
  return item;
}

export const portfolioStatusSchema = z.object({ status: z.enum(['draft', 'reviewed', 'published']) });

/** PUT /portfolio/items/:itemId/status (FR-141..FR-145) */
export async function setPortfolioStatus(req: Request, res: Response) {
  const ctx = auth(req);
  const itemId = idParam(req, 'itemId');
  const item = await loadItem(itemId);
  const { relation, schoolId } = await assertStudentAccess(ctx, item.student_id);
  if (relation === 'parent' || relation === 'self') throw forbidden('Only teachers can review portfolio items');
  const { status } = req.body as z.infer<typeof portfolioStatusSchema>;
  await execute(`UPDATE portfolio_items SET status = ?, reviewed_by = ?, reviewed_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP() WHERE id = ?`, [status, ctx.userId, itemId]);
  if (status === 'published' && item.status !== 'published') {
    const student = await queryOne<{ user_id: number | null; first_name: string }>(`SELECT user_id, first_name FROM students WHERE id = ?`, [item.student_id]);
    const recipients = [...(await guardianUserIds(item.student_id)), ...(student && student.user_id ? [student.user_id] : [])];
    await notify(recipients.map((userId) => ({
      userId, schoolId, category: 'progress' as const, title: `New in ${student ? student.first_name : 'the'}'s portfolio: ${item.title}`,
      link: `/students/${item.student_id}?tab=portfolio`, dedupeKey: `portfolio-pub:${itemId}`,
    })));
  }
  await audit(req, 'portfolio.status_changed', 'portfolio_item', itemId, { status });
  ok(res, { ok: true, status });
}

export const portfolioCommentSchema = z.object({ comment: z.string().trim().min(1).max(2000) });

/** POST /portfolio/items/:itemId/comments (FR-146/FR-147) */
export async function addPortfolioComment(req: Request, res: Response) {
  const ctx = auth(req);
  const itemId = idParam(req, 'itemId');
  const item = await loadItem(itemId);
  const { relation } = await assertStudentAccess(ctx, item.student_id);
  if (relation === 'parent' && item.status !== 'published') throw notFound('Portfolio item');
  const { comment } = parse(portfolioCommentSchema, req.body);
  const r = await execute(`INSERT INTO portfolio_comments (portfolio_item_id, user_id, comment) VALUES (?,?,?)`, [itemId, ctx.userId, comment]);
  await audit(req, 'portfolio.commented', 'portfolio_item', itemId);
  created(res, { id: r.insertId });
}

