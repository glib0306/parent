import request from 'supertest';
import { createApp } from '../../src/app';
import { closePool, query, queryOne } from '../../src/database/pool';
import { totp } from '../../src/utils/totp';

/** Integration tests for the v1.1 completion features (see documentation/API.md "Additions"). */

const app = createApp();
const PASSWORD = 'Demo@12345';
const xhr = { 'X-Requested-With': 'XMLHttpRequest' };

async function login(email: string, password = PASSWORD, mfaCode?: string) {
  const res = await request(app).post('/api/v1/auth/login').set(xhr).send({ email, password, mfaCode });
  if (res.status !== 200) throw new Error(`login ${email} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.data.accessToken as string, user: res.body.data.user };
}
const api = (token: string) => ({
  token,
  get: (url: string) => request(app).get(`/api/v1${url}`).set(xhr).set('Authorization', `Bearer ${token}`),
  post: (url: string, body: unknown = {}) => request(app).post(`/api/v1${url}`).set(xhr).set('Authorization', `Bearer ${token}`).send(body as object),
  put: (url: string, body: unknown = {}) => request(app).put(`/api/v1${url}`).set(xhr).set('Authorization', `Bearer ${token}`).send(body as object),
  del: (url: string) => request(app).delete(`/api/v1${url}`).set(xhr).set('Authorization', `Bearer ${token}`),
  upload: (category: string, name: string, content: Buffer) => request(app).post('/api/v1/files').set(xhr).set('Authorization', `Bearer ${token}`)
    .field('category', category).attach('file', content, name),
  download: (url: string) => request(app).get(`/api/v1${url}`).set(xhr).set('Authorization', `Bearer ${token}`)
    .buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); }),
});
type Client = ReturnType<typeof api>;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 0)]);
const TXT = Buffer.from('My answer is attached here.\n');

let admin: Client;
let teacher: Client;
let teacher2: Client;
let parent1: Client;
let parent2: Client;
let student1: Client;
let otherParent: Client;
let subjectId: Record<string, number>;

beforeAll(async () => {
  admin = api((await login('admin@demo.school')).token);
  teacher = api((await login('teacher1@demo.school')).token);
  teacher2 = api((await login('teacher2@demo.school')).token);
  parent1 = api((await login('parent1@demo.school')).token);
  parent2 = api((await login('parent2@demo.school')).token);
  student1 = api((await login('student1@demo.school')).token);
  // A parent whose only child is in Grade 5-B (section 2), so unrelated to section 1 homework.
  const other = await queryOne<{ email: string }>(
    `SELECT u.email FROM student_guardians g JOIN parents p ON p.id = g.parent_id JOIN users u ON u.id = p.user_id
       JOIN student_enrollments e ON e.student_id = g.student_id
      WHERE e.class_section_id = 2 AND u.email LIKE 'parent.%' LIMIT 1`,
  );
  otherParent = api((await login(other!.email)).token);
  subjectId = Object.fromEntries((await query<{ code: string; id: number }>(`SELECT code, id FROM subjects WHERE school_id = 1`)).map((s) => [s.code, s.id]));
});

afterAll(async () => {
  await closePool();
});

describe('file uploads (FILE-001..FILE-010)', () => {
  it('accepts allowed files and rejects spoofed or executable content', async () => {
    const ok = await teacher.upload('homework', 'worksheet.pdf', PDF);
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ originalName: 'worksheet.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length });
    const spoofed = await teacher.upload('homework', 'fake.pdf', TXT);
    expect(spoofed.status).toBe(400);
    expect(spoofed.body.error.message).toMatch(/does not match/);
    expect((await teacher.upload('homework', 'virus.png', EXE)).status).toBe(400);
    expect((await teacher.upload('homework', 'tool.exe', EXE)).status).toBe(400);
    expect((await teacher.upload('nonsense', 'a.pdf', PDF)).status).toBe(400);
  });

  it('enforces who may upload and who may download', async () => {
    expect((await parent1.upload('homework', 'x.pdf', PDF)).status).toBe(403);
    const f = await teacher.upload('homework', 'private.pdf', PDF);
    const own = await teacher.download(`/files/${f.body.data.id}/download`);
    expect(own.status).toBe(200);
    expect(Buffer.compare(own.body, PDF)).toBe(0);
    expect(own.headers['content-disposition']).toMatch(/attachment/);
    expect((await parent2.get(`/files/${f.body.data.id}/download`)).status).toBe(403);
    expect((await parent2.get(`/files/999999/download`)).status).toBe(404);
  });
});

describe('attachments on homework, submissions and messages', () => {
  let homeworkId: number;

  it('attaches a worksheet to homework and student files to a submission', async () => {
    const sheet = await teacher.upload('homework', 'fractions.pdf', PDF);
    const due = new Date(Date.now() + 3 * 86400000).toISOString();
    const hw = await teacher.post('/homework', { classSectionId: 1, subjectId: subjectId.MATH, title: 'Fractions worksheet', dueAt: due, maxMarks: 10, attachmentFileId: sheet.body.data.id });
    expect(hw.status).toBe(201);
    homeworkId = hw.body.data.id;
    // The same file cannot be attached twice.
    const again = await teacher.post('/homework', { classSectionId: 1, subjectId: subjectId.MATH, title: 'Copy', dueAt: due, attachmentFileId: sheet.body.data.id });
    expect(again.status).toBe(400);

    const view = await parent1.get(`/homework/${homeworkId}?studentId=1`);
    expect(view.body.data.attachment.originalName).toBe('fractions.pdf');
    expect((await parent1.download(`/files/${sheet.body.data.id}/download`)).status).toBe(200);
    expect((await otherParent.get(`/files/${sheet.body.data.id}/download`)).status).toBe(403);

    const answer = await student1.upload('submission', 'answer.txt', TXT);
    expect(answer.status).toBe(201);
    const sub = await student1.post(`/homework/${homeworkId}/submit`, { fileIds: [answer.body.data.id] });
    expect(sub.status).toBe(200);
    const graded = await teacher.get(`/homework/${homeworkId}`);
    const mine = graded.body.data.submissions.find((s: { studentId: number }) => s.studentId === 1);
    expect(mine.files.map((f: { originalName: string }) => f.originalName)).toEqual(['answer.txt']);
    expect((await teacher.download(`/files/${answer.body.data.id}/download`)).status).toBe(200);
    expect((await parent2.get(`/files/${answer.body.data.id}/download`)).status).toBe(403);
  });

  it('requires an answer or a file to submit', async () => {
    expect((await student1.post(`/homework/${homeworkId}/submit`, {})).status).toBe(400);
  });

  it('sends attachments in messages, and moderators can hide a reported message (FR-159)', async () => {
    const teacherUser = await queryOne<{ id: number }>(`SELECT id FROM users WHERE email = 'teacher1@demo.school'`);
    const file = await parent1.upload('message', 'note.png', PNG);
    const conv = await parent1.post('/conversations', { subject: 'Photo of the project', participantUserIds: [teacherUser!.id], studentId: 1, message: 'See attached', fileIds: [file.body.data.id] });
    expect(conv.status).toBe(201);
    const msgs = await teacher.get(`/messages?conversationId=${conv.body.data.id}`);
    const msg = msgs.body.data[0];
    expect(msg.attachments[0].originalName).toBe('note.png');
    expect((await teacher.download(`/files/${file.body.data.id}/download`)).status).toBe(200);

    expect((await teacher.post(`/messages/${msg.id}/flag`)).status).toBe(200);
    expect((await parent1.get('/moderation/messages')).status).toBe(403);
    const queue = await admin.get('/moderation/messages?status=flagged');
    expect(queue.body.data.some((m: { id: number }) => m.id === msg.id)).toBe(true);
    const hidden = await admin.put(`/moderation/messages/${msg.id}`, { action: 'hide', note: 'Contains personal data' });
    expect(hidden.status).toBe(200);
    const after = await teacher.get(`/messages?conversationId=${conv.body.data.id}`);
    expect(after.body.data[0]).toMatchObject({ hidden: true, body: '[Removed by a moderator]', attachments: [] });
    expect((await teacher.get(`/files/${file.body.data.id}/download`)).status).toBe(403);
    expect((await admin.get(`/moderation/messages?status=hidden`)).body.data.some((m: { id: number }) => m.id === msg.id)).toBe(true);
  });
});

describe('portfolio (FR-134..FR-147)', () => {
  it('student drafts are reviewed and published before parents see them', async () => {
    const created = await student1.post('/students/1/portfolio', { title: 'Volcano model', itemType: 'project', description: 'Paper-mache volcano' });
    expect(created.status).toBe(201);
    expect(created.body.data.status).toBe('draft');
    const itemId = created.body.data.id;
    const hidden = await parent1.get('/students/1/portfolio');
    expect(hidden.body.data.some((i: { id: number }) => i.id === itemId)).toBe(false);
    expect((await parent1.post(`/portfolio/items/${itemId}/comments`, { comment: 'Lovely' })).status).toBe(404);
    expect((await parent1.put(`/portfolio/items/${itemId}/status`, { status: 'published' })).status).toBe(403);
    expect((await student1.put(`/portfolio/items/${itemId}/status`, { status: 'published' })).status).toBe(403);
    expect((await teacher.put(`/portfolio/items/${itemId}/status`, { status: 'published' })).status).toBe(200);
    const visible = await parent1.get('/students/1/portfolio');
    const item = visible.body.data.find((i: { id: number }) => i.id === itemId);
    expect(item.submittedBy).toBeTruthy();
    expect((await parent1.post(`/portfolio/items/${itemId}/comments`, { comment: 'So proud of you!' })).status).toBe(201);
    expect((await parent2.post('/students/1/portfolio', { title: 'x', itemType: 'text', description: 'y' })).status).toBe(403);
  });

  it('teacher uploads with a file start as reviewed', async () => {
    const f = await teacher.upload('portfolio', 'drawing.png', PNG);
    const created = await teacher.post('/students/1/portfolio', { title: 'Drawing', itemType: 'image', fileId: f.body.data.id });
    expect(created.status).toBe(201);
    expect(created.body.data.status).toBe('reviewed');
    expect((await teacher.post('/students/1/portfolio', { title: 'No file', itemType: 'image' })).status).toBe(400);
  });
});

describe('student import / export (FR-038, FR-039)', () => {
  const csv = (rows: string[]) => Buffer.from(['firstName,lastName,dateOfBirth,gender,className,sectionName,studentNo,parentEmail,parentFirstName,parentLastName,relationship', ...rows].join('\r\n'));
  const importFile = (content: Buffer, dryRun: boolean, name = 'students.csv') => request(app).post('/api/v1/students/import').set(xhr)
    .set('Authorization', `Bearer ${admin.token}`).field('dryRun', String(dryRun)).attach('file', content, name);

  it('validates every row and writes nothing when any row is invalid', async () => {
    const before = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM students`);
    const bad = await importFile(csv([
      'Imani,Okoro,2015-03-02,F,Grade 5,A,,imani.parent@example.com,Joy,Okoro,mother',
      'No,Class,2015-01-01,M,Grade 9,Z,,,,,',
      ',Missing,not-a-date,,Grade 5,A,,,,,',
    ]), false);
    expect(bad.status).toBe(200);
    expect(bad.body.data.errors.map((e: { row: number }) => e.row)).toEqual([3, 4]);
    expect(bad.body.data.created).toBe(0);
    const after = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM students`);
    expect(after!.n).toBe(before!.n);
  });

  it('previews with a dry run, then imports students and new parents', async () => {
    const file = csv([
      'Imani,Okoro,2015-03-02,F,Grade 5,A,IMP-001,imani.parent@example.com,Joy,Okoro,mother',
      'Tariq,Okoro,2016-07-09,M,Grade 5,B,IMP-002,imani.parent@example.com,Joy,Okoro,mother',
    ]);
    const dry = await importFile(file, true);
    expect(dry.body.data).toMatchObject({ dryRun: true, total: 2, valid: 2, created: 0 });
    expect(dry.body.data.preview).toHaveLength(2);
    const real = await importFile(file, false);
    expect(real.body.data).toMatchObject({ dryRun: false, created: 2, parentsCreated: 1 });
    expect(real.body.data.credentials).toHaveLength(1);
    const parentLogin = await login('imani.parent@example.com', real.body.data.credentials[0].temporaryPassword);
    expect(parentLogin.user.mustChangePassword).toBe(true);
    const dup = await importFile(file, true);
    expect(dup.body.data.errors.length).toBe(2);
    expect((await parent1.post('/students/import')).status).toBe(403);
  });

  it('exports CSV and XLSX', async () => {
    const x = await admin.download('/students/export?format=xlsx');
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    expect(x.body.slice(0, 2).toString()).toBe('PK');
    const c = await admin.get('/students/export?format=csv');
    expect(c.text).toMatch(/Student No,First Name/);
    expect((await teacher.get('/students/export')).status).toBe(403);
  });
});

describe('term comparison and report cards (FR-118, FR-122)', () => {
  it('compares terms using published results for families', async () => {
    const res = await parent1.get('/students/1/term-comparison');
    expect(res.status).toBe(200);
    expect(res.body.data[0].termName).toBe('Term 1');
    expect(res.body.data[0].subjects.length).toBeGreaterThan(0);
    expect((await parent2.get('/students/1/term-comparison')).status).toBe(403);
  });

  it('generates a report card PDF for the right people only', async () => {
    const pdf = await parent1.download('/reports/report-card/1');
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.slice(0, 5).toString()).toBe('%PDF-');
    expect((await parent2.get('/reports/report-card/1')).status).toBe(403);
  });
});

describe('reports (FR-195..FR-209, NFR-005)', () => {
  async function waitFor(client: Client, id: number) {
    for (let i = 0; i < 60; i += 1) {
      const list = await client.get('/reports?mine=true');
      const r = list.body.data.find((x: { id: number }) => x.id === id);
      if (r && (r.status === 'completed' || r.status === 'failed')) return r;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('report did not finish');
  }

  it('lists only the report types the caller may run', async () => {
    const types = (await parent1.get('/reports/types')).body.data.map((t: { type: string }) => t.type);
    expect(types).toEqual(expect.arrayContaining(['student_progress', 'report_card']));
    expect(types).not.toContain('school_performance');
    const adminTypes = (await admin.get('/reports/types')).body.data;
    expect(adminTypes).toHaveLength(10);
  });

  it('queues, generates and downloads reports in each format', async () => {
    const csvReq = await teacher.post('/reports', { type: 'attendance', format: 'csv', params: { classSectionId: 1 } });
    expect(csvReq.status).toBe(202);
    const csvDone = await waitFor(teacher, csvReq.body.data.id);
    expect(csvDone.status).toBe('completed');
    const csv = await teacher.get(`/reports/${csvReq.body.data.id}/download`);
    expect(csv.status).toBe(200);
    expect(csv.text).toMatch(/Student No,Name,Present/);

    const pdfReq = await admin.post('/reports', { type: 'school_performance', format: 'pdf', params: {} });
    expect((await waitFor(admin, pdfReq.body.data.id)).status).toBe('completed');
    const pdf = await admin.download(`/reports/${pdfReq.body.data.id}/download`);
    expect(pdf.body.slice(0, 5).toString()).toBe('%PDF-');

    const xlsxReq = await admin.post('/reports', { type: 'parent_engagement', format: 'xlsx', params: {} });
    expect((await waitFor(admin, xlsxReq.body.data.id)).status).toBe('completed');
    const xlsx = await admin.download(`/reports/${xlsxReq.body.data.id}/download`);
    expect(xlsx.body.slice(0, 2).toString()).toBe('PK');

    // Other users cannot fetch someone else's report.
    expect((await parent1.get(`/reports/${csvReq.body.data.id}/download`)).status).toBe(404);
  });

  it('checks parameters and object access before queuing', async () => {
    expect((await parent1.post('/reports', { type: 'school_performance', format: 'pdf', params: {} })).status).toBe(403);
    expect((await parent1.post('/reports', { type: 'student_progress', format: 'pdf', params: { studentId: 2 } })).status).toBe(403);
    expect((await teacher.post('/reports', { type: 'attendance', format: 'csv', params: {} })).status).toBe(400);
    expect((await teacher.post('/reports', { type: 'report_card', format: 'csv', params: { studentId: 1 } })).status).toBe(400);
    const ok = await parent1.post('/reports', { type: 'student_progress', format: 'pdf', params: { studentId: 1 } });
    expect(ok.status).toBe(202);
    expect((await waitFor(parent1, ok.body.data.id)).status).toBe('completed');
  });
});

describe('school administration', () => {
  it('reads and updates the school profile, branches and settings', async () => {
    expect((await teacher.get('/school')).body.data.code).toBe('GFA');
    expect((await teacher.put('/school', { phone: '1' })).status).toBe(403);
    const upd = await admin.put('/school', { phone: '+1 555 0199' });
    expect(upd.body.data.phone).toBe('+1 555 0199');
    const branch = await admin.post('/branches', { name: 'North Campus', address: '1 Hill St' });
    expect(branch.status).toBe(201);
    expect((await admin.put(`/branches/${branch.body.data.id}`, { isActive: false })).body.data.isActive).toBe(false);
    expect((await admin.get('/departments')).body.data.length).toBeGreaterThanOrEqual(4);
    expect((await admin.put('/settings', [{ key: 'low_attendance_threshold', value: '150' }])).status).toBe(400);
    expect((await admin.put('/settings', [{ key: 'unknown', value: 'x' }])).status).toBe(400);
    const settings = await admin.put('/settings', [{ key: 'low_attendance_threshold', value: '80' }]);
    expect(settings.body.data.find((s: { key: string }) => s.key === 'low_attendance_threshold').value).toBe('80');
  });

  it('validates grading scales', async () => {
    const overlap = await admin.post('/grading-scales', { name: 'Bad', details: [{ grade: 'P', minPercent: 0, maxPercent: 60 }, { grade: 'F', minPercent: 50, maxPercent: 100 }] });
    expect(overlap.status).toBe(400);
    const good = await admin.post('/grading-scales', { name: 'Pass/Fail', details: [{ grade: 'F', minPercent: 0, maxPercent: 49.99 }, { grade: 'P', minPercent: 50, maxPercent: 100 }] });
    expect(good.status).toBe(201);
  });

  it('searches users by name and role', async () => {
    const res = await admin.get('/users?search=okafor');
    expect(res.body.data.some((u: { email: string }) => u.email === 'teacher1@demo.school')).toBe(true);
    const parents = await admin.get('/users?role=parent&pageSize=100');
    expect(parents.body.data.every((u: { roles: string[] }) => u.roles.includes('parent'))).toBe(true);
  });

  it('lets the platform administrator onboard a school', async () => {
    const sa = api((await login('superadmin@slppcs.local')).token);
    expect((await admin.get('/schools')).status).toBe(403);
    const res = await sa.post('/schools', { code: 'RVS', name: 'Riverside School', schoolType: 'secondary', admin: { email: 'head@riverside.test', firstName: 'Ada', lastName: 'Lovelace' } });
    expect(res.status).toBe(201);
    expect(res.body.data.temporaryPassword).toBeTruthy();
    expect((await sa.get('/schools')).body.data.map((s: { code: string }) => s.code)).toEqual(expect.arrayContaining(['GFA', 'RVS']));
    const head = api((await login('head@riverside.test', res.body.data.temporaryPassword)).token);
    expect((await head.get('/students')).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await sa.post('/schools', { code: 'rvs', name: 'Dup', admin: { email: 'x@y.test', firstName: 'X', lastName: 'Y' } })).status).toBe(409);

    // A deactivated school's users cannot sign in until it is reactivated.
    const off = await sa.put(`/schools/${res.body.data.id}`, { isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.data.isActive).toBe(false);
    const refused = await request(app).post('/api/v1/auth/login').set(xhr).send({ email: 'head@riverside.test', password: res.body.data.temporaryPassword });
    expect(refused.status).toBe(401);
    expect(refused.body.error.message).toMatch(/school/i);
    await sa.put(`/schools/${off.body.data.id}`, { isActive: true });
    expect((await request(app).post('/api/v1/auth/login').set(xhr).send({ email: 'head@riverside.test', password: res.body.data.temporaryPassword })).status).toBe(200);
  });
});

describe('curriculum, timetable and rollover', () => {
  it('manages curricula and objectives', async () => {
    const list = await teacher.get('/curricula');
    expect(list.body.data.length).toBeGreaterThanOrEqual(3);
    const levels = await admin.get('/grade-levels');
    const cu = await admin.post('/curricula', { name: 'Grade 6 Mathematics', subjectId: subjectId.MATH, gradeLevelId: levels.body.data[1].id });
    expect(cu.status).toBe(201);
    expect((await admin.post(`/curricula/${cu.body.data.id}/objectives`, { code: 'M6.1', description: 'Ratios' })).status).toBe(201);
    expect((await admin.post(`/curricula/${cu.body.data.id}/objectives`, { code: 'M6.1', description: 'Again' })).status).toBe(409);
    const detail = await teacher.get(`/curricula/${cu.body.data.id}`);
    expect(detail.body.data.objectives).toHaveLength(1);
    expect((await teacher.post('/curricula', { name: 'x', subjectId: subjectId.MATH })).status).toBe(403);
    expect((await admin.del(`/curricula/objectives/${detail.body.data.objectives[0].id}`)).status).toBe(200);
  });

  it('serves timetables and rejects double bookings', async () => {
    const section = await teacher.get('/timetable?classSectionId=1');
    expect(section.body.data.length).toBe(20);
    const mine = await student1.get('/timetable');
    expect(mine.body.data.every((s: { classSectionId: number }) => s.classSectionId === 1)).toBe(true);
    expect((await parent2.get('/timetable?classSectionId=3')).status).toBe(403);
    const first = section.body.data[0];
    const clash = await admin.post('/timetable', { classSectionId: 1, subjectId: subjectId.ART || subjectId.ENG, dayOfWeek: first.dayOfWeek, startTime: first.startTime, endTime: first.endTime });
    expect(clash.status).toBe(409);
    const teacherSlot = (await teacher.get('/timetable')).body.data.find((s: { classSectionId: number }) => s.classSectionId !== 3);
    const tid = teacherSlot.teacherId;
    const teacherClash = await admin.post('/timetable', { classSectionId: 3, subjectId: subjectId.MATH, teacherId: tid, dayOfWeek: teacherSlot.dayOfWeek, startTime: teacherSlot.startTime, endTime: teacherSlot.endTime });
    expect([409]).toContain(teacherClash.status);
    const free = await admin.post('/timetable', { classSectionId: 1, subjectId: subjectId.MATH, teacherId: tid, dayOfWeek: 6, startTime: '09:00', endTime: '10:00', room: 'Lab' });
    expect(free.status).toBe(201);
    expect((await admin.post('/timetable', { classSectionId: 1, subjectId: subjectId.MATH, dayOfWeek: 6, startTime: '11:00', endTime: '10:00' })).status).toBe(400);
    expect((await admin.del(`/timetable/${free.body.data.id}`)).status).toBe(200);
  });

  it('rolls students over into the next academic year', async () => {
    const cls = await admin.post('/classes', { name: 'Rollover Test', sections: ['A', 'B'] });
    const classes = await admin.get('/classes');
    const created = classes.body.data.find((c: { id: number }) => c.id === cls.body.data.id);
    const [secA, secB] = created.sections.map((s: { id: number }) => s.id);
    const stA = await admin.post('/students', { firstName: 'Roll', lastName: 'Forward', classSectionId: secA });
    const stB = await admin.post('/students', { firstName: 'Grad', lastName: 'Uate', classSectionId: secB });
    const current = (await admin.get('/academic-years')).body.data.find((y: { isCurrent: boolean }) => y.isCurrent);
    const next = await admin.post('/academic-years', { name: 'Next Year', startDate: '2099-09-01', endDate: '2100-06-30' });
    expect(next.status).toBe(201);
    const nextCls = await admin.post('/classes', { name: 'Rollover Test 2', academicYearId: next.body.data.id, sections: ['A'] });
    const nextSections = (await admin.get(`/classes?academicYearId=${next.body.data.id}`)).body.data.find((c: { id: number }) => c.id === nextCls.body.data.id).sections;
    const bad = await admin.post(`/academic-years/${current.id}/rollover`, { targetAcademicYearId: next.body.data.id, promotions: [{ fromClassSectionId: nextSections[0].id, toClassSectionId: secA }] });
    expect(bad.status).toBe(400);
    const res = await admin.post(`/academic-years/${current.id}/rollover`, {
      targetAcademicYearId: next.body.data.id, makeCurrent: false,
      promotions: [{ fromClassSectionId: secA, toClassSectionId: nextSections[0].id }, { fromClassSectionId: secB, toClassSectionId: null }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ promoted: 1, graduated: 1 });
    const enrolled = await queryOne(`SELECT status FROM student_enrollments WHERE student_id = ? AND academic_year_id = ?`, [stA.body.data.id, next.body.data.id]);
    expect(enrolled!.status).toBe('active');
    expect((await admin.get(`/students/${stB.body.data.id}`)).body.data.status).toBe('graduated');
    // The current year did not change because makeCurrent was false.
    expect((await admin.get('/academic-years')).body.data.find((y: { isCurrent: boolean }) => y.isCurrent).id).toBe(current.id);
  });
});

describe('privacy: data export and anonymization (SEC-028)', () => {
  it('exports everything held about a student, then anonymizes them', async () => {
    const st = await admin.post('/students', { firstName: 'Erase', lastName: 'Me', classSectionId: 1, createAccount: { email: 'erase.me@demo.school' } });
    const id = st.body.data.id;
    const account = await queryOne<{ user_id: number }>(`SELECT user_id FROM students WHERE id = ?`, [id]);
    expect(account!.user_id).toBeTruthy();
    const photo = await admin.upload('student_photo', 'face.png', PNG);
    expect((await admin.put(`/students/${id}/photo`, { fileId: photo.body.data.id })).status).toBe(200);
    expect((await admin.get(`/students/${id}`)).body.data.photoFileId).toBe(photo.body.data.id);
    const doc = await admin.upload('student_document', 'birth.pdf', PDF);
    expect((await admin.post(`/students/${id}/documents`, { fileId: doc.body.data.id, title: 'Birth certificate', documentType: 'birth_certificate' })).status).toBe(201);
    expect((await admin.get(`/students/${id}/documents`)).body.data).toHaveLength(1);
    expect((await parent1.get(`/students/1/documents`)).status).toBe(403);

    const exported = await admin.get(`/students/${id}/data-export`);
    expect(exported.status).toBe(200);
    const data = JSON.parse(exported.text);
    expect(data.student.first_name).toBe('Erase');
    expect(data.files).toHaveLength(2);

    expect((await admin.post(`/students/${id}/anonymize`, { confirmStudentNo: 'WRONG' })).status).toBe(400);
    const anon = await admin.post(`/students/${id}/anonymize`, { confirmStudentNo: st.body.data.studentNo });
    expect(anon.status).toBe(200);
    const after = (await admin.get(`/students/${id}`)).body.data;
    expect(after.firstName).toBe('Former');
    expect(after.photoFileId).toBeNull();
    expect((await admin.get(`/files/${doc.body.data.id}/download`)).status).toBe(404);
    const user = await queryOne(`SELECT email, status FROM users WHERE id = ?`, [account!.user_id]);
    expect(user!.status).toBe('inactive');
    expect(user!.email).toMatch(/^anonymized-/);
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'erase.me@demo.school', password: 'x' })).status).toBe(401);
  });
});

describe('multi-factor authentication (SEC-005)', () => {
  it('enrols, requires and disables a TOTP second factor', async () => {
    const c = api((await login('counselor@demo.school')).token);
    const setup = await c.post('/auth/mfa/setup');
    expect(setup.status).toBe(200);
    expect(setup.body.data.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const secret = setup.body.data.secret as string;
    expect((await c.post('/auth/mfa/enable', { code: '000000' === totp(secret) ? '111111' : '000000' })).status).toBe(400);
    const enabled = await c.post('/auth/mfa/enable', { code: totp(secret) });
    expect(enabled.status).toBe(200);
    expect(enabled.body.data.user.mfaEnabled).toBe(true);

    const noCode = await request(app).post('/api/v1/auth/login').send({ email: 'counselor@demo.school', password: PASSWORD });
    expect(noCode.status).toBe(401);
    expect(noCode.body.error.code).toBe('MFA_REQUIRED');
    const wrong = await request(app).post('/api/v1/auth/login').send({ email: 'counselor@demo.school', password: PASSWORD, mfaCode: totp(secret, Date.now() + 10 * 60000) });
    expect(wrong.body.error.code).toBe('MFA_INVALID');
    const good = await login('counselor@demo.school', PASSWORD, totp(secret));
    expect(good.user.mfaEnabled).toBe(true);

    const c2 = api(good.token);
    expect((await c2.post('/auth/mfa/disable', { password: 'wrong' })).status).toBe(400);
    expect((await c2.post('/auth/mfa/disable', { password: PASSWORD })).status).toBe(200);
    expect((await login('counselor@demo.school')).user.mfaEnabled).toBe(false);
  });

  it('lets a school administrator reset a lost second factor', async () => {
    const c = api((await login('counselor@demo.school')).token);
    const secret = (await c.post('/auth/mfa/setup')).body.data.secret as string;
    expect((await c.post('/auth/mfa/enable', { code: totp(secret) })).status).toBe(200);
    const user = await queryOne<{ id: number }>(`SELECT id FROM users WHERE email = 'counselor@demo.school'`);

    expect((await teacher.post(`/users/${user!.id}/mfa/reset`)).status).toBe(403);
    const reset = await admin.post(`/users/${user!.id}/mfa/reset`);
    expect(reset.status).toBe(200);
    // The old session is revoked and the next sign-in needs no code.
    expect((await c.get('/auth/me')).status).toBe(401);
    expect((await login('counselor@demo.school')).user.mfaEnabled).toBe(false);
    expect((await admin.post(`/users/${user!.id}/mfa/reset`)).status).toBe(400);
    const listed = await admin.get('/users?search=counselor@demo.school');
    expect(listed.body.data[0].mfaEnabled).toBe(false);
  });
});

describe('dashboards of other users', () => {
  it('lets the administrator open a parent or teacher dashboard read-only, and nobody else', async () => {
    const p = await queryOne<{ id: number }>(`SELECT p.id FROM parents p JOIN users u ON u.id = p.user_id WHERE u.email = 'parent1@demo.school'`);
    const res = await admin.get(`/parents/${p!.id}/dashboard`);
    expect(res.status).toBe(200);
    expect(res.body.data.parent.email).toBe('parent1@demo.school');
    expect(res.body.data.children.length).toBeGreaterThan(0);
    expect((await teacher.get(`/parents/${p!.id}/dashboard`)).status).toBe(403);
    expect((await parent2.get(`/parents/${p!.id}/dashboard`)).status).toBe(403);

    const t = await queryOne<{ id: number }>(`SELECT t.id FROM teachers t JOIN users u ON u.id = t.user_id WHERE u.email = 'teacher1@demo.school'`);
    expect((await admin.get(`/teachers/${t!.id}/dashboard`)).status).toBe(200);
    expect((await teacher2.get(`/teachers/${t!.id}/dashboard`)).status).toBe(403);
  });
});

describe('teacher records', () => {
  it('updates department, qualification and employment status', async () => {
    const list = await admin.get('/teachers');
    const t = list.body.data.find((x: { email: string }) => x.email === 'teacher2@demo.school');
    const dept = await queryOne<{ id: number }>(`SELECT id FROM departments WHERE school_id = 1 ORDER BY id LIMIT 1`);
    const res = await admin.put(`/teachers/${t.id}`, { departmentId: dept!.id, qualification: 'MSc Physics', employmentStatus: 'on_leave' });
    expect(res.status).toBe(200);
    expect(res.body.data.departmentId).toBe(dept!.id);
    expect(res.body.data.employmentStatus).toBe('on_leave');
    const back = await admin.put(`/teachers/${t.id}`, { departmentId: null, employmentStatus: 'active' });
    expect(back.body.data.departmentId).toBeNull();
    expect(back.body.data.employmentStatus).toBe('active');
  });
});

describe('teacher2 sanity', () => {
  it('a teacher cannot see moderation or platform endpoints', async () => {
    expect((await teacher2.get('/moderation/messages')).status).toBe(403);
    expect((await teacher2.get('/schools')).status).toBe(403);
    expect((await teacher2.get('/settings')).status).toBe(403);
  });
});
