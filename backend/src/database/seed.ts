/**
 * Seeds roles/permissions (always) and a realistic demo school (unless --roles-only).
 * Demo data is generated deterministically relative to today so dashboards are never empty.
 * All demo accounts use the password Demo@12345.
 */
import bcrypt from 'bcryptjs';
import { PoolConnection } from 'mysql2/promise';
import { closePool, execute, query, queryOne, transaction } from './pool';
import { PERMISSIONS, ROLES } from '../models/rbac';
import { DEFAULT_SCALE, gradeFor, percentage } from '../utils/grading';

export const DEMO_PASSWORD = 'Demo@12345';

// Deterministic PRNG so every seed run produces the same data.
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261219);
const pick = <T>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const day = (offset: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const dt = (d: Date, hour = 8) => `${ymd(d)} ${String(hour).padStart(2, '0')}:00:00`;
const isWeekday = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6;

export async function seedRoles(conn: PoolConnection) {
  for (const [code, name] of Object.entries(ROLES)) {
    await execute(`INSERT INTO roles (code, name) VALUES (?,?) ON DUPLICATE KEY UPDATE name = VALUES(name)`, [code, name], conn);
  }
  for (const [code, p] of Object.entries(PERMISSIONS)) {
    await execute(`INSERT INTO permissions (code, description) VALUES (?,?) ON DUPLICATE KEY UPDATE description = VALUES(description)`, [code, p.description], conn);
    for (const role of p.roles) {
      await execute(
        `INSERT IGNORE INTO role_permissions (role_id, permission_id)
         SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = ? AND p.code = ?`, [role, code], conn,
      );
    }
  }
}

async function seedDemo(conn: PoolConnection) {
  const exists = await queryOne(`SELECT id FROM schools WHERE code = 'GFA'`, [], conn);
  if (exists) {
    console.log('Demo school already present, skipping demo data (use npm run db:reset to rebuild).');
    return;
  }
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const roleId = async (code: string) => (await queryOne<{ id: number }>(`SELECT id FROM roles WHERE code = ?`, [code], conn))!.id;

  async function user(schoolId: number | null, email: string, first: string, last: string, role: string, phone?: string) {
    const r = await execute(
      `INSERT INTO users (school_id, email, password_hash, first_name, last_name, phone, status, email_verified_at, password_changed_at)
       VALUES (?,?,?,?,?,?, 'active', UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
      [schoolId, email, hash, first, last, phone || null], conn,
    );
    await execute(`INSERT INTO user_roles (user_id, role_id) VALUES (?,?)`, [r.insertId, await roleId(role)], conn);
    return r.insertId;
  }

  await user(null, 'superadmin@slppcs.local', 'Platform', 'Administrator', 'super_admin');

  // --- school structure
  const school = (await execute(
    `INSERT INTO schools (code, name, school_type, address, phone, email, website) VALUES ('GFA','Greenfield Academy','primary','12 Elm Road, Riverside','+1 555 0100','office@demo.school','https://demo.school')`,
    [], conn,
  )).insertId;
  const branch = (await execute(`INSERT INTO school_branches (school_id, name, is_main) VALUES (?, 'Main Campus', 1)`, [school], conn)).insertId;
  const year = (await execute(
    `INSERT INTO academic_years (school_id, name, start_date, end_date, is_current) VALUES (?,?,?,?,1)`,
    [school, `${day(-110).getUTCFullYear()}-${day(-110).getUTCFullYear() + 1}`, ymd(day(-110)), ymd(day(200))], conn,
  )).insertId;
  const term1 = (await execute(`INSERT INTO academic_terms (academic_year_id, name, start_date, end_date, sequence_no) VALUES (?, 'Term 1', ?, ?, 1)`, [year, ymd(day(-110)), ymd(day(-1))], conn)).insertId;
  await execute(`INSERT INTO academic_terms (academic_year_id, name, start_date, end_date, sequence_no) VALUES (?, 'Term 2', ?, ?, 2)`, [year, ymd(day(18)), ymd(day(105))], conn);
  await execute(`INSERT INTO academic_terms (academic_year_id, name, start_date, end_date, sequence_no) VALUES (?, 'Term 3', ?, ?, 3)`, [year, ymd(day(120)), ymd(day(200))], conn);

  const scale = (await execute(`INSERT INTO grading_scales (school_id, name, is_default) VALUES (?, 'Standard A–F', 1)`, [school], conn)).insertId;
  for (const b of DEFAULT_SCALE) {
    await execute(`INSERT INTO grading_scale_details (grading_scale_id, grade, min_percent, max_percent, grade_point) VALUES (?,?,?,?,?)`,
      [scale, b.grade, b.minPercent, b.maxPercent, b.gradePoint], conn);
  }
  const types: [string, string, number][] = [['daily', 'Daily assessment', 5], ['weekly', 'Weekly test', 10], ['monthly', 'Monthly examination', 15],
    ['midterm', 'Midterm examination', 25], ['final', 'Final examination', 40], ['practical', 'Practical', 10], ['oral', 'Oral', 5], ['project', 'Project', 10]];
  for (const [code, name, w] of types) {
    await execute(`INSERT INTO assessment_types (school_id, code, name, default_weight) VALUES (?,?,?,?)`, [school, code, name, w], conn);
  }
  const dept: Record<string, number> = {};
  for (const d of ['Sciences', 'Languages', 'Humanities', 'Arts']) {
    dept[d] = (await execute(`INSERT INTO departments (school_id, name) VALUES (?,?)`, [school, d], conn)).insertId;
  }
  const subjects: Record<string, number> = {};
  for (const [code, name, d] of [['MATH', 'Mathematics', 'Sciences'], ['SCI', 'Science', 'Sciences'], ['ENG', 'English', 'Languages'],
    ['SOC', 'Social Studies', 'Humanities'], ['ART', 'Art & Design', 'Arts']] as [string, string, string][]) {
    subjects[code] = (await execute(`INSERT INTO subjects (school_id, department_id, code, name) VALUES (?,?,?,?)`, [school, dept[d], code, name], conn)).insertId;
  }
  const g5 = (await execute(`INSERT INTO grade_levels (school_id, name, level_order) VALUES (?, 'Grade 5', 5)`, [school], conn)).insertId;
  const g6 = (await execute(`INSERT INTO grade_levels (school_id, name, level_order) VALUES (?, 'Grade 6', 6)`, [school], conn)).insertId;
  const c5 = (await execute(`INSERT INTO classes (school_id, branch_id, academic_year_id, grade_level_id, name) VALUES (?,?,?,?, 'Grade 5')`, [school, branch, year, g5], conn)).insertId;
  const c6 = (await execute(`INSERT INTO classes (school_id, branch_id, academic_year_id, grade_level_id, name) VALUES (?,?,?,?, 'Grade 6')`, [school, branch, year, g6], conn)).insertId;
  const s5a = (await execute(`INSERT INTO class_sections (class_id, name, capacity) VALUES (?, 'A', 30)`, [c5], conn)).insertId;
  const s5b = (await execute(`INSERT INTO class_sections (class_id, name, capacity) VALUES (?, 'B', 30)`, [c5], conn)).insertId;
  const s6a = (await execute(`INSERT INTO class_sections (class_id, name, capacity) VALUES (?, 'A', 30)`, [c6], conn)).insertId;
  const sections = [s5a, s5b, s6a];

  // --- staff
  const adminUser = await user(school, 'admin@demo.school', 'Amara', 'Nwosu', 'school_admin', '+1 555 0101');
  const principalUser = await user(school, 'principal@demo.school', 'David', 'Mensah', 'principal');
  await user(school, 'director@demo.school', 'Lena', 'Fischer', 'academic_director');
  await user(school, 'exams@demo.school', 'Omar', 'Haddad', 'exam_officer');
  await user(school, 'counselor@demo.school', 'Grace', 'Kim', 'counselor');

  async function teacher(email: string, first: string, last: string, no: string, department: string) {
    const u = await user(school, email, first, last, 'teacher');
    const t = (await execute(`INSERT INTO teachers (school_id, user_id, employee_no, department_id, qualification, hire_date) VALUES (?,?,?,?,?,?)`,
      [school, u, no, dept[department], 'B.Ed.', ymd(day(-900))], conn)).insertId;
    return { userId: u, id: t };
  }
  const t1 = await teacher('teacher1@demo.school', 'Tunde', 'Okafor', 'EMP-0001', 'Sciences');
  const t2 = await teacher('teacher2@demo.school', 'Sarah', 'Lindqvist', 'EMP-0002', 'Languages');
  const t3 = await teacher('teacher3@demo.school', 'Miguel', 'Santos', 'EMP-0003', 'Humanities');

  async function assign(t: { id: number }, section: number, subject: string | null, classTeacher = false) {
    await execute(`INSERT INTO teacher_assignments (teacher_id, class_section_id, subject_id, academic_year_id, is_class_teacher) VALUES (?,?,?,?,?)`,
      [t.id, section, subject ? subjects[subject] : null, year, classTeacher ? 1 : 0], conn);
    if (classTeacher) await execute(`UPDATE class_sections SET class_teacher_id = ? WHERE id = ?`, [t.id, section], conn);
  }
  await assign(t1, s5a, null, true); await assign(t1, s5a, 'MATH'); await assign(t1, s5a, 'SCI');
  await assign(t1, s5b, 'MATH'); await assign(t1, s5b, 'SCI'); await assign(t1, s6a, 'MATH');
  await assign(t2, s6a, null, true); await assign(t2, s5a, 'ENG'); await assign(t2, s5b, 'ENG'); await assign(t2, s6a, 'ENG'); await assign(t2, s6a, 'SCI');
  await assign(t3, s5b, null, true); await assign(t3, s5a, 'SOC'); await assign(t3, s5b, 'SOC'); await assign(t3, s6a, 'SOC');
  const sectionSubjects: Record<number, { code: string; teacher: { id: number; userId: number } }[]> = {
    [s5a]: [{ code: 'MATH', teacher: t1 }, { code: 'SCI', teacher: t1 }, { code: 'ENG', teacher: t2 }, { code: 'SOC', teacher: t3 }],
    [s5b]: [{ code: 'MATH', teacher: t1 }, { code: 'SCI', teacher: t1 }, { code: 'ENG', teacher: t2 }, { code: 'SOC', teacher: t3 }],
    [s6a]: [{ code: 'MATH', teacher: t1 }, { code: 'SCI', teacher: t2 }, { code: 'ENG', teacher: t2 }, { code: 'SOC', teacher: t3 }],
  };
  const classTeacher: Record<number, { id: number; userId: number }> = { [s5a]: t1, [s5b]: t3, [s6a]: t2 };

  // --- students & guardians
  const firstNames = ['Liam', 'Ava', 'Noah', 'Mia', 'Ethan', 'Zara', 'Lucas', 'Aisha', 'Mateo', 'Chloe', 'Kofi', 'Yuki', 'Leo', 'Nadia', 'Samuel',
    'Ivy', 'Arjun', 'Elena', 'Omar', 'Hana', 'Felix', 'Maya', 'Jonah', 'Sofia', 'Daniel', 'Amina', 'Theo', 'Lila', 'Ravi', 'Emma'];
  const lastNames = ['Adams', 'Bello', 'Chen', 'Diaz', 'Evans', 'Farah', 'Garcia', 'Hughes', 'Ibrahim', 'Johnson', 'Kowalski', 'Lopez', 'Mbeki', 'Novak', 'Osei',
    'Patel', 'Quinn', 'Rossi', 'Silva', 'Tanaka', 'Usman', 'Vargas', 'Walker', 'Xu', 'Yilmaz', 'Zimmer', 'Asante', 'Brooks', 'Costa', 'Dubois'];

  interface S { id: number; first: string; last: string; section: number; ability: number; drift: number; attendance: number; homeworkRate: number; userId: number | null }
  const students: S[] = [];
  for (let i = 0; i < 30; i += 1) {
    const section = sections[Math.floor(i / 10)];
    const first = firstNames[i];
    const last = lastNames[i];
    // Student 0 = student1 account (steady, strong). Student 1 = parent2's child: declining, absent more often.
    const profile = i === 1 ? { ability: 68, drift: -9, attendance: 0.82, homeworkRate: 0.55 }
      : i === 0 ? { ability: 84, drift: 2, attendance: 0.97, homeworkRate: 0.95 }
        : { ability: 55 + rand() * 38, drift: (rand() - 0.45) * 6, attendance: 0.88 + rand() * 0.11, homeworkRate: 0.7 + rand() * 0.3 };
    const userId = i === 0 ? await user(school, 'student1@demo.school', first, last, 'student') : null;
    const id = (await execute(
      `INSERT INTO students (school_id, user_id, student_no, first_name, last_name, date_of_birth, gender, admission_date, admission_no)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [school, userId, `STU-${day(0).getUTCFullYear()}-${String(i + 1).padStart(4, '0')}`, first, last,
        `${section === s6a ? 2015 : 2016}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}`,
        i % 2 ? 'female' : 'male', ymd(day(-110)), `ADM-${1000 + i}`], conn,
    )).insertId;
    await execute(`INSERT INTO student_enrollments (student_id, academic_year_id, class_section_id, roll_no, enrolled_on) VALUES (?,?,?,?,?)`,
      [id, year, section, String((i % 10) + 1), ymd(day(-110))], conn);
    await execute(`INSERT INTO portfolios (student_id) VALUES (?)`, [id], conn);
    students.push({ id, first, last, section, userId, ...profile });
  }

  async function parent(email: string, first: string, last: string, children: [number, string, boolean][]) {
    const u = await user(school, email, first, last, 'parent', `+1 555 0${200 + Math.floor(rand() * 700)}`);
    const p = (await execute(`INSERT INTO parents (school_id, user_id, occupation, is_verified, verified_at) VALUES (?,?,?,1,UTC_TIMESTAMP())`,
      [school, u, pick(['Engineer', 'Nurse', 'Accountant', 'Teacher', 'Designer', 'Shop owner'])], conn)).insertId;
    for (const [studentIdx, rel, primary] of children) {
      await execute(`INSERT INTO student_guardians (student_id, parent_id, relationship, is_primary, is_emergency_contact, verified_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP())`,
        [students[studentIdx].id, p, rel, primary ? 1 : 0, primary ? 1 : 0], conn);
    }
    return { id: p, userId: u };
  }
  // parent1: two children (Liam in 5A and Ivy in 6A); parent2: Ava in 5A (the struggling student).
  const p1 = await parent('parent1@demo.school', 'Ruth', students[0].last, [[0, 'mother', true], [25, 'mother', true]]);
  await execute(`UPDATE students SET last_name = ? WHERE id = ?`, [students[0].last, students[25].id], conn);
  students[25].last = students[0].last;
  const p2 = await parent('parent2@demo.school', 'James', students[1].last, [[1, 'father', true]]);
  for (let i = 2; i < 30; i += 1) {
    if (i === 25) continue;
    await parent(`parent.${students[i].first.toLowerCase()}.${students[i].last.toLowerCase()}@demo.school`, pick(['Anne', 'Peter', 'Fatima', 'Carlos', 'Mei', 'John', 'Priya', 'Kwame']), students[i].last,
      [[i, pick(['mother', 'father', 'legal_guardian']), true]]);
  }

  // --- attendance: last 45 days of weekdays
  const attendanceRows: unknown[][] = [];
  for (let offset = -45; offset <= -1; offset += 1) {
    const d = day(offset);
    if (!isWeekday(d)) continue;
    for (const s of students) {
      const r = rand();
      // Ava's attendance worsens recently (three-day absence streak just before today).
      let status = r < s.attendance ? (rand() < 0.06 ? 'late' : 'present') : pick(['absent', 'absent', 'sick_leave', 'excused']);
      if (s === students[1] && offset >= -5 && offset <= -1 && isWeekday(d)) status = offset >= -3 ? 'absent' : status;
      attendanceRows.push([school, s.id, s.section, null, ymd(d), 'DAY', status, null, classTeacher[s.section].userId]);
    }
  }
  for (let i = 0; i < attendanceRows.length; i += 500) {
    await execute(`INSERT INTO attendance_records (school_id, student_id, class_section_id, subject_id, attendance_date, session_key, status, remarks, recorded_by) VALUES ?`,
      [attendanceRows.slice(i, i + 500)], conn);
  }

  // --- examinations
  const examDefs: { name: string; type: string; offset: number; status: string; max: number }[] = [
    { name: 'Term 1 Monthly Test', type: 'monthly', offset: -80, status: 'published', max: 50 },
    { name: 'Term 1 Midterm Examination', type: 'midterm', offset: -45, status: 'published', max: 100 },
    { name: 'November Weekly Test', type: 'weekly', offset: -20, status: 'published', max: 20 },
    { name: 'Term 1 Final Examination', type: 'final', offset: -6, status: 'pending_approval', max: 100 },
  ];
  const subjectBias: Record<string, number> = { MATH: -3, SCI: 1, ENG: 3, SOC: 0 };
  for (const [ei, e] of examDefs.entries()) {
    const exam = (await execute(
      `INSERT INTO examinations (school_id, academic_year_id, academic_term_id, name, exam_type, weight, grading_scale_id, status, approved_by, approved_at, published_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [school, year, term1, e.name, e.type, e.type === 'final' ? 40 : e.type === 'midterm' ? 30 : 15, scale, e.status,
        e.status === 'published' ? principalUser : null, e.status === 'published' ? dt(day(e.offset + 4)) : null, e.status === 'published' ? dt(day(e.offset + 5)) : null], conn,
    )).insertId;
    for (const section of sections) {
      for (const subj of sectionSubjects[section]) {
        const sched = (await execute(
          `INSERT INTO examination_schedules (examination_id, class_section_id, subject_id, exam_date, start_time, end_time, max_marks, pass_marks) VALUES (?,?,?,?,?,?,?,?)`,
          [exam, section, subjects[subj.code], ymd(day(e.offset + sectionSubjects[section].indexOf(subj))), '09:00', '10:30', e.max, e.max * 0.5], conn,
        )).insertId;
        const resultRows: unknown[][] = [];
        for (const s of students.filter((x) => x.section === section)) {
          const progress = ei / (examDefs.length - 1); // 0..1 through the term
          let pct = s.ability + subjectBias[subj.code] + s.drift * progress * 3 + (rand() - 0.5) * 12;
          if (s === students[1] && subj.code === 'MATH') pct -= 10 * progress * 2; // math decline for the AI demo
          pct = clamp(pct, 12, 100);
          const absent = rand() < 0.02;
          const marks = absent ? null : Math.round((pct / 100) * e.max * 2) / 2;
          const p = marks === null ? null : percentage(marks, e.max);
          resultRows.push([sched, s.id, marks, p, p === null ? null : gradeFor(p), absent ? 1 : 0, subj.teacher.userId]);
        }
        await execute(
          `INSERT INTO examination_results (examination_schedule_id, student_id, marks, percentage, grade, is_absent, recorded_by) VALUES ?`,
          [resultRows], conn,
        );
      }
    }
  }
  // Upcoming exam (scheduled, no results) so dashboards show "upcoming".
  const upcoming = (await execute(
    `INSERT INTO examinations (school_id, academic_year_id, name, exam_type, weight, grading_scale_id, status) VALUES (?,?,?,?,?,?, 'scheduled')`,
    [school, year, 'Term 2 Diagnostic Test', 'weekly', 10, scale], conn,
  )).insertId;
  for (const section of sections) {
    for (const subj of sectionSubjects[section].slice(0, 2)) {
      await execute(`INSERT INTO examination_schedules (examination_id, class_section_id, subject_id, exam_date, start_time, max_marks, pass_marks) VALUES (?,?,?,?,?,?,?)`,
        [upcoming, section, subjects[subj.code], ymd(day(22 + sectionSubjects[section].indexOf(subj))), '09:00', 20, 10], conn);
    }
  }

  // --- homework: past (graded/submitted/missing) and upcoming
  const hwTitles: Record<string, string[]> = {
    MATH: ['Fractions practice sheet', 'Decimals word problems', 'Geometry: angles worksheet', 'Mental maths challenge'],
    SCI: ['Water cycle diagram', 'Plant growth observation log', 'States of matter quiz'],
    ENG: ['Book report: chapter 1–3', 'Persuasive paragraph', 'Spelling list week 9'],
    SOC: ['Map of our region', 'Interview a community helper'],
  };
  for (const section of sections) {
    for (const subj of sectionSubjects[section]) {
      const titles = hwTitles[subj.code];
      for (const [hi, title] of titles.entries()) {
        const dueOffset = hi === titles.length - 1 ? 3 + hi : -35 + hi * 9; // last one is upcoming
        const due = day(dueOffset);
        const max = 10;
        const hw = (await execute(
          `INSERT INTO homework (school_id, class_section_id, subject_id, teacher_id, title, description, assigned_date, due_at, max_marks, target) VALUES (?,?,?,?,?,?,?,?,?, 'class')`,
          [school, section, subjects[subj.code], subj.teacher.id, title, `Complete "${title}" and submit before the deadline.`, ymd(day(dueOffset - 6)), dt(due, 16), max], conn,
        )).insertId;
        const plan = students.filter((x) => x.section === section).map((s) => {
          const past = dueOffset < 0;
          const done = past ? rand() < s.homeworkRate : s === students[0] && rand() < 0.5;
          const late = done && rand() < 0.1;
          const graded = done && past && dueOffset < -3;
          const status = !done ? 'assigned' : graded ? 'graded' : late ? 'late' : 'submitted';
          return { s, done, late, graded, status };
        });
        await execute(`INSERT INTO homework_assignments (homework_id, student_id, status) VALUES ?`, [plan.map((x) => [hw, x.s.id, x.status])], conn);
        const ids = new Map((await query<{ id: number; student_id: number }>(`SELECT id, student_id FROM homework_assignments WHERE homework_id = ?`, [hw], conn)).map((r) => [r.student_id, r.id]));
        const subRows = plan.filter((x) => x.done).map(({ s, late, graded }) => [
          ids.get(s.id), 'Submitted work (demo).', dt(day(Math.min(dueOffset + (late ? 1 : -1), -1)), 15), late ? 1 : 0,
          graded ? clamp(Math.round(((s.ability + (rand() - 0.5) * 20) / 100) * max), 2, max) : null,
          graded ? pick(['Good effort — show all your working next time.', 'Excellent work!', 'Well organised answer.', 'Review the examples from class and try again.']) : null,
          graded ? subj.teacher.userId : null, graded ? dt(day(dueOffset + 2), 17) : null,
        ]);
        if (subRows.length) {
          await execute(`INSERT INTO homework_submissions (homework_assignment_id, content, submitted_at, is_late, marks, feedback, graded_by, graded_at) VALUES ?`, [subRows], conn);
        }
      }
    }
  }

  // --- development, feedback, achievements, portfolio
  for (const s of students) {
    if (rand() < 0.7) {
      await execute(`INSERT INTO behavior_records (school_id, student_id, category, title, description, points, record_date, visibility, recorded_by) VALUES (?,?,?,?,?,?,?,?,?)`,
        [school, s.id, pick(['positive', 'participation', 'cooperation', 'leadership']), pick(['Helped a classmate', 'Great participation in discussion', 'Led the group project', 'Kind and respectful']),
          null, 2, ymd(day(-Math.floor(rand() * 40) - 1)), 'parent_visible', classTeacher[s.section].userId], conn);
    }
    await execute(`INSERT INTO teacher_observations (school_id, student_id, subject_id, observation, observation_type, is_parent_visible, recorded_by) VALUES (?,?,?,?, 'feedback', 1, ?)`,
      [school, s.id, subjects.ENG, pick(['Reads fluently and asks thoughtful questions.', 'Is building confidence when speaking in class.', 'Written work is neat; keep expanding vocabulary.']), t2.userId], conn);
  }
  await execute(`INSERT INTO teacher_observations (school_id, student_id, subject_id, observation, observation_type, is_parent_visible, recorded_by) VALUES (?,?,?,?, 'feedback', 1, ?)`,
    [school, students[1].id, subjects.MATH, 'Ava understands new topics in class but has missed several homework tasks; extra practice with fractions would help.', t1.userId], conn);
  await execute(`INSERT INTO behavior_records (school_id, student_id, category, title, description, record_date, visibility, recorded_by) VALUES (?,?,?,?,?,?,?,?)`,
    [school, students[7].id, 'discipline', 'Disruption during assembly', 'Discussed with student; parents not yet informed.', ymd(day(-12)), 'staff_only', t1.userId], conn);
  for (const [si, title, cat] of [[0, 'Mathematics Olympiad – School Round Winner', 'academic'], [25, 'Art Exhibition Featured Piece', 'arts'], [4, 'Perfect Attendance – October', 'attendance'], [12, 'Science Fair Runner-up', 'academic']] as [number, string, string][]) {
    await execute(`INSERT INTO student_achievements (school_id, student_id, title, achievement_date, category, recorded_by) VALUES (?,?,?,?,?,?)`,
      [school, students[si].id, title, ymd(day(-Math.floor(rand() * 50) - 3)), cat, t1.userId], conn);
  }
  const port0 = await queryOne<{ id: number }>(`SELECT id FROM portfolios WHERE student_id = ?`, [students[0].id], conn);
  const item = (await execute(`INSERT INTO portfolio_items (portfolio_id, subject_id, item_type, title, description, status, submitted_by, reviewed_by, reviewed_at) VALUES (?,?,?,?,?, 'published', ?, ?, UTC_TIMESTAMP())`,
    [port0!.id, subjects.SCI, 'project', 'Solar System Model', 'A scale model of the solar system built from recycled materials.', students[0].userId, t1.userId], conn)).insertId;
  await execute(`INSERT INTO portfolio_comments (portfolio_item_id, user_id, comment) VALUES (?,?,?)`, [item, t1.userId, 'Fantastic attention to scale and detail!'], conn);
  await execute(`INSERT INTO portfolio_items (portfolio_id, subject_id, item_type, title, description, status, submitted_by) VALUES (?,?,?,?,?, 'draft', ?)`,
    [port0!.id, subjects.ENG, 'text', 'My Summer Story (draft)', 'Work in progress.', students[0].userId], conn);

  // --- communication
  const conv = (await execute(`INSERT INTO conversations (school_id, subject, student_id, created_by, last_message_at) VALUES (?,?,?,?, UTC_TIMESTAMP())`,
    [school, 'Science project materials', students[0].id, p1.userId], conn)).insertId;
  await execute(`INSERT INTO conversation_participants (conversation_id, user_id, last_read_at) VALUES (?,?,UTC_TIMESTAMP()),(?,?,NULL)`, [conv, p1.userId, conv, t1.userId], conn);
  await execute(`INSERT INTO messages (conversation_id, sender_id, body) VALUES (?,?,?),(?,?,?)`, [
    conv, p1.userId, 'Hello Mr. Okafor, does Liam need to bring any materials for the science project next week?',
    conv, t1.userId, 'Hi Mrs. Adams — just recycled cardboard and glue. We provide paint in class. Thank you for checking!',
  ], conn);
  await execute(`UPDATE conversation_participants SET last_read_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY) WHERE conversation_id = ? AND user_id = ?`, [conv, p1.userId], conn);
  const conv2 = (await execute(`INSERT INTO conversations (school_id, subject, student_id, created_by, last_message_at) VALUES (?,?,?,?, UTC_TIMESTAMP())`,
    [school, "Ava's recent absences", students[1].id, t1.userId], conn)).insertId;
  await execute(`INSERT INTO conversation_participants (conversation_id, user_id, last_read_at) VALUES (?,?,UTC_TIMESTAMP()),(?,?,NULL)`, [conv2, t1.userId, conv2, p2.userId], conn);
  await execute(`INSERT INTO messages (conversation_id, sender_id, body) VALUES (?,?,?)`,
    [conv2, t1.userId, 'Hello Mr. Bello, Ava has been absent the last few days. Is everything alright? Happy to share the work she missed.'], conn);

  const ann = (await execute(`INSERT INTO announcements (school_id, title, body, audience, created_by, published_at) VALUES (?,?,?, 'school', ?, UTC_TIMESTAMP())`,
    [school, 'Winter break schedule', `School closes for winter break after classes today. Term 2 begins on ${ymd(day(18))}. Report cards will be shared once Term 1 results are approved.`, adminUser], conn)).insertId;
  await execute(`INSERT INTO announcement_recipients (announcement_id, user_id) SELECT ?, id FROM users WHERE school_id = ? AND id <> ?`, [ann, school, adminUser], conn);
  for (const [title, type, offset, loc] of [['Term 2 begins', 'general', 18, 'Main Campus'], ['Parent–teacher conferences', 'parent_meeting', 25, 'School Hall'],
    ['Science fair', 'activity', 40, 'Gymnasium'], ['National holiday', 'holiday', 29, null]] as [string, string, number, string | null][]) {
    await execute(`INSERT INTO school_events (school_id, title, event_type, start_at, end_at, location, created_by) VALUES (?,?,?,?,?,?,?)`,
      [school, title, type, dt(day(offset), 9), dt(day(offset), 15), loc, adminUser], conn);
  }
  await execute(`INSERT INTO parent_meetings (school_id, parent_id, teacher_id, student_id, requested_by, reason, proposed_at) VALUES (?,?,?,?,?,?,?)`,
    [school, p2.id, t1.id, students[1].id, p2.userId, "I'd like to discuss Ava's progress in mathematics.", dt(day(20), 15)], conn);

  // A few notifications so the bell is not empty on first login.
  for (const [uid, cat, title, link] of [
    [p1.userId, 'result', `November Weekly Test results are available for ${students[0].first}`, `/students/${students[0].id}?tab=grades`],
    [p1.userId, 'message', 'New reply: Science project materials', `/messages?c=${conv}`],
    [p2.userId, 'attendance', `${students[1].first} has been absent 3 school days in a row`, `/attendance?studentId=${students[1].id}`],
    [t1.userId, 'event', 'New parent meeting request', '/meetings'],
  ] as [number, string, string, string][]) {
    await execute(`INSERT INTO notifications (user_id, school_id, category, title, link) VALUES (?,?,?,?,?)`, [uid, school, cat, title, link], conn);
  }

  // --- AI model registry (FR-186)
  for (const [code, name, algo, purpose] of [
    ['risk_classifier', 'Learning support risk classifier', 'Logistic Regression', 'Identify students who may need additional support'],
    ['trend_estimator', 'Performance trend estimator', 'Linear Regression', 'Estimate per-subject trends and next results'],
    ['class_clusters', 'Class learning patterns', 'K-Means', 'Group students by learning pattern'],
    ['anomaly_detector', 'Result anomaly detector', 'Isolation Forest', 'Flag unusual results'],
  ] as [string, string, string, string][]) {
    const m = (await execute(`INSERT INTO ai_models (code, name, algorithm, purpose) VALUES (?,?,?,?)`, [code, name, algo, purpose], conn)).insertId;
    await execute(`INSERT INTO ai_model_versions (ai_model_id, version, is_active, trained_at, notes) VALUES (?, 'slppcs-ai-1.0.0', 1, UTC_TIMESTAMP(), 'Bootstrapped on synthetic data; retrain on real school data before relying on it.')`, [m], conn);
  }
  // --- weekly timetable (FR-070): 4 periods a day, no teacher double-booked.
  const periods: [string, string][] = [['08:30', '09:15'], ['09:20', '10:05'], ['10:30', '11:15'], ['11:20', '12:05']];
  const timetableRows: unknown[][] = [];
  for (let dow = 1; dow <= 5; dow++) {
    for (const [pi, [start, end]] of periods.entries()) {
      const busy = new Set<number>();
      for (const [si, section] of sections.entries()) {
        const options = sectionSubjects[section];
        for (let k = 0; k < options.length; k++) {
          const opt = options[(pi + dow + si + k) % options.length];
          if (busy.has(opt.teacher.id)) continue;
          busy.add(opt.teacher.id);
          timetableRows.push([school, year, section, subjects[opt.code], opt.teacher.id, dow, start, end, `Room ${101 + si}`]);
          break;
        }
      }
    }
  }
  await execute(`INSERT INTO timetable_slots (school_id, academic_year_id, class_section_id, subject_id, teacher_id, day_of_week, start_time, end_time, room) VALUES ?`, [timetableRows], conn);

  // --- curricula and learning objectives (FR-068/FR-069)
  const curricula: [string, string, number, [string, string][]][] = [
    ['Grade 5 Mathematics', 'MATH', g5, [['M5.1', 'Add and subtract fractions with unlike denominators'], ['M5.2', 'Multiply multi-digit whole numbers'], ['M5.3', 'Understand place value of decimals to thousandths'], ['M5.4', 'Calculate the volume of rectangular prisms']]],
    ['Grade 5 English', 'ENG', g5, [['E5.1', 'Quote accurately from a text when explaining it'], ['E5.2', 'Write opinion pieces supported by reasons'], ['E5.3', 'Use punctuation to separate items in a series']]],
    ['Grade 6 Science', 'SCI', g6, [['S6.1', 'Describe the particle model of matter'], ['S6.2', 'Explain how energy moves through ecosystems'], ['S6.3', 'Plan a fair test and record results']]],
  ];
  for (const [name, code, grade, objectives] of curricula) {
    const cu = (await execute(`INSERT INTO curricula (school_id, academic_year_id, subject_id, grade_level_id, name, description, created_by) VALUES (?,?,?,?,?,?,?)`,
      [school, year, subjects[code], grade, name, `Learning objectives for ${name}.`, adminUser], conn)).insertId;
    await execute(`INSERT INTO learning_objectives (curriculum_id, code, description, academic_term_id, sequence_no) VALUES ?`,
      [objectives.map(([oc, desc], i) => [cu, oc, desc, i < 2 ? term1 : null, i + 1])], conn);
  }

  for (const key of [['attendance_late_cutoff', '08:15'], ['timezone', 'UTC'], ['data_retention_days_logs', '365'], ['low_attendance_threshold', '85']]) {
    await execute(`INSERT INTO school_settings (school_id, setting_key, setting_value) VALUES (?,?,?)`, [school, key[0], key[1]], conn);
  }
  console.log('Demo school "Greenfield Academy" created with 30 students, 3 teachers, 30 parent accounts.');
}

export async function seed(options: { rolesOnly?: boolean } = {}) {
  await transaction(async (conn) => {
    await seedRoles(conn);
    if (!options.rolesOnly) await seedDemo(conn);
  });
}

if (require.main === module) {
  seed({ rolesOnly: process.argv.includes('--roles-only') })
    .then(() => {
      console.log(`Seed complete. Demo password for all accounts: ${DEMO_PASSWORD}`);
      return closePool();
    })
    .catch(async (err) => {
      console.error(err);
      await closePool();
      process.exit(1);
    });
}
