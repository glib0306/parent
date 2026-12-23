/**
 * Bulk test data, layered on top of the small demo seed (seed.ts).
 *
 *   npm run db:seed:bulk        adds the bulk data to an already seeded database
 *   npm run db:reset:bulk       drop, migrate, demo seed, then bulk seed
 *
 * What it adds:
 *  - Greenfield Academy grows to 11 sections (Grades 3–7), 18 teachers and about 250 students
 *    with families (siblings, two-guardian homes, unverified and locked parent accounts).
 *  - A full term of attendance for everyone, with absence explanations from parents.
 *  - Examination results for every section and subject, continuous assessments, homework with
 *    submissions and grading, behaviour, observations, achievements, portfolios with files,
 *    student photos and documents, conversations (including flagged and hidden messages),
 *    announcements, events, meeting requests, notifications, login history and audit trail.
 *  - A second school, Riverside International, so school-to-school isolation can be tested.
 *  - If the API is running (API_URL, default http://localhost:<PORT>/api/v1), AI analyses,
 *    recommendations and a few generated reports are created through the real endpoints.
 *
 * Data is generated relative to today, so dashboards always look current. All accounts use the
 * demo password Demo@12345. The base seed and the automated tests are not affected.
 */
import bcrypt from 'bcryptjs';
import PDFDocument from 'pdfkit';
import zlib from 'zlib';
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { PoolConnection } from 'mysql2/promise';
import { closePool, execute, query, queryOne, transaction } from './pool';
import { DEMO_PASSWORD } from './seed';
import { DEFAULT_SCALE, gradeFor, percentage } from '../utils/grading';
import { FileCategory, storeFile } from '../services/file.service';
import { env } from '../config/env';

// ------------------------------------------------------------------------------------ helpers
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261222);
const pick = <T>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
const chance = (p: number) => rand() < p;
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const day = (offset: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const at = (offset: number, hour = 8, minute = 0) => `${ymd(day(offset))} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`;
const isWeekday = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

async function bulkInsert(conn: PoolConnection, sql: string, rows: unknown[][], size = 500) {
  for (let i = 0; i < rows.length; i += size) await execute(sql, [rows.slice(i, i + size)], conn);
}

/** A small one-page PDF. */
function makePdf(title: string, lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(18).fillColor('#1f3a5f').text(title);
    doc.moveDown(0.3).fontSize(9).fillColor('#777').text('Sample document generated for testing (SLPPCS bulk seed).');
    doc.moveDown().fontSize(11).fillColor('#000');
    for (const l of lines) doc.text(l).moveDown(0.5);
    doc.end();
  });
}

// Minimal PNG encoder (RGB, no external dependencies).
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function png(size: number, pixel: (x: number, y: number) => [number, number, number]) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}
const PALETTE: [number, number, number][] = [[59, 130, 246], [16, 185, 129], [245, 158, 11], [239, 68, 68], [139, 92, 246], [236, 72, 153], [20, 184, 166], [100, 116, 139]];
/** Head-and-shoulders avatar on a coloured background. */
function avatarPng(colour: number) {
  const bg = PALETTE[colour % PALETTE.length];
  const fg: [number, number, number] = [255, 255, 255];
  return png(96, (x, y) => {
    const head = (x - 48) ** 2 + (y - 38) ** 2 <= 18 * 18;
    const body = ((x - 48) / 34) ** 2 + ((y - 100) / 32) ** 2 <= 1;
    return head || body ? fg : bg;
  });
}
/** Abstract "artwork" for portfolio images. */
function artworkPng(seedNo: number) {
  const a = PALETTE[seedNo % PALETTE.length];
  const b = PALETTE[(seedNo + 3) % PALETTE.length];
  return png(160, (x, y) => {
    const v = Math.sin((x + seedNo * 7) / 14) + Math.cos((y - seedNo * 3) / 11);
    return v > 0.4 ? a : v < -0.6 ? b : [250, 247, 240];
  });
}

// ------------------------------------------------------------------------------------ names
const FIRST = ['Aaron', 'Abena', 'Adrian', 'Akira', 'Alba', 'Alice', 'Amir', 'Ana', 'Andre', 'Anika', 'Ari', 'Aria', 'Ben', 'Bianca', 'Caleb', 'Camila',
  'Carmen', 'Cyrus', 'Dalia', 'Dev', 'Dina', 'Eli', 'Elif', 'Ella', 'Emeka', 'Esme', 'Ezra', 'Farid', 'Fatou', 'Finn', 'Freya', 'Gabriel', 'Gia', 'Hamza',
  'Hannah', 'Hugo', 'Ibrahim', 'Ines', 'Isaac', 'Isla', 'Jamal', 'Jana', 'Jasper', 'Jin', 'Joel', 'Julia', 'Kai', 'Kara', 'Kenji', 'Khadija', 'Lara', 'Layla',
  'Leon', 'Lina', 'Luca', 'Lucia', 'Malik', 'Mara', 'Marco', 'Mei', 'Milan', 'Mira', 'Musa', 'Nia', 'Nico', 'Nina', 'Nora', 'Obi', 'Olivia', 'Oscar', 'Paulo',
  'Pia', 'Rafael', 'Rania', 'Reza', 'Rosa', 'Rumi', 'Sami', 'Sara', 'Selin', 'Simon', 'Sora', 'Tariq', 'Tessa', 'Tobi', 'Uma', 'Victor', 'Vera', 'Wren',
  'Yara', 'Yusuf', 'Zain', 'Zoe'];
const LAST = ['Abbott', 'Achebe', 'Ali', 'Andersen', 'Arslan', 'Baker', 'Banda', 'Bauer', 'Bose', 'Campbell', 'Castro', 'Cho', 'Clarke', 'Dang', 'Das',
  'Eze', 'Fernandes', 'Fischer', 'Fofana', 'Grant', 'Gupta', 'Haddad', 'Hansen', 'Herrera', 'Ito', 'Jensen', 'Kamara', 'Khan', 'Kim', 'Lam', 'Larsen',
  'Lee', 'Mahmoud', 'Martin', 'Mensah', 'Moreno', 'Murphy', 'Nakamura', 'Ndlovu', 'Nguyen', 'Okoye', 'Olsen', 'Owusu', 'Park', 'Pereira', 'Petrov',
  'Ramos', 'Reyes', 'Sato', 'Schmidt', 'Shah', 'Sokolov', 'Suzuki', 'Torres', 'Turner', 'Wang', 'Weber', 'Wright', 'Yamada', 'Young', 'Zhang'];
const PARENT_FIRST_F = ['Abigail', 'Adaeze', 'Beatriz', 'Chiara', 'Deborah', 'Eun-ji', 'Farida', 'Grace', 'Helena', 'Ingrid', 'Joy', 'Leila', 'Marta', 'Ngozi', 'Patricia', 'Rukhsana', 'Sofia', 'Yasmin'];
const PARENT_FIRST_M = ['Ahmed', 'Bruno', 'Chinedu', 'Daniel', 'Emmanuel', 'Felipe', 'George', 'Hiroshi', 'Ivan', 'Jorge', 'Kwabena', 'Marcus', 'Nikhil', 'Paul', 'Rashid', 'Stefan', 'Tomasz', 'William'];
const OCCUPATIONS = ['Engineer', 'Nurse', 'Accountant', 'Teacher', 'Designer', 'Shop owner', 'Pharmacist', 'Driver', 'Civil servant', 'Chef', 'Software developer', 'Farmer', 'Lawyer', 'Electrician', 'Doctor', 'Homemaker'];
const STREETS = ['Oak Street', 'Maple Avenue', 'River Road', 'Hill Crescent', 'Station Lane', 'Park View', 'Market Street', 'Garden Close', 'Lake Drive', 'Church Road'];

// ------------------------------------------------------------------------------------ types
interface Teacher { id: number; userId: number; name: string }
interface Section { id: number; label: string; grade: number; subjects: { code: string; teacher: Teacher }[]; classTeacher: Teacher }
type Archetype = 'strong' | 'average' | 'struggling' | 'improving' | 'declining' | 'absent_prone';
interface Student {
  id: number; first: string; last: string; section: Section; userId: number | null; status: string;
  archetype: Archetype; ability: number; drift: number; attendance: number; homeworkRate: number;
  guardians: { parentId: number; userId: number; first: string; last: string; status: string; rel: string }[];
  existing: boolean;
}
interface School {
  id: number; code: string; domain: string; yearId: number; term1: number; term2: number; scale: number;
  subjects: Record<string, number>; dept: Record<string, number>; adminUser: number; principalUser: number;
  counselorUser: number | null; teachers: Teacher[]; sections: Section[]; students: Student[];
}

const ARCHETYPES: Record<Archetype, () => { ability: number; drift: number; attendance: number; homeworkRate: number }> = {
  strong: () => ({ ability: 80 + rand() * 16, drift: rand() * 2, attendance: 0.95 + rand() * 0.05, homeworkRate: 0.92 + rand() * 0.08 }),
  average: () => ({ ability: 62 + rand() * 16, drift: (rand() - 0.5) * 3, attendance: 0.9 + rand() * 0.08, homeworkRate: 0.78 + rand() * 0.17 }),
  struggling: () => ({ ability: 40 + rand() * 14, drift: (rand() - 0.6) * 3, attendance: 0.85 + rand() * 0.08, homeworkRate: 0.5 + rand() * 0.25 }),
  improving: () => ({ ability: 52 + rand() * 12, drift: 4 + rand() * 4, attendance: 0.9 + rand() * 0.07, homeworkRate: 0.75 + rand() * 0.2 }),
  declining: () => ({ ability: 70 + rand() * 12, drift: -(4 + rand() * 4), attendance: 0.82 + rand() * 0.08, homeworkRate: 0.5 + rand() * 0.25 }),
  absent_prone: () => ({ ability: 50 + rand() * 18, drift: -(1 + rand() * 2), attendance: 0.68 + rand() * 0.1, homeworkRate: 0.45 + rand() * 0.25 }),
};
function randomArchetype(): Archetype {
  const r = rand();
  return r < 0.22 ? 'strong' : r < 0.62 ? 'average' : r < 0.74 ? 'struggling' : r < 0.84 ? 'improving' : r < 0.93 ? 'declining' : 'absent_prone';
}

const SUBJECT_BIAS: Record<string, number> = { MATH: -3, SCI: 1, ENG: 3, SOC: 0, ART: 6, PE: 8, ICT: 2, MUS: 5, FRE: -2, HIS: 0, BIO: 1, CHE: -2, PHY: -4 };
const HOMEWORK_TITLES: Record<string, string[]> = {
  MATH: ['Times tables practice', 'Fractions on a number line', 'Word problems: money', 'Area and perimeter worksheet', 'Ratio puzzles', 'Long division drill'],
  SCI: ['Label the parts of a plant', 'Magnet experiment write-up', 'Food chain poster', 'Weather diary (one week)', 'Simple circuits quiz'],
  ENG: ['Reading log – week 4', 'Descriptive paragraph: my street', 'Poem analysis', 'Grammar: verb tenses', 'Letter to a pen pal'],
  SOC: ['Family tree', 'Local landmarks map', 'Community helpers interview', 'Timeline of our town'],
  ART: ['Colour wheel painting', 'Self-portrait sketch', 'Collage from recycled paper'],
  PE: ['Fitness log (one week)', 'Rules of a team sport – summary'],
  ICT: ['Typing practice – 10 minutes daily', 'Online safety poster', 'Make a simple slideshow'],
  MUS: ['Rhythm clapping practice', 'Listen and describe a song'],
  FRE: ['Vocabulary: around the house', 'Write five sentences about yourself'],
  HIS: ['Source analysis: a primary document', 'Essay plan: causes of the conflict'],
  BIO: ['Cell diagram', 'Photosynthesis questions'],
  CHE: ['Balancing equations worksheet', 'Lab report: acids and bases'],
  PHY: ['Forces and motion problems', 'Energy transfer diagram'],
};
const FEEDBACK = ['Good effort — show all your working next time.', 'Excellent work!', 'Well organised answer.', 'Review the examples from class and try again.',
  'Neat presentation, a few careless errors.', 'Great improvement since last time!', 'Please complete the last section.', 'Very creative response.'];

// ===================================================================================== main
export async function seedBulk(): Promise<void> {
  await removeOrphanFiles();
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  let students = 0;

  await transaction(async (conn) => {
    const gfa = await queryOne<{ id: number }>(`SELECT id FROM schools WHERE code = 'GFA'`, [], conn);
    if (!gfa) throw new Error('Run the demo seed first (npm run db:seed).');
    if (await queryOne(`SELECT 1 FROM school_settings WHERE school_id = ? AND setting_key = 'bulk_seeded'`, [gfa.id], conn)) {
      console.log('Bulk data already present (use npm run db:reset:bulk to rebuild).');
      return;
    }
    const roleIds = new Map((await query<{ id: number; code: string }>(`SELECT id, code FROM roles`, [], conn)).map((r) => [r.code, r.id]));
    let userCounter = 0;

    async function user(schoolId: number | null, email: string, first: string, last: string, role: string,
      opts: { phone?: string; status?: string; mustChange?: boolean } = {}) {
      userCounter += 1;
      const status = opts.status || 'active';
      const r = await execute(
        `INSERT INTO users (school_id, email, password_hash, first_name, last_name, phone, status, email_verified_at, password_changed_at, must_change_password, locked_until, failed_login_count)
         VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP(),?,?,?)`,
        [schoolId, email, hash, first, last, opts.phone || `+1 555 ${String(1000 + int(0, 8999)).padStart(4, '0')}`, status,
          status === 'pending' ? null : at(-int(100, 400)), opts.mustChange ? 1 : 0,
          status === 'locked' ? at(2, 12) : null, status === 'locked' ? 5 : 0], conn,
      );
      await execute(`INSERT INTO user_roles (user_id, role_id) VALUES (?,?)`, [r.insertId, roleIds.get(role)], conn);
      return r.insertId;
    }

    async function file(category: FileCategory, name: string, buffer: Buffer, schoolId: number, uploadedBy: number, ownerType: string, ownerId: number) {
      return (await storeFile({ buffer, originalName: name, category, schoolId, uploadedBy, ownerType, ownerId }, conn)).id;
    }

    // ---------------------------------------------------------------- load Greenfield Academy
    async function loadGreenfield(): Promise<School> {
      const id = gfa!.id;
      const year = (await queryOne<{ id: number }>(`SELECT id FROM academic_years WHERE school_id = ? AND is_current = 1`, [id], conn))!.id;
      const terms = await query<{ id: number; sequence_no: number }>(`SELECT id, sequence_no FROM academic_terms WHERE academic_year_id = ? ORDER BY sequence_no`, [year], conn);
      const scale = (await queryOne<{ id: number }>(`SELECT id FROM grading_scales WHERE school_id = ? AND is_default = 1`, [id], conn))!.id;
      const subjects = Object.fromEntries((await query<{ id: number; code: string }>(`SELECT id, code FROM subjects WHERE school_id = ?`, [id], conn)).map((r) => [r.code, r.id]));
      const dept = Object.fromEntries((await query<{ id: number; name: string }>(`SELECT id, name FROM departments WHERE school_id = ?`, [id], conn)).map((r) => [r.name, r.id]));
      const uid = async (email: string) => (await queryOne<{ id: number }>(`SELECT id FROM users WHERE email = ?`, [email], conn))!.id;
      const teachers = (await query<{ id: number; user_id: number; name: string }>(
        `SELECT t.id, t.user_id, CONCAT(u.first_name,' ',u.last_name) AS name FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.school_id = ? ORDER BY t.id`, [id], conn,
      )).map((t) => ({ id: t.id, userId: t.user_id, name: t.name }));
      const tById = new Map(teachers.map((t) => [t.id, t]));
      const secRows = await query<{ id: number; class_name: string; section: string; level_order: number; class_teacher_id: number }>(
        `SELECT cs.id, c.name AS class_name, cs.name AS section, g.level_order, cs.class_teacher_id
           FROM class_sections cs JOIN classes c ON c.id = cs.class_id JOIN grade_levels g ON g.id = c.grade_level_id
          WHERE c.school_id = ? ORDER BY g.level_order, cs.name`, [id], conn,
      );
      const assignRows = await query<{ class_section_id: number; teacher_id: number; code: string }>(
        `SELECT ta.class_section_id, ta.teacher_id, s.code FROM teacher_assignments ta JOIN subjects s ON s.id = ta.subject_id
          WHERE s.school_id = ? ORDER BY ta.id`, [id], conn,
      );
      const sections: Section[] = secRows.map((s) => ({
        id: s.id, label: `${s.class_name} ${s.section}`, grade: s.level_order, classTeacher: tById.get(s.class_teacher_id)!,
        subjects: assignRows.filter((a) => a.class_section_id === s.id).map((a) => ({ code: a.code, teacher: tById.get(a.teacher_id)! })),
      }));
      const secById = new Map(sections.map((s) => [s.id, s]));
      const stuRows = await query<{ id: number; first_name: string; last_name: string; user_id: number | null; class_section_id: number }>(
        `SELECT s.id, s.first_name, s.last_name, s.user_id, e.class_section_id FROM students s JOIN student_enrollments e ON e.student_id = s.id
          WHERE s.school_id = ? ORDER BY s.id`, [id], conn,
      );
      const guardianRows = await query<{ student_id: number; parent_id: number; user_id: number; first_name: string; last_name: string; status: string; relationship: string }>(
        `SELECT sg.student_id, sg.relationship, p.id AS parent_id, u.id AS user_id, u.first_name, u.last_name, u.status FROM student_guardians sg
           JOIN parents p ON p.id = sg.parent_id JOIN users u ON u.id = p.user_id WHERE p.school_id = ?`, [id], conn,
      );
      const existing: Student[] = stuRows.map((s, i) => ({
        id: s.id, first: s.first_name, last: s.last_name, section: secById.get(s.class_section_id)!, userId: s.user_id, status: 'active',
        archetype: i === 0 ? 'strong' : i === 1 ? 'declining' : 'average', ...ARCHETYPES[i === 0 ? 'strong' : i === 1 ? 'declining' : 'average'](),
        guardians: guardianRows.filter((g) => g.student_id === s.id).map((g) => ({ parentId: g.parent_id, userId: g.user_id, first: g.first_name, last: g.last_name, status: g.status, rel: g.relationship })),
        existing: true,
      }));
      return {
        id, code: 'GFA', domain: 'demo.school', yearId: year, term1: terms[0].id, term2: terms[1].id, scale, subjects, dept,
        adminUser: await uid('admin@demo.school'), principalUser: await uid('principal@demo.school'), counselorUser: await uid('counselor@demo.school'),
        teachers, sections, students: existing,
      };
    }

    // ---------------------------------------------------------------- create Riverside International
    async function createRiverside(): Promise<School> {
      const id = (await execute(
        `INSERT INTO schools (code, name, school_type, address, phone, email, website) VALUES ('RIS','Riverside International School','secondary','400 Harbour Boulevard, Bayside','+1 555 0400','office@riverside.school','https://riverside.school')`,
        [], conn,
      )).insertId;
      await execute(`INSERT INTO school_branches (school_id, name, is_main, address) VALUES (?, 'Harbour Campus', 1, '400 Harbour Boulevard'), (?, 'North Annex', 0, '18 Ridge Road')`, [id, id], conn);
      const y0 = day(-110).getUTCFullYear();
      const year = (await execute(`INSERT INTO academic_years (school_id, name, start_date, end_date, is_current) VALUES (?,?,?,?,1)`,
        [id, `${y0}-${y0 + 1}`, ymd(day(-110)), ymd(day(200))], conn)).insertId;
      await execute(`INSERT INTO academic_years (school_id, name, start_date, end_date, is_current) VALUES (?,?,?,?,0)`,
        [id, `${y0 - 1}-${y0}`, ymd(day(-475)), ymd(day(-160))], conn);
      const term1 = (await execute(`INSERT INTO academic_terms (academic_year_id, name, start_date, end_date, sequence_no) VALUES (?, 'Autumn Term', ?, ?, 1)`, [year, ymd(day(-110)), ymd(day(-1))], conn)).insertId;
      const term2 = (await execute(`INSERT INTO academic_terms (academic_year_id, name, start_date, end_date, sequence_no) VALUES (?, 'Spring Term', ?, ?, 2)`, [year, ymd(day(18)), ymd(day(105))], conn)).insertId;
      await execute(`INSERT INTO academic_terms (academic_year_id, name, start_date, end_date, sequence_no) VALUES (?, 'Summer Term', ?, ?, 3)`, [year, ymd(day(120)), ymd(day(200))], conn);
      const scale = (await execute(`INSERT INTO grading_scales (school_id, name, is_default) VALUES (?, 'Standard A–F', 1)`, [id], conn)).insertId;
      for (const b of DEFAULT_SCALE) {
        await execute(`INSERT INTO grading_scale_details (grading_scale_id, grade, min_percent, max_percent, grade_point) VALUES (?,?,?,?,?)`, [scale, b.grade, b.minPercent, b.maxPercent, b.gradePoint], conn);
      }
      for (const [code, name, w] of [['daily', 'Daily assessment', 5], ['weekly', 'Weekly test', 10], ['monthly', 'Monthly examination', 15], ['midterm', 'Midterm examination', 25],
        ['final', 'Final examination', 40], ['practical', 'Practical', 10], ['oral', 'Oral', 5], ['project', 'Project', 10]] as [string, string, number][]) {
        await execute(`INSERT INTO assessment_types (school_id, code, name, default_weight) VALUES (?,?,?,?)`, [id, code, name, w], conn);
      }
      const dept: Record<string, number> = {};
      for (const d of ['Mathematics', 'Science', 'Humanities', 'Languages']) dept[d] = (await execute(`INSERT INTO departments (school_id, name) VALUES (?,?)`, [id, d], conn)).insertId;
      const subjects: Record<string, number> = {};
      for (const [code, name, d] of [['MATH', 'Mathematics', 'Mathematics'], ['BIO', 'Biology', 'Science'], ['PHY', 'Physics', 'Science'], ['ENG', 'English Literature', 'Languages'],
        ['FRE', 'French', 'Languages'], ['HIS', 'History', 'Humanities']] as [string, string, string][]) {
        subjects[code] = (await execute(`INSERT INTO subjects (school_id, department_id, code, name) VALUES (?,?,?,?)`, [id, dept[d], code, name], conn)).insertId;
      }
      const adminUser = await user(id, 'admin@riverside.school', 'Helen', 'Okonkwo', 'school_admin');
      const principalUser = await user(id, 'principal@riverside.school', 'Robert', 'Lindgren', 'principal');
      await user(id, 'exams@riverside.school', 'Priya', 'Raman', 'exam_officer');
      const teachers: Teacher[] = [];
      const staff: [string, string, string][] = [['Thomas', 'Weber', 'Mathematics'], ['Aiko', 'Mori', 'Science'], ['Claire', 'Dubois', 'Languages'], ['Kwame', 'Asare', 'Humanities']];
      for (const [i, [f, l, d]] of staff.entries()) {
        const u = await user(id, `teacher${i + 1}@riverside.school`, f, l, 'teacher');
        const t = (await execute(`INSERT INTO teachers (school_id, user_id, employee_no, department_id, qualification, hire_date) VALUES (?,?,?,?,?,?)`,
          [id, u, `RIS-${String(i + 1).padStart(3, '0')}`, dept[d], pick(['B.Sc., PGCE', 'M.A., PGCE', 'M.Sc.']), ymd(day(-int(400, 3000)))], conn)).insertId;
        teachers.push({ id: t, userId: u, name: `${f} ${l}` });
      }
      return { id, code: 'RIS', domain: 'riverside.school', yearId: year, term1, term2, scale, subjects, dept, adminUser, principalUser, counselorUser: null, teachers, sections: [], students: [] };
    }

    // ---------------------------------------------------------------- generic builders
    async function addTeacher(s: School, email: string, first: string, last: string, department: string, opts: { employment?: string; userStatus?: string; mustChange?: boolean } = {}) {
      const u = await user(s.id, email, first, last, 'teacher', { status: opts.userStatus, mustChange: opts.mustChange });
      const n = s.teachers.length + 1;
      const t = (await execute(`INSERT INTO teachers (school_id, user_id, employee_no, department_id, qualification, hire_date, employment_status) VALUES (?,?,?,?,?,?,?)`,
        [s.id, u, `EMP-${String(n).padStart(4, '0')}`, s.dept[department], pick(['B.Ed.', 'B.Sc., PGDE', 'M.Ed.', 'B.A., PGCE']), ymd(day(-int(200, 4000))), opts.employment || 'active'], conn)).insertId;
      const teacher = { id: t, userId: u, name: `${first} ${last}` };
      s.teachers.push(teacher);
      return teacher;
    }

    async function addSection(s: School, gradeLevelId: number, classId: number, className: string, name: string, grade: number,
      classTeacher: Teacher, subjects: [string, Teacher][]) {
      const id = (await execute(`INSERT INTO class_sections (class_id, name, capacity, class_teacher_id) VALUES (?,?,30,?)`, [classId, name, classTeacher.id], conn)).insertId;
      await execute(`INSERT INTO teacher_assignments (teacher_id, class_section_id, subject_id, academic_year_id, is_class_teacher) VALUES (?,?,NULL,?,1)`, [classTeacher.id, id, s.yearId], conn);
      const section: Section = { id, label: `${className} ${name}`, grade, classTeacher, subjects: [] };
      for (const [code, t] of subjects) await assignSubject(s, section, code, t);
      s.sections.push(section);
      return section;
    }
    async function assignSubject(s: School, section: Section, code: string, t: Teacher) {
      await execute(`INSERT INTO teacher_assignments (teacher_id, class_section_id, subject_id, academic_year_id, is_class_teacher) VALUES (?,?,?,?,0)`,
        [t.id, section.id, s.subjects[code], s.yearId], conn);
      section.subjects.push({ code, teacher: t });
    }
    async function ensureClass(s: School, gradeName: string, order: number) {
      let g = await queryOne<{ id: number }>(`SELECT id FROM grade_levels WHERE school_id = ? AND name = ?`, [s.id, gradeName], conn);
      if (!g) g = { id: (await execute(`INSERT INTO grade_levels (school_id, name, level_order) VALUES (?,?,?)`, [s.id, gradeName, order], conn)).insertId };
      let c = await queryOne<{ id: number }>(`SELECT id FROM classes WHERE school_id = ? AND academic_year_id = ? AND name = ?`, [s.id, s.yearId, gradeName], conn);
      if (!c) {
        const branch = (await queryOne<{ id: number }>(`SELECT id FROM school_branches WHERE school_id = ? AND is_main = 1`, [s.id], conn))!.id;
        c = { id: (await execute(`INSERT INTO classes (school_id, branch_id, academic_year_id, grade_level_id, name) VALUES (?,?,?,?,?)`, [s.id, branch, s.yearId, g.id, gradeName], conn)).insertId };
      }
      return { gradeLevelId: g.id, classId: c.id };
    }

    const parentNo: Record<string, number> = {};
    const studentAccountNo: Record<string, number> = {};
    async function addStudents(s: School, section: Section, count: number, opts: { accounts: number }) {
      const existingCount = (await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM students WHERE school_id = ?`, [s.id], conn))!.n;
      const created: Student[] = [];
      for (let i = 0; i < count; i++) {
        const no = Number(existingCount) + i + 1;
        const archetype = randomArchetype();
        let first = pick(FIRST);
        let last = pick(LAST);
        // ~12% are siblings of a student already in another section: they share a family.
        const sibling = chance(0.12) ? pick(s.students.filter((x) => !x.existing && x.section !== section && x.guardians.length > 0 && x.status === 'active')) : undefined;
        if (sibling) last = sibling.last;
        while (s.students.some((x) => x.first === first && x.last === last)) first = pick(FIRST);
        const gender = chance(0.5) ? 'female' : 'male';
        let userId: number | null = null;
        if (i < opts.accounts) {
          studentAccountNo[s.code] = (studentAccountNo[s.code] || (s.code === 'GFA' ? 1 : 0)) + 1;
          userId = await user(s.id, `student${studentAccountNo[s.code]}@${s.domain}`, first, last, 'student');
        }
        const birthYear = day(0).getUTCFullYear() - section.grade - 6 + (chance(0.5) ? 1 : 0);
        const id = (await execute(
          `INSERT INTO students (school_id, user_id, student_no, first_name, last_name, date_of_birth, gender, admission_date, admission_no, address, medical_notes)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [s.id, userId, `${s.code === 'GFA' ? 'STU' : 'RIS'}-${day(0).getUTCFullYear()}-${String(no).padStart(4, '0')}`, first, last,
            `${birthYear}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`, gender,
            ymd(day(chance(0.85) ? -110 : -int(300, 1500))), `${s.code === 'GFA' ? 'ADM' : 'RA'}-${2000 + no}`,
            `${int(1, 220)} ${pick(STREETS)}`,
            chance(0.1) ? pick(['Mild asthma – inhaler kept in the nurse\'s office.', 'Peanut allergy. EpiPen in school bag.', 'Wears glasses for reading.', 'Lactose intolerant.', 'Type 1 diabetes – snacks allowed in class.']) : null], conn,
        )).insertId;
        await execute(`INSERT INTO student_enrollments (student_id, academic_year_id, class_section_id, roll_no, enrolled_on) VALUES (?,?,?,?,?)`,
          [id, s.yearId, section.id, String(i + 1), ymd(day(-110))], conn);
        await execute(`INSERT INTO portfolios (student_id) VALUES (?)`, [id], conn);
        const st: Student = { id, first, last, section, userId, status: 'active', archetype, ...ARCHETYPES[archetype](), guardians: [], existing: false };
        if (sibling) {
          for (const g of sibling.guardians) {
            await execute(`INSERT INTO student_guardians (student_id, parent_id, relationship, is_primary, is_emergency_contact, verified_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())`,
              [id, g.parentId, g.rel, g === sibling.guardians[0] ? 1 : 0, g === sibling.guardians[0] ? 1 : 0], conn);
            st.guardians.push(g);
          }
        } else {
          await addFamily(s, st);
        }
        s.students.push(st);
        created.push(st);
      }
      return created;
    }

    async function addFamily(s: School, st: Student) {
      const two = chance(0.35);
      const guardians: [string, string][] = two ? [['mother', pick(PARENT_FIRST_F)], ['father', pick(PARENT_FIRST_M)]]
        : chance(0.12) ? [[pick(['grandparent', 'legal_guardian']), pick([...PARENT_FIRST_F, ...PARENT_FIRST_M])]]
          : chance(0.6) ? [['mother', pick(PARENT_FIRST_F)]] : [['father', pick(PARENT_FIRST_M)]];
      for (const [gi, [rel, first]] of guardians.entries()) {
        parentNo[s.code] = (parentNo[s.code] || (s.code === 'GFA' ? 2 : 0)) + 1;
        const n = parentNo[s.code];
        // A handful of special accounts for testing account states.
        const status = s.code === 'GFA' && n === 7 ? 'locked' : s.code === 'GFA' && (n === 9 || n === 11) ? 'pending' : 'active';
        const verified = !(s.code === 'GFA' && (n === 9 || n === 11 || n === 13 || n === 15));
        const u = await user(s.id, `parent${n}@${s.domain}`, first, st.last, 'parent', { status });
        const p = (await execute(`INSERT INTO parents (school_id, user_id, occupation, address, is_verified, verified_at) VALUES (?,?,?,?,?,?)`,
          [s.id, u, pick(OCCUPATIONS), `${int(1, 220)} ${pick(STREETS)}`, verified ? 1 : 0, verified ? at(-int(20, 100)) : null], conn)).insertId;
        await execute(`INSERT INTO student_guardians (student_id, parent_id, relationship, is_primary, is_emergency_contact, can_view_behavior, verified_at) VALUES (?,?,?,?,?,?,?)`,
          [st.id, p, rel, gi === 0 ? 1 : 0, 1, rel === 'grandparent' && chance(0.5) ? 0 : 1, verified ? at(-int(20, 100)) : null], conn);
        st.guardians.push({ parentId: p, userId: u, first, last: st.last, status, rel });
      }
    }

    async function photos(s: School, list: Student[], share: number) {
      for (const st of list) {
        if (!chance(share)) continue;
        const fid = await file('student_photo', `${slug(st.first)}-${slug(st.last)}.png`, avatarPng(st.id), s.id, s.adminUser, 'student_photo', st.id);
        await execute(`UPDATE students SET photo_file_id = ? WHERE id = ?`, [fid, st.id], conn);
      }
    }

    async function documents(s: School, list: Student[], count: number) {
      for (const st of list.slice(0, count)) {
        const [type, title, conf] = pick([['birth_certificate', 'Birth certificate', 1], ['medical', 'Medical form', 1], ['previous_report', 'Previous school report', 0], ['consent', 'Trip consent form', 0]] as [string, string, number][]);
        const buf = await makePdf(`${title} – ${st.first} ${st.last}`, [`Student number: ${st.id}`, `Document type: ${type}`, 'This is a sample document used for testing file storage and access control.']);
        const fid = await file('student_document', `${type}-${slug(st.last)}.pdf`, buf, s.id, s.adminUser, 'student_document', st.id);
        await execute(`INSERT INTO student_documents (student_id, file_id, document_type, title, is_confidential, uploaded_by) VALUES (?,?,?,?,?,?)`,
          [st.id, fid, type, title, conf, s.adminUser], conn);
      }
    }

    /** Attendance for each weekday in [from, to] that the student has no record for yet. */
    async function attendance(s: School, list: Student[], from: number, to: number, holidays: number[]) {
      const have = new Set((await query<{ k: string }>(
        `SELECT CONCAT(student_id, '|', DATE_FORMAT(attendance_date, '%Y-%m-%d')) AS k FROM attendance_records WHERE school_id = ? AND session_key = 'DAY'`, [s.id], conn,
      )).map((r) => r.k));
      const rows: unknown[][] = [];
      for (let offset = from; offset <= to; offset++) {
        const d = day(offset);
        if (!isWeekday(d) || holidays.includes(offset)) continue;
        for (const st of list) {
          if (have.has(`${st.id}|${ymd(d)}`)) continue;
          const progress = (offset - from) / Math.max(1, to - from);
          const rate = st.archetype === 'declining' ? st.attendance + 0.06 - progress * 0.12 : st.attendance;
          let status = chance(rate) ? (chance(0.05) ? 'late' : chance(0.01) ? 'early_departure' : 'present')
            : pick(['absent', 'absent', 'sick_leave', 'excused']);
          if (st.status !== 'active' && offset > -20) continue;
          if (st.archetype === 'absent_prone' && d.getUTCDay() === 1 && chance(0.35)) status = 'absent';
          const remark = status === 'late' ? pick(['Bus delay', 'Arrived 08:25', 'Traffic', null]) : status === 'early_departure' ? 'Collected by parent at 12:00 (dentist)' : null;
          rows.push([s.id, st.id, st.section.id, null, ymd(d), 'DAY', status, remark, st.section.classTeacher.userId]);
        }
      }
      await bulkInsert(conn, `INSERT INTO attendance_records (school_id, student_id, class_section_id, subject_id, attendance_date, session_key, status, remarks, recorded_by) VALUES ?`, rows);
      return rows.length;
    }

    async function explanations(s: School, list: Student[], max: number) {
      const ids = list.filter((x) => x.guardians.some((g) => g.status === 'active')).map((x) => x.id);
      if (!ids.length) return 0;
      const absences = await query<{ id: number; student_id: number; attendance_date: Date; status: string; class_section_id: number }>(
        `SELECT id, student_id, attendance_date, status, class_section_id FROM attendance_records
          WHERE student_id IN (?) AND status IN ('absent','late') AND attendance_date >= ? ORDER BY attendance_date DESC`, [ids, ymd(day(-40))], conn,
      );
      let n = 0;
      for (const a of absences) {
        if (n >= max || !chance(0.35)) continue;
        const st = list.find((x) => x.id === a.student_id)!;
        const g = st.guardians.find((x) => x.status === 'active')!;
        const daysAgo = Math.round((day(0).getTime() - new Date(a.attendance_date).getTime()) / 86400000);
        const status = daysAgo < 6 ? 'pending' : chance(0.8) ? 'accepted' : 'rejected';
        const text = a.status === 'late' ? pick(['Our car broke down on the way to school.', 'The school bus was late this morning.', 'Doctor appointment in the morning.'])
          : pick([`${st.first} had a fever and stayed home.`, 'Family emergency – we had to travel.', `${st.first} had a stomach bug. Doctor's note attached.`, 'Attended a relative\'s funeral.', 'Religious holiday.']);
        const r = await execute(
          `INSERT INTO attendance_explanations (attendance_record_id, submitted_by, explanation, status, reviewed_by, reviewed_at, review_note, created_at) VALUES (?,?,?,?,?,?,?,?)`,
          [a.id, g.userId, text, status, status === 'pending' ? null : st.section.classTeacher.userId, status === 'pending' ? null : at(-daysAgo + 2, 10),
            status === 'rejected' ? 'Please provide a medical certificate for absences longer than one day.' : status === 'accepted' ? 'Thank you, noted.' : null, at(-daysAgo + 1, 19)], conn,
        );
        if (text.includes('note attached')) {
          const buf = await makePdf('Medical certificate', [`Patient: ${st.first} ${st.last}`, `Date: ${ymd(new Date(a.attendance_date))}`, 'Unfit to attend school for one day.', 'Dr. A. Sample, Riverside Clinic']);
          const fid = await file('explanation', 'doctors-note.pdf', buf, s.id, g.userId, 'attendance_explanation', r.insertId);
          await execute(`UPDATE attendance_explanations SET file_id = ? WHERE id = ?`, [fid, r.insertId], conn);
        }
        if (status === 'accepted' && a.status === 'absent') await execute(`UPDATE attendance_records SET status = 'excused', remarks = 'Excused after parent explanation' WHERE id = ?`, [a.id], conn);
        n++;
      }
      return n;
    }

    function score(st: Student, code: string, progress: number) {
      let pct = st.ability + (SUBJECT_BIAS[code] || 0) + st.drift * progress * 3 + (rand() - 0.5) * 14;
      if (st.archetype === 'struggling' && code === 'MATH') pct -= 6;
      return clamp(pct, 8, 100);
    }

    /** Adds schedules (and results when the exam has them) for section/subject pairs not yet scheduled. */
    async function exams(s: School, defs: { id: number; offset: number; max: number; hasResults: boolean; progress: number }[]) {
      let results = 0;
      for (const e of defs) {
        const existing = new Set((await query<{ k: string }>(`SELECT CONCAT(class_section_id,'|',subject_id) AS k FROM examination_schedules WHERE examination_id = ?`, [e.id], conn)).map((r) => r.k));
        for (const section of s.sections) {
          for (const [si, subj] of section.subjects.entries()) {
            if (existing.has(`${section.id}|${s.subjects[subj.code]}`)) continue;
            const sched = (await execute(
              `INSERT INTO examination_schedules (examination_id, class_section_id, subject_id, exam_date, start_time, end_time, max_marks, pass_marks, room) VALUES (?,?,?,?,?,?,?,?,?)`,
              [e.id, section.id, s.subjects[subj.code], ymd(day(e.offset + (si % 5))), si % 2 ? '11:00' : '09:00', si % 2 ? '12:30' : '10:30', e.max, e.max * 0.5, `Room ${100 + section.id}`], conn,
            )).insertId;
            if (!e.hasResults) continue;
            const rows = s.students.filter((x) => x.section === section && (x.status === 'active' || e.offset < -30)).map((st) => {
              const absent = chance(0.02) || (st.archetype === 'absent_prone' && chance(0.06));
              const marks = absent ? null : Math.round((score(st, subj.code, e.progress) / 100) * e.max * 2) / 2;
              const p = marks === null ? null : percentage(marks, e.max);
              return [sched, st.id, marks, p, p === null ? null : gradeFor(p), absent ? 1 : 0, subj.teacher.userId];
            });
            if (rows.length) await execute(`INSERT INTO examination_results (examination_schedule_id, student_id, marks, percentage, grade, is_absent, recorded_by) VALUES ?`, [rows], conn);
            results += rows.length;
          }
        }
      }
      return results;
    }

    async function assessments(s: School, sections: Section[]) {
      const types = Object.fromEntries((await query<{ id: number; code: string }>(`SELECT id, code FROM assessment_types WHERE school_id = ?`, [s.id], conn)).map((r) => [r.code, r.id]));
      const plan: [string, string, number, number][] = [['daily', 'Quick quiz', -98, 10], ['weekly', 'Weekly test 1', -84, 20], ['oral', 'Oral presentation', -66, 10],
        ['weekly', 'Weekly test 2', -52, 20], ['project', 'Term project', -30, 25], ['practical', 'Practical task', -16, 10], ['daily', 'Review quiz', -4, 10]];
      let n = 0;
      for (const section of sections) {
        for (const subj of section.subjects) {
          for (const [code, title, offset, max] of plan) {
            if (code === 'practical' && !['SCI', 'ART', 'PE', 'ICT', 'BIO', 'PHY', 'CHE'].includes(subj.code)) continue;
            const a = (await execute(
              `INSERT INTO assessments (school_id, assessment_type_id, class_section_id, subject_id, academic_term_id, title, assessment_date, max_marks, weight, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
              [s.id, types[code], section.id, s.subjects[subj.code], s.term1, `${title} – ${subj.code}`, ymd(day(offset)), max, code === 'project' ? 15 : code === 'weekly' ? 10 : 5, subj.teacher.userId], conn,
            )).insertId;
            const rows = s.students.filter((x) => x.section === section).map((st) => {
              const absent = chance(0.03);
              return [a, st.id, absent ? null : Math.round((score(st, subj.code, (offset + 110) / 110) / 100) * max * 2) / 2, absent ? 1 : 0,
                absent ? 'Absent' : chance(0.08) ? pick(['Excellent', 'Needs revision', 'Careless mistakes', 'Good improvement']) : null, subj.teacher.userId];
            });
            await execute(`INSERT INTO assessment_results (assessment_id, student_id, marks, is_absent, remarks, recorded_by) VALUES ?`, [rows], conn);
            n += rows.length;
          }
        }
      }
      return n;
    }

    async function homework(s: School, sections: Section[], subjectFilter?: string[]) {
      let count = 0;
      for (const section of sections) {
        for (const subj of section.subjects) {
          if (subjectFilter && !subjectFilter.includes(subj.code)) continue;
          const titles = (HOMEWORK_TITLES[subj.code] || ['Practice exercises']).slice(0, subj.code === 'PE' || subj.code === 'MUS' ? 2 : 4);
          for (const [hi, title] of titles.entries()) {
            const upcoming = hi === titles.length - 1;
            const dueOffset = upcoming ? int(2, 12) : -90 + hi * 25 + int(0, 10);
            const max = pick([10, 10, 20]);
            const hw = (await execute(
              `INSERT INTO homework (school_id, class_section_id, subject_id, teacher_id, title, description, assigned_date, due_at, max_marks, target, created_at) VALUES (?,?,?,?,?,?,?,?,?, 'class', ?)`,
              [s.id, section.id, s.subjects[subj.code], subj.teacher.id, title,
                `${title}. ${pick(['Use the notes from class.', 'Show all your working.', 'Write at least half a page.', 'Ask a family member to help you check it.', 'Bring it to the next lesson.'])}`,
                ymd(day(dueOffset - 7)), at(dueOffset, 16), max, at(dueOffset - 7, 14)], conn,
            )).insertId;
            count++;
            if (chance(0.25)) {
              const buf = await makePdf(`${title}`, [`Class: ${section.label}`, `Subject: ${subj.code}`, '1. ____________________', '2. ____________________', '3. ____________________', `Due: ${ymd(day(dueOffset))}`]);
              const fid = await file('homework', `${slug(title)}-worksheet.pdf`, buf, s.id, subj.teacher.userId, 'homework', hw);
              await execute(`UPDATE homework SET attachment_file_id = ? WHERE id = ?`, [fid, hw], conn);
            }
            await submissions(s, hw, section, subj, s.students.filter((x) => x.section === section && x.status === 'active'), dueOffset, max);
          }
        }
        // Individual support homework for struggling students.
        for (const st of s.students.filter((x) => x.section === section && (x.archetype === 'struggling' || x.archetype === 'declining')).slice(0, 2)) {
          const subj = section.subjects.find((x) => x.code === 'MATH') || section.subjects[0];
          const hw = (await execute(
            `INSERT INTO homework (school_id, class_section_id, subject_id, teacher_id, title, description, assigned_date, due_at, max_marks, target) VALUES (?,?,?,?,?,?,?,?,?, 'individual')`,
            [s.id, section.id, s.subjects[subj.code], subj.teacher.id, `Extra practice for ${st.first}`, 'Short personalised practice set based on your last test. 15 minutes a day.', ymd(day(-5)), at(4, 16), 10], conn,
          )).insertId;
          await execute(`INSERT INTO homework_assignments (homework_id, student_id, status) VALUES (?,?, 'assigned')`, [hw, st.id], conn);
          count++;
        }
      }
      return count;
    }

    async function submissions(s: School, hw: number, section: Section, subj: { code: string; teacher: Teacher }, list: Student[], dueOffset: number, max: number) {
      const past = dueOffset < 0;
      const plan = list.map((st) => {
        const done = past ? chance(st.homeworkRate) : chance(0.25);
        const late = done && past && chance(0.1);
        const graded = done && past && dueOffset < -3 && chance(0.92);
        const excused = !done && past && chance(0.05);
        return { st, done, late, graded, status: excused ? 'excused' : !done ? 'assigned' : graded ? 'graded' : late ? 'late' : 'submitted' };
      });
      await execute(`INSERT INTO homework_assignments (homework_id, student_id, status) VALUES ?`, [plan.map((x) => [hw, x.st.id, x.status])], conn);
      const ids = new Map((await query<{ id: number; student_id: number }>(`SELECT id, student_id FROM homework_assignments WHERE homework_id = ?`, [hw], conn)).map((r) => [r.student_id, r.id]));
      for (const { st, done, late, graded } of plan) {
        if (!done) continue;
        const submittedOffset = past ? dueOffset + (late ? int(1, 2) : -int(0, 3)) : -int(0, 2);
        const r = await execute(
          `INSERT INTO homework_submissions (homework_assignment_id, content, submitted_at, is_late, marks, feedback, graded_by, graded_at) VALUES (?,?,?,?,?,?,?,?)`,
          [ids.get(st.id), pick(['Here is my homework.', 'Done! I found question 3 tricky.', 'Submitted. My parent checked it.', 'Please see my answers below.', 'Finished, thank you.']),
            at(Math.min(submittedOffset, 0), int(15, 21), int(0, 59)), late ? 1 : 0,
            graded ? clamp(Math.round((score(st, subj.code, 0.5) / 100) * max), 1, max) : null, graded ? pick(FEEDBACK) : null,
            graded ? subj.teacher.userId : null, graded ? at(Math.min(dueOffset + int(1, 3), -1), 18) : null], conn,
        );
        if (chance(0.06)) {
          const buf = Buffer.from(`Homework answers – ${st.first} ${st.last}\n\n1. 42\n2. The water cycle has four stages.\n3. See diagram in my book.\n`, 'utf8');
          const fid = await file('submission', 'my-answers.txt', buf, s.id, st.userId || st.guardians[0]?.userId || subj.teacher.userId, 'homework_submission', r.insertId);
          await execute(`INSERT INTO homework_submission_files (submission_id, file_id) VALUES (?,?)`, [r.insertId, fid], conn);
        }
      }
    }

    async function development(s: School, list: Student[]) {
      const positives: [string, string][] = [['positive', 'Helped a classmate'], ['participation', 'Great contribution to class discussion'], ['leadership', 'Led the group project'],
        ['cooperation', 'Worked well in a team'], ['communication', 'Clear presentation to the class'], ['extracurricular', 'Represented the school at the inter-school quiz'],
        ['positive', 'Kind and respectful to everyone'], ['participation', 'Volunteered to answer difficult questions'], ['observation', 'Seemed tired and quiet today']];
      const concerns = ['Disruptive during lesson', 'Did not bring materials', 'Unkind words to a classmate', 'Using phone in class', 'Late to class repeatedly'];
      const behaviour: unknown[][] = [];
      const obs: unknown[][] = [];
      for (const st of list) {
        const n = st.archetype === 'strong' ? int(1, 4) : int(0, 3);
        for (let i = 0; i < n; i++) {
          const [cat, title] = pick(positives);
          behaviour.push([s.id, st.id, cat, title, null, cat === 'observation' ? 0 : int(1, 3), ymd(day(-int(1, 100))), cat === 'observation' ? 'staff_only' : 'parent_visible', pick(st.section.subjects).teacher.userId]);
        }
        if (chance(st.archetype === 'absent_prone' || st.archetype === 'declining' ? 0.45 : 0.1)) {
          behaviour.push([s.id, st.id, 'discipline', pick(concerns), 'Discussed with the student.', -int(1, 3), ymd(day(-int(1, 60))), chance(0.5) ? 'parent_visible' : 'staff_only', st.section.classTeacher.userId]);
        }
        if (chance(0.7)) {
          const subj = pick(st.section.subjects);
          obs.push([s.id, st.id, s.subjects[subj.code], pick([
            `${st.first} is attentive and completes work on time.`, `${st.first} asks thoughtful questions and helps others.`,
            `${st.first} is building confidence; encourage reading at home for 20 minutes a day.`, `${st.first} understands new topics quickly but rushes written work.`,
            `${st.first} works best in small groups.`, `Handwriting has improved noticeably this term.`,
          ]), 'feedback', 1, 0, subj.teacher.userId]);
        }
        if (st.archetype === 'struggling' || st.archetype === 'declining') {
          const subj = st.section.subjects.find((x) => x.code === 'MATH') || st.section.subjects[0];
          obs.push([s.id, st.id, s.subjects[subj.code], `Recommend extra practice in ${subj.code === 'MATH' ? 'fractions and multiplication' : 'core topics'}; consider the after-school support club on Wednesdays.`,
            'support_recommendation', 1, 0, subj.teacher.userId]);
        }
        if (s.counselorUser && (st.archetype === 'absent_prone' || (st.archetype === 'declining' && chance(0.5)))) {
          obs.push([s.id, st.id, null, 'Counselling session held. Student shared worries about friendships; follow-up planned in two weeks.', 'counseling', 0, 1, s.counselorUser]);
        }
      }
      if (behaviour.length) await bulkInsert(conn, `INSERT INTO behavior_records (school_id, student_id, category, title, description, points, record_date, visibility, recorded_by) VALUES ?`, behaviour);
      if (obs.length) await bulkInsert(conn, `INSERT INTO teacher_observations (school_id, student_id, subject_id, observation, observation_type, is_parent_visible, is_confidential, recorded_by) VALUES ?`, obs);
      const awards: [string, string][] = [['Spelling Bee – Class Champion', 'academic'], ['Football tournament – Player of the Match', 'sports'], ['Star Reader of the Month', 'academic'],
        ['Perfect Attendance – Term 1', 'attendance'], ['Inter-school Chess – 2nd place', 'competition'], ['Class Monitor', 'leadership'], ['Community clean-up volunteer', 'community'],
        ['Choir solo performance', 'arts'], ['Coding club – best project', 'academic'], ['100 m sprint – Gold', 'sports']];
      const ach: unknown[][] = [];
      for (const st of list) {
        if (!chance(st.archetype === 'strong' ? 0.35 : 0.1)) continue;
        const [title, cat] = pick(awards);
        ach.push([s.id, st.id, title, `Awarded to ${st.first} ${st.last}.`, ymd(day(-int(3, 100))), cat, 1, st.section.classTeacher.userId]);
      }
      if (ach.length) await bulkInsert(conn, `INSERT INTO student_achievements (school_id, student_id, title, description, achievement_date, category, is_parent_visible, recorded_by) VALUES ?`, ach);
      return behaviour.length + obs.length + ach.length;
    }

    async function portfolios(s: School, list: Student[], share: number) {
      let n = 0;
      for (const st of list) {
        if (!chance(share)) continue;
        const port = (await queryOne<{ id: number }>(`SELECT id FROM portfolios WHERE student_id = ?`, [st.id], conn))!.id;
        for (let i = 0; i < int(1, 3); i++) {
          const subj = pick(st.section.subjects);
          const type = pick(['image', 'image', 'text', 'project', 'pdf'] as const);
          const status = pick(['published', 'published', 'reviewed', 'draft'] as const);
          const title = type === 'image' ? pick(['My painting', 'Science fair poster', 'Clay model photo', 'Nature walk drawing']) : type === 'pdf' ? pick(['Book review', 'Research report', 'Lab write-up'])
            : type === 'project' ? pick(['Volcano model', 'Recycled robot', 'Town map project', 'Weather station']) : pick(['My summer story', 'Poem: The Sea', 'Reflection on the class trip']);
          const submitter = st.userId || subj.teacher.userId;
          const item = (await execute(
            `INSERT INTO portfolio_items (portfolio_id, subject_id, item_type, title, description, status, submitted_by, reviewed_by, reviewed_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
            [port, s.subjects[subj.code], type, title, `${title} by ${st.first}.`, status, submitter, status === 'draft' ? null : subj.teacher.userId,
              status === 'draft' ? null : at(-int(1, 40), 15), at(-int(5, 80), 13)], conn,
          )).insertId;
          if (type === 'image' || type === 'pdf') {
            const buf = type === 'image' ? artworkPng(item) : await makePdf(title, [`Author: ${st.first} ${st.last}`, 'This piece of work was added to the portfolio as sample data.']);
            const fid = await file('portfolio', `${slug(title)}.${type === 'image' ? 'png' : 'pdf'}`, buf, s.id, submitter, 'portfolio_item', item);
            await execute(`UPDATE portfolio_items SET file_id = ? WHERE id = ?`, [fid, item], conn);
          }
          if (status !== 'draft' && chance(0.6)) {
            await execute(`INSERT INTO portfolio_comments (portfolio_item_id, user_id, comment) VALUES (?,?,?)`, [item, subj.teacher.userId, pick(['Lovely work!', 'Great use of colour.', 'Well researched.', 'Very creative idea.'])], conn);
            if (st.guardians[0] && chance(0.5)) await execute(`INSERT INTO portfolio_comments (portfolio_item_id, user_id, comment) VALUES (?,?,?)`, [item, st.guardians[0].userId, 'We are so proud of you!'], conn);
          }
          n++;
        }
      }
      return n;
    }

    async function conversations(s: School, list: Student[], count: number) {
      const topics: [string, string[]][] = [
        ['Homework question', ['Hello, my child is unsure about the last homework. Could you explain question 4?', 'Of course — question 4 asks for the area, not the perimeter. I will go over it in class tomorrow.', 'Thank you so much!']],
        ['Upcoming test', ['Good evening. Which topics will the next test cover?', 'Chapters 3 and 4, with a focus on the practice sheets we did last week.', 'Great, we will revise those this weekend.', 'Sounds good. Good luck!']],
        ['Absence next week', ['Hi, we will be travelling next Thursday and Friday for a family wedding.', 'Thank you for letting me know. Please submit the absence explanation in the system and I will share the class work.']],
        ['Progress update', ['Could we get an update on how things are going this term?', 'Overall good progress. Reading has improved a lot; maths needs a bit more practice at home.', 'Any resources you recommend?', 'I will send a list of practice websites tomorrow.', 'Thank you!']],
        ['Lost jumper', ['My son lost his blue school jumper — has anyone handed it in?', 'I have checked lost property; there is one with no name. I will send it home with him today.']],
        ['Lunch allergy', ['Just a reminder that my daughter has a peanut allergy — the class party is on Friday.', 'Noted, thank you. We will make sure all snacks are nut free.']],
        ['Behaviour concern', ['Hello, I would like to talk about an incident in class today.', 'Thank you for reaching out. Would a short call tomorrow at 15:30 work?', 'Yes, that works.']],
      ];
      let made = 0;
      const candidates = list.filter((x) => x.guardians.some((g) => g.status === 'active') && x.status === 'active');
      for (let i = 0; i < count && candidates.length; i++) {
        const st = candidates[(i * 7) % candidates.length];
        const g = st.guardians.find((x) => x.status === 'active')!;
        const teacher = chance(0.6) ? st.section.classTeacher : pick(st.section.subjects).teacher;
        const [subject, lines] = topics[i % topics.length];
        const start = -int(2, 70);
        const parentStarts = chance(0.8);
        const nLines = chance(0.15) ? 1 : lines.length;
        const last = at(start + nLines - 1, int(8, 20), int(0, 59));
        const conv = (await execute(`INSERT INTO conversations (school_id, subject, student_id, created_by, last_message_at, created_at) VALUES (?,?,?,?,?,?)`,
          [s.id, `${subject} – ${st.first}`, st.id, parentStarts ? g.userId : teacher.userId, last, at(start, 9)], conn)).insertId;
        const unreadForParent = chance(0.3);
        await execute(`INSERT INTO conversation_participants (conversation_id, user_id, last_read_at) VALUES (?,?,?),(?,?,?)`,
          [conv, g.userId, unreadForParent ? at(start, 10) : last, conv, teacher.userId, chance(0.25) ? at(start, 10) : last], conn);
        let lastMsg = 0;
        for (let k = 0; k < nLines; k++) {
          const sender = (k % 2 === 0) === parentStarts ? g.userId : teacher.userId;
          lastMsg = (await execute(`INSERT INTO messages (conversation_id, sender_id, body, created_at) VALUES (?,?,?,?)`, [conv, sender, lines[k], at(start + k, int(8, 20), int(0, 59))], conn)).insertId;
        }
        if (i % 9 === 4) {
          const buf = await makePdf('Practice resources', ['- Times tables game: practice 10 minutes a day', '- Library: "Maths Adventures" series', '- Worksheet pack attached to the class page']);
          const fid = await file('message', 'practice-resources.pdf', buf, s.id, teacher.userId, 'message', lastMsg);
          await execute(`INSERT INTO message_attachments (message_id, file_id) VALUES (?,?)`, [lastMsg, fid], conn);
        }
        made++;
      }
      return made;
    }

    async function moderationSamples(s: School) {
      const st = s.students.find((x) => !x.existing && x.guardians.some((g) => g.status === 'active'));
      if (!st) return;
      const g = st.guardians[0];
      const t = st.section.classTeacher;
      const conv = (await execute(`INSERT INTO conversations (school_id, subject, student_id, created_by, last_message_at, is_flagged) VALUES (?,?,?,?,?,1)`,
        [s.id, `Complaint about grading – ${st.first}`, st.id, g.userId, at(-2, 21)], conn)).insertId;
      await execute(`INSERT INTO conversation_participants (conversation_id, user_id, last_read_at) VALUES (?,?,?),(?,?,?)`, [conv, g.userId, at(-2, 21), conv, t.userId, at(-3, 9)], conn);
      await execute(`INSERT INTO messages (conversation_id, sender_id, body, created_at) VALUES (?,?,?,?)`, [conv, g.userId, 'Why did my child get such a low mark on the last test?', at(-3, 20)], conn);
      await execute(`INSERT INTO messages (conversation_id, sender_id, body, created_at) VALUES (?,?,?,?)`, [conv, t.userId, 'I am happy to go through the paper with you. Here are the marking criteria.', at(-3, 21)], conn);
      await execute(`INSERT INTO messages (conversation_id, sender_id, body, is_flagged, moderation_status, flagged_by, created_at) VALUES (?,?,?,1,'flagged',?,?)`,
        [conv, g.userId, 'This is ridiculous. You clearly have no idea what you are doing and should not be teaching.', t.userId, at(-2, 21)], conn);
      await execute(`INSERT INTO messages (conversation_id, sender_id, body, is_flagged, moderation_status, flagged_by, moderated_by, moderated_at, moderation_note, created_at) VALUES (?,?,?,1,'hidden',?,?,?,?,?)`,
        [conv, g.userId, '[removed message containing personal insults]', t.userId, s.adminUser, at(-1, 9), 'Hidden by administrator: abusive language.', at(-2, 22)], conn);
    }

    async function announcements(s: School) {
      const staff = await query<{ id: number }>(
        `SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
          WHERE u.school_id = ? AND r.code NOT IN ('parent','student')`, [s.id], conn,
      );
      const everyone = await query<{ id: number }>(`SELECT id FROM users WHERE school_id = ? AND status = 'active'`, [s.id], conn);
      const school: [string, string, number, number | null][] = [
        ['Welcome back to the new school year', 'We are delighted to welcome all families back. Please check that your contact details are up to date in the parent portal.', -105, null],
        ['Picture day', 'School photographs will be taken next Tuesday. Students should wear full uniform.', -70, null],
        ['Book fair this Friday', 'The library is hosting a book fair from 14:00 to 17:00. Every purchase supports our reading programme.', -40, null],
        ['Flu vaccination consent', 'The school nurse will run a vaccination clinic. Please return the consent form by Friday.', -25, -10],
        ['Parent–teacher conference sign-up', 'Booking for the Term 2 conferences opens next week. You can request a meeting with any teacher from the Meetings page.', -3, null],
      ];
      for (const [title, body, offset, expires] of school) {
        const a = (await execute(`INSERT INTO announcements (school_id, title, body, audience, created_by, published_at, expires_at, created_at) VALUES (?,?,?, 'school', ?,?,?,?)`,
          [s.id, title, body, s.adminUser, at(offset, 9), expires === null ? null : at(expires, 23), at(offset, 9)], conn)).insertId;
        await bulkInsert(conn, `INSERT INTO announcement_recipients (announcement_id, user_id, read_at) VALUES ?`,
          everyone.filter((u) => u.id !== s.adminUser).map((u) => [a, u.id, offset < -10 && chance(0.7) ? at(offset + 1, 19) : null]));
      }
      for (const section of s.sections) {
        const recipients = new Set<number>();
        for (const st of s.students.filter((x) => x.section === section)) {
          if (st.userId) recipients.add(st.userId);
          for (const g of st.guardians) if (g.status === 'active') recipients.add(g.userId);
        }
        const [title, body] = pick([['Class trip to the science museum', 'Our class will visit the science museum. Please send a packed lunch and return the permission slip.'],
          ['Reading challenge', 'This month we are reading 20 minutes every day. Log your reading in the reading diary.'],
          ['PE kit reminder', 'PE lessons are on Mondays and Thursdays. Please make sure kit is labelled with your child\'s name.'],
          ['Class assembly', 'Our class is leading the assembly next week. Families are welcome to attend.']] as [string, string][]);
        const offset = -int(2, 45);
        const a = (await execute(`INSERT INTO announcements (school_id, title, body, audience, class_section_id, created_by, published_at, created_at) VALUES (?,?,?, 'class', ?,?,?,?)`,
          [s.id, `${section.label}: ${title}`, body, section.id, section.classTeacher.userId, at(offset, 15), at(offset, 15)], conn)).insertId;
        if (recipients.size) {
          await execute(`INSERT INTO announcement_recipients (announcement_id, user_id, read_at) VALUES ?`, [[...recipients].map((u) => [a, u, chance(0.5) ? at(offset + 1, 20) : null])], conn);
        }
      }
      const staffNote = (await execute(`INSERT INTO announcements (school_id, title, body, audience, role_code, created_by, published_at) VALUES (?,?,?, 'role', 'teacher', ?,?)`,
        [s.id, 'Staff: marks entry deadline', 'Please complete marks entry for the Term 1 final examination by Friday so results can be approved before the break.', s.principalUser, at(-5, 8)], conn)).insertId;
      await execute(`INSERT INTO announcement_recipients (announcement_id, user_id) VALUES ?`, [staff.filter((u) => u.id !== s.principalUser).map((u) => [staffNote, u.id])], conn);
    }

    async function events(s: School) {
      const list: [string, string, number, number, number, string | null, string][] = [
        ['Orientation day', 'general', -108, 9, 13, 'School Hall', 'Welcome session for new families.'],
        ['Sports day', 'activity', -62, 8, 15, 'Sports Field', 'Annual athletics competition between houses.'],
        ['Mid-term break', 'holiday', -55, 8, 15, null, 'No classes.'],
        ['Term 1 midterm examinations', 'exam', -45, 9, 12, 'Classrooms', 'Midterm examinations for all grades.'],
        ['Parent workshop: supporting reading at home', 'parent_meeting', -33, 17, 18, 'Library', 'Practical tips for parents.'],
        ['Term 1 final examinations', 'exam', -8, 9, 12, 'Classrooms', 'Final examinations.'],
        ['Winter concert', 'activity', -2, 18, 20, 'Auditorium', 'Performances by the choir and orchestra.'],
        ['Staff training day (no classes)', 'holiday', 17, 8, 15, null, 'School closed for students.'],
        ['Term 2 begins', 'general', 18, 8, 9, 'Main Campus', 'First day of Term 2.'],
        ['Parent–teacher conferences', 'parent_meeting', 25, 14, 18, 'School Hall', 'Book a slot from the Meetings page.'],
        ['Term 2 diagnostic tests', 'exam', 22, 9, 11, 'Classrooms', 'Short tests to plan Term 2 support.'],
        ['Field trip: city museum', 'activity', 33, 9, 15, 'City Museum', 'Grades 5–7.'],
        ['Science fair', 'activity', 40, 9, 15, 'Gymnasium', 'Projects judged by local scientists.'],
        ['Inter-school chess tournament', 'activity', 52, 10, 16, 'Library', null as unknown as string],
        ['Term 2 midterm examinations', 'exam', 60, 9, 12, 'Classrooms', 'Midterm examinations.'],
        ['Spring break', 'holiday', 106, 8, 15, null, 'School closed.'],
      ];
      const existing = new Set((await query<{ title: string }>(`SELECT title FROM school_events WHERE school_id = ?`, [s.id], conn)).map((r) => r.title));
      for (const [title, type, offset, h1, h2, loc, desc] of list) {
        if (existing.has(title)) continue;
        await execute(`INSERT INTO school_events (school_id, title, description, event_type, start_at, end_at, location, created_by) VALUES (?,?,?,?,?,?,?,?)`,
          [s.id, title, desc, type, at(offset, h1), at(offset, h2), loc, s.adminUser], conn);
      }
      return list.length;
    }

    async function meetings(s: School, count: number) {
      const candidates = s.students.filter((x) => !x.existing && x.guardians.some((g) => g.status === 'active') && x.status === 'active');
      const reasons = ['I would like to discuss progress in mathematics.', 'Can we talk about reading at home?', 'Concerns about friendships in class.', 'Questions about the upcoming exams.',
        'Would like to understand the recent behaviour report.', 'General progress check-in.'];
      for (let i = 0; i < count && candidates.length; i++) {
        const st = candidates[(i * 11) % candidates.length];
        const g = st.guardians.find((x) => x.status === 'active')!;
        const teacher = chance(0.5) ? st.section.classTeacher : pick(st.section.subjects).teacher;
        const status = (['requested', 'requested', 'accepted', 'accepted', 'declined', 'completed', 'completed', 'cancelled'] as const)[i % 8];
        const future = status === 'requested' || status === 'accepted';
        const when = future ? int(3, 30) : -int(3, 60);
        const byTeacher = chance(0.25);
        await execute(
          `INSERT INTO parent_meetings (school_id, parent_id, teacher_id, student_id, requested_by, reason, proposed_at, scheduled_at, status, response_note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [s.id, g.parentId, teacher.id, st.id, byTeacher ? teacher.userId : g.userId,
            byTeacher ? `I would like to meet to discuss ${st.first}'s progress this term.` : pick(reasons), at(when, int(14, 17)),
            status === 'accepted' || status === 'completed' ? at(when, int(14, 17), 30) : null, status,
            status === 'declined' ? 'I am unavailable that week; please propose another date.' : status === 'accepted' ? 'Confirmed — see you in classroom 12.' : status === 'completed' ? 'Agreed on a reading plan; review in 4 weeks.' : null,
            at(Math.min(when - int(2, 10), -1), 10)], conn,
        );
      }
    }

    async function notifications(s: School) {
      const rows: unknown[][] = [];
      for (const st of s.students.filter((x) => !x.existing)) {
        for (const g of st.guardians.filter((x) => x.status === 'active')) {
          const items: [string, string, string, string][] = [
            ['result', `Term 1 Midterm results are available for ${st.first}`, 'Open the grades tab to see marks by subject.', `/students/${st.id}?tab=grades`],
            ['homework', `New homework for ${st.first}: ${pick(Object.values(HOMEWORK_TITLES).flat())}`, 'Due in the coming week.', `/homework`],
            ['announcement', 'Parent–teacher conference sign-up', 'Booking opens next week.', '/announcements'],
            ['event', 'Upcoming: Winter concert', 'Performances by the choir and orchestra.', '/events'],
          ];
          if (st.archetype === 'absent_prone' || st.archetype === 'declining') items.push(['attendance', `${st.first} was marked absent today`, 'Please submit an explanation if the absence was authorised.', `/attendance?studentId=${st.id}`]);
          if (st.archetype === 'declining') items.push(['progress', `${st.first}'s recent results are lower than usual`, 'Consider requesting a meeting with the class teacher.', `/students/${st.id}?tab=grades`]);
          for (const [i, [cat, title, body, link]] of items.entries()) {
            const offset = -int(0, 30);
            rows.push([g.userId, s.id, cat, title, body, link, `bulk:${st.id}:${i}`, chance(0.55) && offset < -2 ? at(offset + 1, 20) : null, at(offset, int(7, 20), int(0, 59))]);
          }
        }
      }
      for (const t of s.teachers) {
        rows.push([t.userId, s.id, 'homework', 'New homework submissions to grade', 'Several students submitted work today.', '/homework', `bulk:t${t.id}:1`, null, at(-1, 18)]);
        rows.push([t.userId, s.id, 'system', 'Marks entry deadline on Friday', 'Term 1 final examination marks are due.', '/examinations', `bulk:t${t.id}:2`, at(-4, 9), at(-5, 8)]);
      }
      rows.push([s.adminUser, s.id, 'system', 'Nightly database backup completed', 'Backup verified successfully.', '/admin', 'bulk:admin:1', null, at(-1, 2)]);
      rows.push([s.adminUser, s.id, 'message', 'A message was flagged for review', 'Open the moderation queue.', '/messages', 'bulk:admin:2', null, at(-2, 21)]);
      await bulkInsert(conn, `INSERT INTO notifications (user_id, school_id, category, title, body, link, dedupe_key, read_at, created_at) VALUES ?`, rows);
      await execute(
        `INSERT INTO notification_delivery_logs (notification_id, channel, status, error_message, attempted_at)
         SELECT id, 'in_app', 'sent', NULL, created_at FROM notifications WHERE school_id = ? AND dedupe_key LIKE 'bulk:%'`, [s.id], conn,
      );
      await execute(
        `INSERT INTO notification_delivery_logs (notification_id, channel, status, error_message, attempted_at)
         SELECT id, 'email', IF(MOD(id, 17) = 0, 'failed', 'sent'), IF(MOD(id, 17) = 0, 'SMTP 550: mailbox unavailable', NULL), created_at
           FROM notifications WHERE school_id = ? AND dedupe_key LIKE 'bulk:%' AND category IN ('attendance','result','progress')`, [s.id], conn,
      );
      return rows.length;
    }

    async function preferences(s: School) {
      const parents = s.students.flatMap((x) => x.guardians).filter((g, i, arr) => arr.findIndex((y) => y.userId === g.userId) === i);
      for (const g of parents.filter(() => chance(0.25))) {
        await execute(`INSERT IGNORE INTO notification_preferences (user_id, category, in_app, email, sms) VALUES (?,?,1,0,0),(?,?,1,1,1)`, [g.userId, 'homework', g.userId, 'attendance'], conn);
      }
    }

    async function activity(s: School) {
      const users = await query<{ id: number; status: string; email: string }>(`SELECT id, status, email FROM users WHERE school_id = ?`, [s.id], conn);
      const agents = ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1',
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) Safari/605.1.15', 'Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile'];
      const rows: unknown[][] = [];
      for (const u of users) {
        if (u.status === 'pending') continue;
        const logins = /teacher|admin|principal|exams|counselor|director/.test(u.email) ? int(10, 25) : int(0, 12);
        let lastLogin: string | null = null;
        for (let i = 0; i < logins; i++) {
          const ts = at(-int(0, 60), int(6, 22), int(0, 59));
          const ip = `192.168.${int(0, 9)}.${int(2, 250)}`;
          if (chance(0.06)) rows.push([u.id, s.id, 'login', 'bad password', ip, pick(agents), 0, ts]);
          rows.push([u.id, s.id, 'login', null, ip, pick(agents), 1, ts]);
          if (!lastLogin || ts > lastLogin) lastLogin = ts;
          if (chance(0.3)) rows.push([u.id, s.id, 'logout', null, ip, pick(agents), 1, ts]);
        }
        if (u.status === 'locked') for (let i = 0; i < 5; i++) rows.push([u.id, s.id, 'login', i === 4 ? 'locked after repeated failures' : 'bad password', '203.0.113.7', pick(agents), 0, at(-1, 23, 10 + i)]);
        if (lastLogin) await execute(`UPDATE users SET last_login_at = ? WHERE id = ?`, [lastLogin, u.id], conn);
      }
      rows.push([null, null, 'login', 'unknown email', '198.51.100.23', pick(agents), 0, at(-3, 3, 12)]);
      await bulkInsert(conn, `INSERT INTO user_activity_logs (user_id, school_id, activity, details, ip_address, user_agent, success, created_at) VALUES ?`, rows);

      const audit: unknown[][] = [];
      const actions: [string, string][] = [['student.created', 'student'], ['student.updated', 'student'], ['attendance.recorded', 'attendance'], ['homework.created', 'homework'],
        ['exam.results_entered', 'examination'], ['exam.approved', 'examination'], ['exam.published', 'examination'], ['announcement.created', 'announcement'],
        ['user.password_reset', 'user'], ['parent.linked', 'parent'], ['report.requested', 'report'], ['settings.updated', 'school']];
      const staffIds = users.filter((u) => !/parent|student/.test(u.email)).map((u) => u.id);
      for (let i = 0; i < 160; i++) {
        const [action, entity] = pick(actions);
        audit.push([s.id, pick(staffIds), action, entity, String(int(1, 300)), JSON.stringify({ source: 'bulk-seed' }), `192.168.1.${int(2, 250)}`, at(-int(0, 100), int(7, 18), int(0, 59))]);
      }
      await bulkInsert(conn, `INSERT INTO audit_logs (school_id, user_id, action, entity_type, entity_id, details, ip_address, created_at) VALUES ?`, audit);
      return rows.length + audit.length;
    }

    async function timetable(s: School, sections: Section[], periods: [string, string][]) {
      const busy = new Set((await query<{ k: string }>(
        `SELECT CONCAT(teacher_id,'|',day_of_week,'|',TIME_FORMAT(start_time,'%H:%i')) AS k FROM timetable_slots WHERE school_id = ?`, [s.id], conn,
      )).map((r) => r.k));
      const taken = new Set((await query<{ k: string }>(
        `SELECT CONCAT(class_section_id,'|',day_of_week,'|',TIME_FORMAT(start_time,'%H:%i')) AS k FROM timetable_slots WHERE school_id = ?`, [s.id], conn,
      )).map((r) => r.k));
      const rows: unknown[][] = [];
      for (let dow = 1; dow <= 5; dow++) {
        for (const [pi, [start, end]] of periods.entries()) {
          for (const [si, section] of sections.entries()) {
            if (taken.has(`${section.id}|${dow}|${start}`)) continue;
            const opts = section.subjects;
            for (let k = 0; k < opts.length; k++) {
              const o = opts[(pi * 3 + dow + si + k) % opts.length];
              const key = `${o.teacher.id}|${dow}|${start}`;
              if (busy.has(key)) continue;
              busy.add(key);
              rows.push([s.id, s.yearId, section.id, s.subjects[o.code], o.teacher.id, dow, start, end, o.code === 'PE' ? 'Sports Hall' : o.code === 'ICT' ? 'Computer Lab' : o.code === 'SCI' ? 'Science Lab' : `Room ${100 + section.id}`]);
              break;
            }
          }
        }
      }
      if (rows.length) await bulkInsert(conn, `INSERT INTO timetable_slots (school_id, academic_year_id, class_section_id, subject_id, teacher_id, day_of_week, start_time, end_time, room) VALUES ?`, rows);
    }

    // =============================================================== Greenfield Academy expansion
    const g = await loadGreenfield();
    const baseStudents = g.students.slice();
    for (const [code, name, d] of [['PE', 'Physical Education', 'Arts'], ['ICT', 'Computing (ICT)', 'Sciences'], ['MUS', 'Music', 'Arts']] as [string, string, string][]) {
      g.subjects[code] = (await execute(`INSERT INTO subjects (school_id, department_id, code, name) VALUES (?,?,?,?)`, [g.id, g.dept[d], code, name], conn)).insertId;
    }
    const tByName: Record<string, Teacher> = {};
    const newStaff: [string, string, string, string, { employment?: string; userStatus?: string; mustChange?: boolean }?][] = [
      ['t4', 'Hiroshi', 'Tanaka', 'Sciences'], ['t5', 'Fatima', 'Al-Sayed', 'Sciences'], ['t6', 'Olivia', 'Brennan', 'Sciences'], ['t7', 'Kwesi', 'Boateng', 'Languages'],
      ['t8', 'Ingrid', 'Holm', 'Languages'], ['t9', 'Rafael', 'Moreno', 'Humanities'], ['t10', 'Chloé', 'Martin', 'Arts'], ['t11', 'Jamal', 'Washington', 'Arts'],
      ['t12', 'Anjali', 'Rao', 'Sciences'], ['t13', 'Peter', 'Novak', 'Languages'], ['t14', 'Lucia', 'Ferreira', 'Humanities'], ['t15', 'Samuel', 'Adeyemi', 'Sciences', { employment: 'on_leave' }],
    ];
    for (const [key, f, l, d, opts] of newStaff) tByName[key] = await addTeacher(g, `teacher${key.slice(1)}@demo.school`, f, l, d, opts);
    await addTeacher(g, 'teacher16@demo.school', 'Victor', 'Hale', 'Humanities', { employment: 'resigned', userStatus: 'inactive' });
    await addTeacher(g, 'teacher17@demo.school', 'Nadia', 'Petrova', 'Languages', { mustChange: true });
    await user(g.id, 'counselor2@demo.school', 'Ahmed', 'Siddiqui', 'counselor');
    await user(g.id, 'director2@demo.school', 'Elena', 'Kovacs', 'academic_director', { status: 'inactive' });

    const [t1, t2, t3] = g.teachers;
    const T = tByName;
    // New subjects for the original three sections.
    for (const section of g.sections) {
      await assignSubject(g, section, 'ART', T.t10);
      await assignSubject(g, section, 'PE', T.t11);
      await assignSubject(g, section, 'ICT', T.t12);
    }
    const newSections: Section[] = [];
    const layout: [string, number, string, Teacher, [string, Teacher][]][] = [
      ['Grade 3', 3, 'A', T.t13, [['MATH', T.t4], ['SCI', T.t5], ['ENG', T.t13], ['SOC', T.t14], ['ART', T.t10], ['PE', T.t11], ['MUS', T.t10]]],
      ['Grade 3', 3, 'B', T.t8, [['MATH', T.t4], ['SCI', T.t5], ['ENG', T.t8], ['SOC', T.t14], ['ART', T.t10], ['PE', T.t11], ['MUS', T.t10]]],
      ['Grade 4', 4, 'A', T.t5, [['MATH', T.t5], ['SCI', T.t6], ['ENG', T.t7], ['SOC', T.t9], ['ART', T.t10], ['PE', T.t11], ['MUS', T.t10]]],
      ['Grade 4', 4, 'B', T.t14, [['MATH', T.t4], ['SCI', T.t6], ['ENG', T.t13], ['SOC', T.t14], ['ART', T.t10], ['PE', T.t11], ['MUS', T.t10]]],
      ['Grade 5', 5, 'C', T.t7, [['MATH', t1], ['SCI', T.t6], ['ENG', T.t7], ['SOC', t3], ['ART', T.t10], ['PE', T.t11], ['ICT', T.t12]]],
      ['Grade 6', 6, 'B', T.t9, [['MATH', T.t4], ['SCI', t2], ['ENG', T.t8], ['SOC', T.t9], ['ART', T.t10], ['PE', T.t11], ['ICT', T.t12]]],
      ['Grade 7', 7, 'A', T.t6, [['MATH', T.t5], ['SCI', T.t6], ['ENG', T.t7], ['SOC', T.t9], ['ART', T.t10], ['PE', T.t11], ['ICT', T.t12]]],
      ['Grade 7', 7, 'B', T.t12, [['MATH', T.t4], ['SCI', T.t12], ['ENG', T.t8], ['SOC', t3], ['ART', T.t10], ['PE', T.t11], ['ICT', T.t12]]],
    ];
    for (const [gradeName, grade, secName, ct, subs] of layout) {
      const { gradeLevelId, classId } = await ensureClass(g, gradeName, grade);
      newSections.push(await addSection(g, gradeLevelId, classId, gradeName, secName, grade, ct, subs));
    }
    const added: Student[] = [];
    for (const section of newSections) added.push(...await addStudents(g, section, int(24, 28), { accounts: 3 }));
    // A few non-active students for status filters and transfer history.
    const leavers = added.filter((_, i) => i % 37 === 5).slice(0, 6);
    const leaverStatus = ['transferred', 'transferred', 'withdrawn', 'suspended', 'inactive', 'transferred'];
    for (const [i, st] of leavers.entries()) {
      st.status = leaverStatus[i];
      await execute(`UPDATE students SET status = ? WHERE id = ?`, [st.status, st.id], conn);
      if (st.status === 'transferred') {
        await execute(`UPDATE student_enrollments SET status = 'transferred' WHERE student_id = ?`, [st.id], conn);
        await execute(`INSERT INTO student_transfers (student_id, from_section_id, from_school_id, to_school_name, transfer_date, reason, recorded_by) VALUES (?,?,?,?,?,?,?)`,
          [st.id, st.section.id, g.id, pick(['Lakeside Primary School', 'St. Mary\'s School', 'Hilltop International']), ymd(day(-int(5, 18))), 'Family relocated to another city.', g.adminUser], conn);
      } else if (st.status === 'withdrawn') {
        await execute(`UPDATE student_enrollments SET status = 'withdrawn' WHERE student_id = ?`, [st.id], conn);
      }
    }
    // Internal section moves (still active).
    for (const st of added.filter((x) => x.status === 'active' && x.section.grade === 5).slice(0, 2)) {
      await execute(`INSERT INTO student_transfers (student_id, from_section_id, to_section_id, from_school_id, transfer_date, reason, recorded_by) VALUES (?,?,?,?,?,?,?)`,
        [st.id, g.sections[0].id, st.section.id, g.id, ymd(day(-60)), 'Moved to balance class sizes.', g.adminUser], conn);
    }
    await photos(g, [...baseStudents, ...added], 0.6);
    await documents(g, added.filter((_, i) => i % 6 === 0), 40);
    const holidays = [-55, -54];
    let attendanceRows = await attendance(g, g.students, -108, -1, holidays);
    // Today: half of the new sections already marked, the rest (and the original three) still to do.
    if (isWeekday(day(0))) {
      const doneToday = newSections.filter((_, i) => i % 2 === 0);
      attendanceRows += await attendance(g, g.students.filter((x) => doneToday.includes(x.section)), 0, 0, []);
    }
    const explained = await explanations(g, g.students, 90);

    const examRows = await query<{ id: number; name: string; status: string }>(`SELECT id, name, status FROM examinations WHERE school_id = ? ORDER BY id`, [g.id], conn);
    const examOffsets: Record<string, [number, number, number]> = {
      'Term 1 Monthly Test': [-80, 50, 0], 'Term 1 Midterm Examination': [-45, 100, 0.33], 'November Weekly Test': [-20, 20, 0.66], 'Term 1 Final Examination': [-6, 100, 1], 'Term 2 Diagnostic Test': [22, 20, 1],
    };
    let examResults = await exams(g, examRows.filter((e) => examOffsets[e.name]).map((e) => ({
      id: e.id, offset: examOffsets[e.name][0], max: examOffsets[e.name][1], progress: examOffsets[e.name][2], hasResults: e.status !== 'scheduled',
    })));
    const t2Monthly = (await execute(`INSERT INTO examinations (school_id, academic_year_id, academic_term_id, name, exam_type, weight, grading_scale_id, status, created_by) VALUES (?,?,?,?,?,?,?, 'scheduled', ?)`,
      [g.id, g.yearId, g.term2, 'Term 2 Monthly Test', 'monthly', 15, g.scale, (await queryOne<{ id: number }>(`SELECT id FROM users WHERE email = 'exams@demo.school'`, [], conn))!.id], conn)).insertId;
    await execute(`INSERT INTO examinations (school_id, academic_year_id, academic_term_id, name, exam_type, weight, grading_scale_id, status) VALUES (?,?,?,?,?,?,?, 'draft')`,
      [g.id, g.yearId, g.term2, 'Term 2 Science Practical', 'practical', 10, g.scale], conn);
    examResults += await exams(g, [{ id: t2Monthly, offset: 45, max: 50, progress: 1, hasResults: false }]);
    const assessmentRows = await assessments(g, g.sections);
    let homeworkCount = await homework(g, newSections);
    homeworkCount += await homework(g, g.sections.slice(0, 3), ['ART', 'PE', 'ICT']);
    let devRows = await development(g, added);
    devRows += await development(g, baseStudents.slice(2));
    const portfolioItems = await portfolios(g, [...baseStudents, ...added], 0.3);
    let convs = await conversations(g, added, 45);
    await moderationSamples(g);
    await announcements(g);
    await events(g);
    await meetings(g, 24);
    let notes = await notifications(g);
    await preferences(g);
    let logs = await activity(g);
    await timetable(g, newSections, [['08:30', '09:15'], ['09:20', '10:05'], ['10:30', '11:15'], ['11:20', '12:05']]);
    await timetable(g, g.sections, [['12:50', '13:35'], ['13:40', '14:25']]);

    for (const [name, code, gradeName, objectives] of [
      ['Grade 3 Mathematics', 'MATH', 'Grade 3', [['M3.1', 'Multiply and divide within 100'], ['M3.2', 'Understand fractions as numbers'], ['M3.3', 'Tell time to the nearest minute']]],
      ['Grade 4 English', 'ENG', 'Grade 4', [['E4.1', 'Refer to details when explaining a text'], ['E4.2', 'Write narratives with clear sequence'], ['E4.3', 'Use relative pronouns correctly']]],
      ['Grade 7 Computing', 'ICT', 'Grade 7', [['C7.1', 'Design simple algorithms using sequence and selection'], ['C7.2', 'Explain how data is stored in binary'], ['C7.3', 'Use technology safely and respectfully']]],
    ] as [string, string, string, [string, string][]][]) {
      const gl = (await queryOne<{ id: number }>(`SELECT id FROM grade_levels WHERE school_id = ? AND name = ?`, [g.id, gradeName], conn))!.id;
      const cu = (await execute(`INSERT INTO curricula (school_id, academic_year_id, subject_id, grade_level_id, name, description, created_by) VALUES (?,?,?,?,?,?,?)`,
        [g.id, g.yearId, g.subjects[code], gl, name, `Learning objectives for ${name}.`, g.adminUser], conn)).insertId;
      await execute(`INSERT INTO learning_objectives (curriculum_id, code, description, academic_term_id, sequence_no) VALUES ?`, [objectives.map(([oc, desc], i) => [cu, oc, desc, i < 2 ? g.term1 : g.term2, i + 1])], conn);
    }

    // AI model registry history (training jobs and evaluation metrics).
    for (const m of await query<{ id: number; code: string; version_id: number }>(
      `SELECT m.id, m.code, v.id AS version_id FROM ai_models m JOIN ai_model_versions v ON v.ai_model_id = m.id AND v.is_active = 1`, [], conn)) {
      await execute(`INSERT INTO ai_training_jobs (ai_model_id, status, started_at, finished_at, log) VALUES (?, 'completed', ?, ?, ?), (?, 'failed', ?, ?, ?)`,
        [m.id, at(-30, 2), at(-30, 2, 4), 'Trained on 1,200 synthetic records. Validation passed.', m.id, at(-60, 2), at(-60, 2, 1), 'Aborted: training data below minimum size.'], conn);
      const metrics: Record<string, [string, number][]> = {
        risk_classifier: [['accuracy', 0.874], ['precision', 0.812], ['recall', 0.779], ['f1', 0.795]],
        trend_estimator: [['r2', 0.71], ['mae', 6.42]],
        class_clusters: [['silhouette', 0.48]],
        anomaly_detector: [['contamination', 0.05], ['precision_at_k', 0.66]],
      };
      for (const [name, value] of metrics[m.code] || []) {
        await execute(`INSERT INTO ai_model_metrics (ai_model_version_id, metric_name, metric_value, segment) VALUES (?,?,?, 'validation')`, [m.version_id, name, value], conn);
      }
    }
    await execute(`INSERT INTO school_settings (school_id, setting_key, setting_value) VALUES (?, 'bulk_seeded', ?)`, [g.id, new Date().toISOString()], conn);
    console.log(`Greenfield Academy: ${g.sections.length} sections, ${g.teachers.length} teachers, ${g.students.length} students (${added.length} new).`);

    // =============================================================== Riverside International
    const r = await createRiverside();
    const [rt1, rt2, rt3, rt4] = r.teachers;
    const rSections: Section[] = [];
    for (const [gradeName, grade, secName, ct, subs] of [
      ['Year 8', 8, 'Blue', rt1, [['MATH', rt1], ['BIO', rt2], ['PHY', rt2], ['ENG', rt3], ['FRE', rt3], ['HIS', rt4]]],
      ['Year 8', 8, 'Green', rt3, [['MATH', rt1], ['BIO', rt2], ['PHY', rt2], ['ENG', rt3], ['FRE', rt3], ['HIS', rt4]]],
      ['Year 9', 9, 'Blue', rt4, [['MATH', rt1], ['BIO', rt2], ['PHY', rt2], ['ENG', rt3], ['FRE', rt3], ['HIS', rt4]]],
    ] as [string, number, string, Teacher, [string, Teacher][]][]) {
      const { gradeLevelId, classId } = await ensureClass(r, gradeName, grade);
      rSections.push(await addSection(r, gradeLevelId, classId, gradeName, secName, grade, ct, subs));
    }
    const rStudents: Student[] = [];
    for (const section of rSections) rStudents.push(...await addStudents(r, section, int(18, 22), { accounts: 2 }));
    await photos(r, rStudents, 0.4);
    attendanceRows += await attendance(r, rStudents, -108, -1, [-55]);
    await explanations(r, rStudents, 15);
    const rExam = async (name: string, type: string, offset: number, max: number, status: string, progress: number) => {
      const id = (await execute(
        `INSERT INTO examinations (school_id, academic_year_id, academic_term_id, name, exam_type, weight, grading_scale_id, status, approved_by, approved_at, published_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [r.id, r.yearId, r.term1, name, type, type === 'final' ? 40 : 25, r.scale, status, status === 'published' ? r.principalUser : null,
          status === 'published' ? at(offset + 5) : null, status === 'published' ? at(offset + 6) : null], conn,
      )).insertId;
      return { id, offset, max, progress, hasResults: status !== 'scheduled' };
    };
    examResults += await exams(r, [
      await rExam('Autumn Assessment 1', 'monthly', -75, 50, 'published', 0),
      await rExam('Autumn Midterm', 'midterm', -40, 100, 'published', 0.5),
      await rExam('Autumn End-of-Term Exam', 'final', -7, 100, 'marks_entry', 1),
    ]);
    await assessments(r, rSections);
    homeworkCount += await homework(r, rSections);
    devRows += await development(r, rStudents);
    await portfolios(r, rStudents, 0.2);
    convs += await conversations(r, rStudents, 12);
    await announcements(r);
    await events(r);
    await meetings(r, 8);
    notes += await notifications(r);
    logs += await activity(r);
    await timetable(r, rSections, [['08:00', '08:50'], ['09:00', '09:50'], ['10:10', '11:00'], ['11:10', '12:00'], ['13:00', '13:50']]);
    for (const [k, v] of [['timezone', 'UTC'], ['data_retention_days_logs', '365'], ['low_attendance_threshold', '90'], ['attendance_late_cutoff', '08:05']]) {
      await execute(`INSERT INTO school_settings (school_id, setting_key, setting_value) VALUES (?,?,?)`, [r.id, k, v], conn);
    }
    console.log(`Riverside International: ${rSections.length} sections, ${r.teachers.length} teachers, ${rStudents.length} students.`);
    students = g.students.length + rStudents.length;
    console.log(`Rows: ${attendanceRows} attendance, ${explained} explanations, ${examResults} exam results, ${assessmentRows} assessment results, ${homeworkCount} homework,`
      + ` ${devRows} development records, ${portfolioItems} portfolio items, ${convs} conversations, ${notes} notifications, ${logs} log entries.`);
  });

  if (students) await viaApi();
}

/**
 * A database reset leaves the previous run's uploads on disk with nothing pointing at them.
 * Remove files in the storage folders that no file_metadata row references.
 */
async function removeOrphanFiles() {
  const keep = new Set((await query<{ stored_name: string }>(`SELECT stored_name FROM file_metadata`)).map((r) => r.stored_name));
  let removed = 0;
  if (!fs.existsSync(env.storageRoot)) return;
  for (const dir of fs.readdirSync(env.storageRoot)) {
    const full = path.join(env.storageRoot, dir);
    if (!fs.statSync(full).isDirectory()) continue;
    for (const f of fs.readdirSync(full)) {
      if (f.startsWith('.') || keep.has(f)) continue;
      fs.unlinkSync(path.join(full, f));
      removed++;
    }
  }
  if (removed) console.log(`Removed ${removed} stored file(s) left over from an earlier database.`);
}

// ------------------------------------------------------------------------------------ API phase
/** AI analyses, recommendations and reports go through the real API so they match what the app produces. */
async function viaApi() {
  const base = process.env.API_URL || `http://localhost:${env.port}/api/v1`;
  const http = axios.create({ baseURL: base, timeout: 60000, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  try {
    await http.get('/health');
  } catch {
    console.log(`API not reachable at ${base}: skipped AI analyses and generated reports. Start the API and AI service, then run: npm run db:seed:bulk -- --api-only`);
    return;
  }
  await apiPhase(http);
}

async function apiPhase(http: ReturnType<typeof axios.create>) {
  const login = async (email: string) => {
    const res = await http.post('/auth/login', { email, password: DEMO_PASSWORD });
    return { headers: { Authorization: `Bearer ${res.data.data.accessToken}` } };
  };
  let analyses = 0; let recs = 0; let reports = 0;
  try {
    const teacher = await login('teacher1@demo.school');
    const admin = await login('admin@demo.school');
    const principal = await login('principal@demo.school');
    const ids = (await query<{ id: number; first_name: string }>(
      `SELECT s.id, s.first_name FROM students s JOIN schools sc ON sc.id = s.school_id WHERE sc.code = 'GFA' AND s.status = 'active' ORDER BY s.id`,
    )).map((r) => r.id);
    const sample = ids.filter((_, i) => i % 5 === 0 || i < 3).slice(0, 55);
    for (const id of sample) {
      try {
        await http.get(`/ai/student-analysis/${id}`, admin);
        analyses++;
        const gen = await http.post(`/ai/recommendations/${id}/generate`, {}, principal);
        const list: { id: number }[] = (gen.data && gen.data.data && (gen.data.data.recommendations || gen.data.data)) || [];
        for (const [i, rec] of (Array.isArray(list) ? list : []).entries()) {
          recs++;
          if (i % 3 === 2) continue; // leave some pending review
          const decision = i % 4 === 3 ? { action: 'reject' } : i % 5 === 4 ? { action: 'override', overrideText: 'Teacher note: focus on reading comprehension with weekly check-ins.', visibleToParent: true }
            : { action: 'approve', visibleToParent: true, visibleToStudent: i % 2 === 0 };
          await http.put(`/ai/recommendations/review/${rec.id}`, decision, i % 2 ? teacher : principal).catch(() => undefined);
        }
      } catch (e) {
        if (analyses === 0) throw e;
      }
    }
    const sections = await query<{ id: number }>(`SELECT cs.id FROM class_sections cs JOIN classes c ON c.id = cs.class_id JOIN schools s ON s.id = c.school_id WHERE s.code = 'GFA'`);
    for (const s of sections) await http.get(`/ai/class-analytics/${s.id}`, admin).catch(() => undefined);

    const types: { type: string; formats: string[]; params: string[] }[] = (await http.get('/reports/types', principal)).data.data || [];
    const exam = await queryOne<{ id: number }>(`SELECT e.id FROM examinations e JOIN schools s ON s.id = e.school_id WHERE s.code = 'GFA' AND e.status = 'published' ORDER BY e.id DESC LIMIT 1`);
    const subject = await queryOne<{ id: number }>(`SELECT sub.id FROM subjects sub JOIN schools s ON s.id = sub.school_id WHERE s.code = 'GFA' AND sub.code = 'MATH'`);
    const values: Record<string, unknown> = {
      studentId: ids[0], classSectionId: sections[0] && sections[0].id, examinationId: exam && exam.id, subjectId: subject && subject.id,
      from: new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10),
    };
    for (const t of types) {
      const params: Record<string, unknown> = {};
      for (const p of t.params || []) if (values[p] !== undefined) params[p] = values[p];
      for (const format of t.formats.slice(0, 2)) {
        await http.post('/reports', { type: t.type, format, params }, principal).then(() => { reports++; }).catch(() => undefined);
      }
    }
  } catch (e) {
    const err = e as { message: string; response?: { status: number; data?: unknown } };
    console.log(`API phase stopped early: ${err.message}${err.response ? ` (${err.response.status} ${JSON.stringify(err.response.data).slice(0, 200)})` : ''}`);
  }
  console.log(`API phase: ${analyses} AI analyses, ${recs} AI recommendations, ${reports} report requests.`);
}

if (require.main === module) {
  const apiOnly = process.argv.includes('--api-only');
  (async () => {
    if (apiOnly) {
      const http = axios.create({ baseURL: process.env.API_URL || `http://localhost:${env.port}/api/v1`, timeout: 60000, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
      await apiPhase(http);
    } else {
      await seedBulk();
    }
  })()
    .then(() => {
      console.log(`Bulk seed complete. Password for all accounts: ${DEMO_PASSWORD}`);
      return closePool();
    })
    .catch(async (err) => {
      console.error(err);
      await closePool();
      process.exit(1);
    });
}
