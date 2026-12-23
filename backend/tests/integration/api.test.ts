import request from 'supertest';
import { createApp } from '../../src/app';
import { closePool, execute, queryOne } from '../../src/database/pool';

const app = createApp();
const PASSWORD = 'Demo@12345';
const xhr = { 'X-Requested-With': 'XMLHttpRequest' };
const today = () => new Date().toISOString().slice(0, 10);

async function login(email: string, password = PASSWORD) {
  const res = await request(app).post('/api/v1/auth/login').set(xhr).send({ email, password });
  if (res.status !== 200) throw new Error(`login ${email} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.data.accessToken as string, user: res.body.data.user, cookie: res.headers['set-cookie'] as string[] };
}
const api = (token: string) => ({
  get: (url: string) => request(app).get(`/api/v1${url}`).set(xhr).set('Authorization', `Bearer ${token}`),
  post: (url: string, body: unknown = {}) => request(app).post(`/api/v1${url}`).set(xhr).set('Authorization', `Bearer ${token}`).send(body as object),
  put: (url: string, body: unknown = {}) => request(app).put(`/api/v1${url}`).set(xhr).set('Authorization', `Bearer ${token}`).send(body as object),
});

let admin: ReturnType<typeof api>;
let teacher: ReturnType<typeof api>;
let parent1: ReturnType<typeof api>;
let parent2: ReturnType<typeof api>;
let student1: ReturnType<typeof api>;
let principal: ReturnType<typeof api>;
let examOfficer: ReturnType<typeof api>;
let teacherUserId: number;

beforeAll(async () => {
  admin = api((await login('admin@demo.school')).token);
  const t = await login('teacher1@demo.school');
  teacher = api(t.token);
  teacherUserId = t.user.id;
  parent1 = api((await login('parent1@demo.school')).token);
  parent2 = api((await login('parent2@demo.school')).token);
  student1 = api((await login('student1@demo.school')).token);
  principal = api((await login('principal@demo.school')).token);
  examOfficer = api((await login('exams@demo.school')).token);
});

afterAll(async () => {
  await closePool();
});

describe('authentication (FR-002, FR-009, FR-015, SEC-005)', () => {
  it('rejects bad credentials with a generic message', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'admin@demo.school', password: 'wrong-password-1' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid email or password');
    const unknown = await request(app).post('/api/v1/auth/login').send({ email: 'nobody@demo.school', password: 'wrong-password-1' });
    expect(unknown.body.error.message).toBe('Invalid email or password');
  });

  it('locks an account after repeated failures', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(app).post('/api/v1/auth/login').send({ email: 'director@demo.school', password: 'wrong-password-1' });
    }
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'director@demo.school', password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/Too many failed attempts/);
    await execute(`UPDATE users SET locked_until = NULL, failed_login_count = 0 WHERE email = 'director@demo.school'`);
  });

  it('rotates refresh tokens and rejects reuse of the old one', async () => {
    const s = await login('teacher2@demo.school');
    const first = await request(app).post('/api/v1/auth/refresh').set(xhr).set('Cookie', s.cookie);
    expect(first.status).toBe(200);
    expect(first.body.data.accessToken).toBeTruthy();
    const reused = await request(app).post('/api/v1/auth/refresh').set(xhr).set('Cookie', s.cookie);
    expect(reused.status).toBe(401);
  });

  it('requires the X-Requested-With header on refresh (CSRF)', async () => {
    const s = await login('teacher2@demo.school');
    const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', s.cookie);
    expect(res.status).toBe(403);
  });

  it('invalidates the access token immediately on logout', async () => {
    const s = await login('teacher3@demo.school');
    expect((await api(s.token).get('/auth/me')).status).toBe(200);
    await request(app).post('/api/v1/auth/logout').set(xhr).set('Authorization', `Bearer ${s.token}`).set('Cookie', s.cookie);
    expect((await api(s.token).get('/auth/me')).status).toBe(401);
  });

  it('rejects unauthenticated access', async () => {
    expect((await request(app).get('/api/v1/students')).status).toBe(401);
    expect((await request(app).get('/api/v1/students').set('Authorization', 'Bearer not-a-token')).status).toBe(401);
  });

  it('validates input', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });
});

describe('authorization and data isolation (SEC-008..SEC-012)', () => {
  it('parents see only their own children', async () => {
    const res = await parent1.get('/students');
    expect(res.status).toBe(200);
    expect(res.body.data.map((s: { firstName: string }) => s.firstName).sort()).toEqual(['Amina', 'Liam']);
    expect((await parent2.get('/students/1/grades')).status).toBe(403);
    expect((await parent2.get('/students/2/grades')).status).toBe(200);
  });

  it('students see only themselves', async () => {
    expect((await student1.get('/students/1')).status).toBe(200);
    expect((await student1.get('/students/2')).status).toBe(403);
  });

  it('returns 404 for students outside the school', async () => {
    expect((await admin.get('/students/999999')).status).toBe(404);
  });

  it('a teacher with no assignments cannot record attendance', async () => {
    const created = await admin.post('/teachers', { email: 'new.teacher@demo.school', firstName: 'New', lastName: 'Teacher' });
    expect(created.status).toBe(201);
    expect(created.body.data.temporaryPassword).toBeTruthy();
    const t = api((await login('new.teacher@demo.school', created.body.data.temporaryPassword)).token);
    // FR-013: a temporary password must be replaced before anything else works.
    const gated = await t.get('/students');
    expect(gated.status).toBe(403);
    expect(gated.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await t.get('/auth/me')).body.data.mustChangePassword).toBe(true);
    const changed = await t.post('/auth/change-password', { currentPassword: created.body.data.temporaryPassword, newPassword: 'NewTeacher2026' });
    expect(changed.status).toBe(200);
    expect(changed.body.data.user.mustChangePassword).toBe(false);
    const res = await t.post('/attendance', { classSectionId: 1, date: today(), records: [{ studentId: 1, status: 'present' }] });
    expect(res.status).toBe(403);
    expect((await t.get('/students')).body.meta.total).toBe(0);
  });

  it('parents cannot reach staff-only endpoints', async () => {
    expect((await parent1.get('/dashboard/admin')).status).toBe(403);
    expect((await parent1.post('/students', { firstName: 'X', lastName: 'Y' })).status).toBe(403);
    expect((await parent1.get('/attendance?classSectionId=1')).status).toBe(403);
  });

  it('hides discipline records from parents (FR-126/FR-133)', async () => {
    const res = await teacher.post('/students/1/development', { kind: 'behavior', category: 'discipline', title: 'Test incident' });
    expect(res.status).toBe(201);
    const staffView = await teacher.get('/students/1/development');
    expect(staffView.body.data.behavior.some((b: { title: string }) => b.title === 'Test incident')).toBe(true);
    const parentView = await parent1.get('/students/1/development');
    expect(parentView.body.data.behavior.some((b: { title: string }) => b.title === 'Test incident')).toBe(false);
  });
});

describe('attendance (FR-075..FR-086)', () => {
  it('records attendance idempotently and notifies guardians once', async () => {
    const roster = await teacher.get(`/attendance?classSectionId=1&date=${today()}`);
    expect(roster.status).toBe(200);
    const records = roster.body.data.map((r: { studentId: number }, i: number) => ({ studentId: r.studentId, status: i === 0 ? 'late' : 'present' }));
    const first = await teacher.post('/attendance', { classSectionId: 1, date: today(), records });
    expect(first.status).toBe(200);
    expect(first.body.data.notificationsQueued).toBeGreaterThan(0);
    const second = await teacher.post('/attendance', { classSectionId: 1, date: today(), records });
    expect(second.body.data.notificationsQueued).toBe(0);
    const count = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM attendance_records WHERE class_section_id = 1 AND attendance_date = ? AND session_key = 'DAY'`, [today()]);
    expect(Number(count!.n)).toBe(records.length);
  });

  it('rejects future dates and students from other sections', async () => {
    const future = await teacher.post('/attendance', { classSectionId: 1, date: '2999-01-01', records: [{ studentId: 1, status: 'present' }] });
    expect(future.status).toBe(400);
    const wrong = await teacher.post('/attendance', { classSectionId: 1, date: today(), records: [{ studentId: 15, status: 'present' }] });
    expect(wrong.status).toBe(400);
  });

  it('lets a parent explain an absence and staff accept it', async () => {
    const att = await parent1.get('/students/1/attendance');
    const record = att.body.data.records.find((r: { status: string }) => ['late', 'absent'].includes(r.status));
    expect(record).toBeTruthy();
    const sub = await parent1.post('/attendance/explanations', { attendanceRecordId: record.id, explanation: 'Doctor appointment in the morning.' });
    expect(sub.status).toBe(201);
    expect((await parent2.post('/attendance/explanations', { attendanceRecordId: record.id, explanation: 'Not my child at all' })).status).toBe(403);
    const review = await teacher.put(`/attendance/explanations/${sub.body.data.id}`, { status: 'accepted' });
    expect(review.status).toBe(200);
    const after = await queryOne<{ status: string }>(`SELECT status FROM attendance_records WHERE id = ?`, [record.id]);
    expect(after!.status).toBe('excused');
  });
});

describe('examinations workflow (FR-113..FR-121)', () => {
  let examId: number;
  let scheduleId: number;

  it('creates an exam and schedule', async () => {
    const exam = await examOfficer.post('/examinations', { name: 'Integration Quiz', examType: 'weekly' });
    expect(exam.status).toBe(201);
    examId = exam.body.data.id;
    const subjects = await admin.get('/subjects');
    const math = subjects.body.data.find((s: { code: string }) => s.code === 'MATH');
    const sched = await examOfficer.post(`/examinations/${examId}/schedules`, { classSectionId: 1, subjectId: math.id, examDate: today(), maxMarks: 20 });
    expect(sched.status).toBe(201);
    scheduleId = sched.body.data.id;
  });

  it('rejects marks above the maximum (FR-114, DBR-008)', async () => {
    const res = await teacher.post(`/examinations/${examId}/results`, { scheduleId, results: [{ studentId: 1, marks: 25 }] });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].message).toMatch(/exceed/);
  });

  it('computes percentage and grade', async () => {
    const res = await teacher.post(`/examinations/${examId}/results`, { scheduleId, results: [{ studentId: 1, marks: 18 }, { studentId: 2, isAbsent: true }] });
    expect(res.status).toBe(200);
    const row = await queryOne<{ percentage: number; grade: string }>(`SELECT percentage, grade FROM examination_results WHERE examination_schedule_id = ? AND student_id = 1`, [scheduleId]);
    expect(row).toEqual(expect.objectContaining({ percentage: 90, grade: 'A+' }));
  });

  it('hides results from parents until published, and enforces approval roles', async () => {
    const hidden = await parent1.get('/students/1/grades');
    expect(hidden.body.data.some((g: { examinationName: string }) => g.examinationName === 'Integration Quiz')).toBe(false);
    expect((await teacher.post(`/examinations/${examId}/status`, { status: 'pending_approval' })).status).toBe(200);
    expect((await teacher.post(`/examinations/${examId}/results`, { scheduleId, results: [{ studentId: 1, marks: 1 }] })).status).toBe(400);
    expect((await teacher.post(`/examinations/${examId}/status`, { status: 'approved' })).status).toBe(403);
    expect((await principal.post(`/examinations/${examId}/status`, { status: 'published' })).status).toBe(400); // must approve first
    expect((await principal.post(`/examinations/${examId}/status`, { status: 'approved' })).status).toBe(200);
    expect((await examOfficer.post(`/examinations/${examId}/status`, { status: 'published' })).status).toBe(200);
    const visible = await parent1.get('/students/1/grades');
    expect(visible.body.data.some((g: { examinationName: string }) => g.examinationName === 'Integration Quiz')).toBe(true);
    const n = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications WHERE dedupe_key = ?`, [`exam-pub:${examId}:1`]);
    expect(Number(n!.n)).toBeGreaterThan(0);
  });
});

describe('homework (FR-087..FR-101)', () => {
  let homeworkId: number;

  it('teacher creates homework, student submits, teacher grades', async () => {
    const subjects = await admin.get('/subjects');
    const sci = subjects.body.data.find((s: { code: string }) => s.code === 'SCI');
    const due = new Date(Date.now() + 3 * 86400000).toISOString();
    const created = await teacher.post('/homework', { classSectionId: 1, subjectId: sci.id, title: 'Integration homework', dueAt: due, maxMarks: 10 });
    expect(created.status).toBe(201);
    homeworkId = created.body.data.id;
    expect(created.body.data.assigned).toBe(10);

    expect((await parent1.post(`/homework/${homeworkId}/submit`, { content: 'x' })).status).toBe(403);
    const submit = await student1.post(`/homework/${homeworkId}/submit`, { content: 'My answers' });
    expect(submit.status).toBe(200);
    expect(submit.body.data.isLate).toBe(false);

    const tooHigh = await teacher.post(`/homework/${homeworkId}/feedback`, { studentId: 1, marks: 11, feedback: 'ok' });
    expect(tooHigh.status).toBe(400);
    const graded = await teacher.post(`/homework/${homeworkId}/feedback`, { studentId: 1, marks: 9, feedback: 'Great work' });
    expect(graded.status).toBe(200);

    const parentView = await parent1.get('/students/1/homework');
    const item = parentView.body.data.find((h: { homeworkId: number }) => h.homeworkId === homeworkId);
    expect(item).toEqual(expect.objectContaining({ status: 'graded', marks: 9, feedback: 'Great work' }));
  });

  it('student sees only their own submission', async () => {
    const res = await student1.get(`/homework/${homeworkId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.submissions).toHaveLength(1);
  });
});

describe('communication (FR-148..FR-159)', () => {
  it('parents may only message connected staff', async () => {
    const adminUser = await queryOne<{ id: number }>(`SELECT id FROM users WHERE email = 'admin@demo.school'`);
    const denied = await parent1.post('/conversations', { subject: 'Hi', participantUserIds: [adminUser!.id], message: 'Hello' });
    expect(denied.status).toBe(403);
    const okRes = await parent1.post('/conversations', { subject: 'Question', participantUserIds: [teacherUserId], studentId: 1, message: 'Hello teacher' });
    expect(okRes.status).toBe(201);
    const convs = await teacher.get('/conversations');
    const conv = convs.body.data.find((c: { id: number }) => c.id === okRes.body.data.id);
    expect(conv.unreadCount).toBe(1);
    await teacher.get(`/messages?conversationId=${conv.id}`);
    const after = await teacher.get('/conversations');
    expect(after.body.data.find((c: { id: number }) => c.id === conv.id).unreadCount).toBe(0);
    expect((await parent2.get(`/messages?conversationId=${conv.id}`)).status).toBe(404);
  });
});

describe('AI governance (FR-187..FR-194)', () => {
  it('returns 503 when the AI service is unavailable rather than failing the request', async () => {
    const res = await teacher.get('/ai/student-analysis/2');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AI_UNAVAILABLE');
  });

  it('shows recommendations to parents only after teacher approval', async () => {
    const rec = await execute(
      `INSERT INTO learning_recommendations (school_id, student_id, recommendation, rationale, source, status) VALUES (1, 1, 'Read 20 minutes daily', 'test', 'ai', 'pending_review')`,
    );
    const before = await parent1.get('/ai/recommendations/1');
    expect(before.body.data.some((r: { id: number }) => r.id === rec.insertId)).toBe(false);
    expect((await parent1.put(`/ai/recommendations/review/${rec.insertId}`, { action: 'approve' })).status).toBe(403);
    const reviewed = await teacher.put(`/ai/recommendations/review/${rec.insertId}`, { action: 'override', overrideText: 'Read together 15 minutes daily', visibleToParent: true });
    expect(reviewed.status).toBe(200);
    const after = await parent1.get('/ai/recommendations/1');
    const visible = after.body.data.find((r: { id: number }) => r.id === rec.insertId);
    expect(visible.text).toBe('Read together 15 minutes daily');
    expect((await parent1.get('/ai/student-analysis/1')).status).toBe(403);
  });
});

describe('dashboards', () => {
  it('serves each role its dashboard', async () => {
    const active = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM students WHERE school_id = 1 AND status = 'active'`);
    expect((await admin.get('/dashboard/admin')).body.data.totals.students).toBe(Number(active!.n));
    expect((await teacher.get('/dashboard/teacher')).body.data.classes.length).toBeGreaterThan(0);
    const p = await parent1.get('/dashboard/parent?studentId=1');
    expect(p.body.data.selectedStudentId).toBe(1);
    expect((await parent1.get('/dashboard/parent?studentId=2')).status).toBe(403);
    expect((await student1.get('/dashboard/student')).body.data.student.id).toBe(1);
  });
});
