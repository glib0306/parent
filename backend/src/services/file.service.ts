import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { PoolConnection } from 'mysql2/promise';
import { env } from '../config/env';
import { Executor, execute, getPool, query, queryOne } from '../database/pool';
import { AuthContext, hasPermission } from '../middleware/auth';
import { assertSectionAccess, assertStudentAccess } from './access.service';
import { AppError, badRequest, forbidden, notFound } from '../utils/errors';
import { randomToken, sha256 } from '../utils/security';

/**
 * File storage (SRS section 12). Uploads are held in memory by multer, validated by extension
 * AND magic bytes (FILE-001/002), size-limited (FILE-003), written under a random name
 * (FILE-004) outside any web root, and recorded in file_metadata (FILE-006). Downloads are
 * authorized against the record the file is attached to (FILE-005/FILE-010).
 */

export const CATEGORIES = {
  homework: 'assignments',
  submission: 'submissions',
  portfolio: 'portfolios',
  message: 'message_attachments',
  student_photo: 'students',
  student_document: 'student_documents',
  explanation: 'student_documents',
  certificate: 'certificates',
  report: 'reports',
  import: 'temporary',
} as const;
export type FileCategory = keyof typeof CATEGORIES;
export const UPLOAD_CATEGORIES = ['homework', 'submission', 'portfolio', 'message', 'student_photo', 'student_document', 'explanation', 'certificate'] as const;

interface TypeRule { mime: string; magic: (b: Buffer) => boolean }
const startsWith = (b: Buffer, bytes: number[], offset = 0) => bytes.every((v, i) => b[offset + i] === v);
const ascii = (b: Buffer, text: string, offset = 0) => b.slice(offset, offset + text.length).toString('latin1') === text;
const isZip = (b: Buffer) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]);
const isText = (b: Buffer) => !b.slice(0, 8192).includes(0);

export const TYPES: Record<string, TypeRule> = {
  pdf: { mime: 'application/pdf', magic: (b) => ascii(b, '%PDF-') },
  png: { mime: 'image/png', magic: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpg: { mime: 'image/jpeg', magic: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
  jpeg: { mime: 'image/jpeg', magic: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
  gif: { mime: 'image/gif', magic: (b) => ascii(b, 'GIF87a') || ascii(b, 'GIF89a') },
  webp: { mime: 'image/webp', magic: (b) => ascii(b, 'RIFF') && ascii(b, 'WEBP', 8) },
  mp3: { mime: 'audio/mpeg', magic: (b) => ascii(b, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  wav: { mime: 'audio/wav', magic: (b) => ascii(b, 'RIFF') && ascii(b, 'WAVE', 8) },
  m4a: { mime: 'audio/mp4', magic: (b) => ascii(b, 'ftyp', 4) },
  mp4: { mime: 'video/mp4', magic: (b) => ascii(b, 'ftyp', 4) },
  webm: { mime: 'video/webm', magic: (b) => startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]) },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: isZip },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: isZip },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', magic: isZip },
  txt: { mime: 'text/plain', magic: isText },
  csv: { mime: 'text/csv', magic: isText },
};
const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];

/** Executable signatures rejected regardless of extension (FILE-009). */
function looksExecutable(b: Buffer): boolean {
  return ascii(b, 'MZ') || startsWith(b, [0x7f, 0x45, 0x4c, 0x46]) || ascii(b, '#!') || startsWith(b, [0xca, 0xfe, 0xba, 0xbe]);
}

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadBytes, files: 1, fields: 10 },
}).single('file');

export function extensionOf(name: string): string {
  return path.extname(name).replace('.', '').toLowerCase();
}

export function safeOriginalName(name: string): string {
  const base = path.basename(name).replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').trim();
  return (base || 'file').slice(0, 200);
}

/** FILE-001/002/009: returns the canonical mime type or throws. */
export function validateFile(originalName: string, buffer: Buffer, allowed: string[] = Object.keys(TYPES)): { ext: string; mime: string } {
  const ext = extensionOf(originalName);
  const rule = TYPES[ext];
  if (!rule || !allowed.includes(ext)) throw badRequest(`Files of type .${ext || '?'} are not allowed`);
  if (!buffer.length) throw badRequest('The file is empty');
  if (looksExecutable(buffer)) throw badRequest('Executable files are not allowed');
  if (!rule.magic(buffer)) throw badRequest(`The file content does not match its .${ext} extension`);
  return { ext, mime: rule.mime };
}

export function storagePath(category: FileCategory, storedName: string): string {
  return path.join(env.storageRoot, CATEGORIES[category], storedName);
}

export interface StoredFile { id: number; originalName: string; mimeType: string; sizeBytes: number }

export async function storeFile(opts: {
  buffer: Buffer; originalName: string; category: FileCategory; schoolId: number | null; uploadedBy: number | null;
  ownerType?: string; ownerId?: number; allowedExts?: string[];
}, ex: Executor = getPool()): Promise<StoredFile> {
  const allowed = opts.allowedExts || (opts.category === 'student_photo' ? IMAGE_EXTS : Object.keys(TYPES));
  const { ext, mime } = validateFile(opts.originalName, opts.buffer, allowed);
  const storedName = `${randomToken(16)}.${ext}`;
  const dir = path.join(env.storageRoot, CATEGORIES[opts.category]);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, storedName), opts.buffer, { flag: 'wx' });
  const originalName = safeOriginalName(opts.originalName);
  const r = await execute(
    `INSERT INTO file_metadata (school_id, category, original_name, stored_name, mime_type, size_bytes, sha256, owner_type, owner_id, uploaded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [opts.schoolId, opts.category, originalName, storedName, mime, opts.buffer.length, sha256(opts.buffer), opts.ownerType || null, opts.ownerId || null, opts.uploadedBy],
    ex,
  );
  return { id: r.insertId, originalName, mimeType: mime, sizeBytes: opts.buffer.length };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const toFileRef = (r: any): StoredFile => ({ id: r.id, originalName: r.original_name, mimeType: r.mime_type, sizeBytes: Number(r.size_bytes) });

/** Loads FileRefs for (ownerType, ownerIds), grouped by owner id. */
export async function filesFor(ownerType: string, ownerIds: number[], ex: Executor = getPool()): Promise<Map<number, StoredFile[]>> {
  const map = new Map<number, StoredFile[]>();
  if (!ownerIds.length) return map;
  const rows = await query(
    `SELECT id, owner_id, original_name, mime_type, size_bytes FROM file_metadata WHERE owner_type = ? AND owner_id IN (?) AND deleted_at IS NULL ORDER BY id`,
    [ownerType, ownerIds], ex,
  );
  for (const r of rows) {
    if (!map.has(r.owner_id)) map.set(r.owner_id, []);
    map.get(r.owner_id)!.push(toFileRef(r));
  }
  return map;
}

export async function fileRef(id: number | null | undefined, ex: Executor = getPool()): Promise<StoredFile | null> {
  if (!id) return null;
  const r = await queryOne(`SELECT id, original_name, mime_type, size_bytes FROM file_metadata WHERE id = ? AND deleted_at IS NULL`, [id], ex);
  return r ? toFileRef(r) : null;
}

/**
 * Attaches previously uploaded files to a record. Only the uploader may attach their own,
 * still-unattached files, and only from the expected categories.
 */
export async function claimFiles(conn: PoolConnection, ctx: AuthContext, fileIds: number[] | undefined, categories: FileCategory[], ownerType: string, ownerId: number): Promise<void> {
  const ids = Array.from(new Set(fileIds || []));
  if (!ids.length) return;
  const rows = await query(`SELECT id, uploaded_by, owner_type, category, deleted_at FROM file_metadata WHERE id IN (?) FOR UPDATE`, [ids], conn);
  for (const id of ids) {
    const f = rows.find((r) => r.id === id);
    if (!f || f.deleted_at || f.uploaded_by !== ctx.userId) throw badRequest(`File ${id} was not found among your uploads`);
    if (f.owner_type) throw badRequest(`File ${id} is already attached elsewhere`);
    if (!categories.includes(f.category)) throw badRequest(`File ${id} was uploaded for a different purpose`);
  }
  await execute(`UPDATE file_metadata SET owner_type = ?, owner_id = ? WHERE id IN (?)`, [ownerType, ownerId, ids], conn);
}

/** FILE-005/FILE-010: may the caller read this file? */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function assertFileAccess(ctx: AuthContext, file: Record<string, any>): Promise<void> {
  if (!ctx.roles.includes('super_admin') && file.school_id !== null && file.school_id !== ctx.schoolId) throw notFound('File');
  if (file.uploaded_by === ctx.userId) return;
  const id = file.owner_id || 0;
  switch (file.owner_type) {
    case 'homework': {
      const hw = await queryOne(`SELECT class_section_id FROM homework WHERE id = ?`, [id]);
      if (!hw) break;
      if (ctx.studentId || ctx.parentId) {
        const students = await query<{ student_id: number }>(`SELECT student_id FROM homework_assignments WHERE homework_id = ?`, [id]);
        for (const s of students) {
          try { await assertStudentAccess(ctx, s.student_id); return; } catch { /* try next */ }
        }
        break;
      }
      await assertSectionAccess(ctx, hw.class_section_id);
      return;
    }
    case 'homework_submission': {
      const s = await queryOne(
        `SELECT ha.student_id FROM homework_submissions hs JOIN homework_assignments ha ON ha.id = hs.homework_assignment_id WHERE hs.id = ?`, [id],
      );
      if (!s) break;
      await assertStudentAccess(ctx, s.student_id);
      return;
    }
    case 'portfolio_item': {
      const p = await queryOne(`SELECT p.student_id, pi.status FROM portfolio_items pi JOIN portfolios p ON p.id = pi.portfolio_id WHERE pi.id = ?`, [id]);
      if (!p) break;
      const { relation } = await assertStudentAccess(ctx, p.student_id);
      if (relation === 'parent' && p.status !== 'published') break;
      return;
    }
    case 'message': {
      const m = await queryOne(
        `SELECT m.moderation_status, cp.user_id FROM messages m
           LEFT JOIN conversation_participants cp ON cp.conversation_id = m.conversation_id AND cp.user_id = ? WHERE m.id = ?`, [ctx.userId, id],
      );
      if (!m) break;
      if (hasPermission(ctx, 'messages.moderate')) return;
      if (m.user_id && m.moderation_status !== 'hidden') return;
      break;
    }
    case 'student_photo': {
      await assertStudentAccess(ctx, id);
      return;
    }
    case 'student_document': {
      const { relation } = await assertStudentAccess(ctx, id);
      if (relation === 'admin' || relation === 'teacher') return;
      break;
    }
    case 'attendance_explanation': {
      const a = await queryOne(
        `SELECT a.class_section_id, ex.submitted_by FROM attendance_explanations ex JOIN attendance_records a ON a.id = ex.attendance_record_id WHERE ex.id = ?`, [id],
      );
      if (!a) break;
      if (a.submitted_by === ctx.userId) return;
      await assertSectionAccess(ctx, a.class_section_id);
      return;
    }
    case 'report': {
      const r = await queryOne(`SELECT requested_by FROM generated_reports WHERE id = ?`, [id]);
      if (r && (r.requested_by === ctx.userId || hasPermission(ctx, 'reports.view'))) return;
      break;
    }
    default:
      break;
  }
  throw forbidden('You are not authorized to open this file');
}

export async function loadFileForDownload(ctx: AuthContext, id: number) {
  const file = await queryOne(`SELECT * FROM file_metadata WHERE id = ? AND deleted_at IS NULL`, [id]);
  if (!file) throw notFound('File');
  await assertFileAccess(ctx, file);
  const full = storagePath(file.category as FileCategory, file.stored_name);
  if (!fs.existsSync(full)) throw new AppError(410, 'NOT_FOUND', 'The file is no longer available');
  return { file, full };
}

/** FILE-007: soft-delete the record and remove the bytes. */
export async function deleteFile(id: number, ex: Executor = getPool()): Promise<void> {
  const file = await queryOne(`SELECT category, stored_name FROM file_metadata WHERE id = ? AND deleted_at IS NULL`, [id], ex);
  if (!file) return;
  await execute(`UPDATE file_metadata SET deleted_at = UTC_TIMESTAMP() WHERE id = ?`, [id], ex);
  try { fs.unlinkSync(storagePath(file.category as FileCategory, file.stored_name)); } catch { /* already gone */ }
}
