/**
 * Role and permission catalogue (SEC-007). This is the source of truth that the seed
 * script writes into `roles`, `permissions` and `role_permissions`. Administrators can
 * later change the role_permissions mapping in the database (FR-007).
 */
export const ROLES = {
  super_admin: 'Super Administrator',
  school_admin: 'School Administrator',
  principal: 'Principal',
  academic_director: 'Academic Director',
  teacher: 'Teacher',
  parent: 'Parent / Guardian',
  student: 'Student',
  exam_officer: 'Examination Officer',
  counselor: 'Counselor',
} as const;

export type RoleCode = keyof typeof ROLES;

export const STAFF_ROLES: RoleCode[] = [
  'super_admin', 'school_admin', 'principal', 'academic_director', 'teacher', 'exam_officer', 'counselor',
];
export const ADMIN_ROLES: RoleCode[] = ['super_admin', 'school_admin', 'principal', 'academic_director', 'exam_officer'];

export const PERMISSIONS: Record<string, { description: string; roles: RoleCode[] }> = {
  'platform.manage': { description: 'Manage schools and platform settings', roles: [] },
  'school.manage': { description: 'Manage school profile, branches, settings', roles: ['school_admin'] },
  'users.manage': { description: 'Create, activate and deactivate user accounts', roles: ['school_admin'] },
  'students.view_all': { description: 'View every student in the school', roles: ['school_admin', 'principal', 'academic_director', 'exam_officer', 'counselor'] },
  'students.manage': { description: 'Register and update students', roles: ['school_admin'] },
  'teachers.manage': { description: 'Register teachers and assignments', roles: ['school_admin'] },
  'parents.manage': { description: 'Register parents and guardian links', roles: ['school_admin'] },
  'academic.manage': { description: 'Manage years, classes, subjects, grading', roles: ['school_admin', 'academic_director'] },
  'attendance.record': { description: 'Record attendance', roles: ['teacher', 'school_admin'] },
  'attendance.review': { description: 'Review absence explanations', roles: ['teacher', 'school_admin', 'principal'] },
  'homework.manage': { description: 'Create homework and grade submissions', roles: ['teacher'] },
  'homework.submit': { description: 'Submit homework', roles: ['student'] },
  'exams.manage': { description: 'Create examinations and schedules', roles: ['exam_officer', 'school_admin', 'academic_director'] },
  'exams.enter_marks': { description: 'Enter examination marks', roles: ['teacher', 'exam_officer'] },
  'exams.approve': { description: 'Approve examination results', roles: ['principal', 'exam_officer'] },
  'exams.publish': { description: 'Publish approved results', roles: ['principal', 'exam_officer'] },
  'development.record': { description: 'Record behavior, achievements and observations', roles: ['teacher', 'counselor', 'principal'] },
  'development.view_restricted': { description: 'View discipline and counseling records', roles: ['counselor', 'principal', 'school_admin'] },
  'announcements.create': { description: 'Create announcements', roles: ['school_admin', 'principal', 'teacher'] },
  'events.manage': { description: 'Manage school events and calendar', roles: ['school_admin', 'principal'] },
  'messages.moderate': { description: 'Review reported messages', roles: ['school_admin', 'principal'] },
  'reports.view': { description: 'View school-level reports', roles: ['school_admin', 'principal', 'academic_director', 'exam_officer'] },
  'ai.view': { description: 'View AI analytics', roles: ['teacher', 'counselor', 'principal', 'academic_director', 'school_admin'] },
  'ai.review': { description: 'Review and override AI recommendations', roles: ['teacher', 'counselor', 'principal'] },
  'audit.view': { description: 'View audit and activity logs', roles: ['school_admin'] },
};

export function permissionsForRoles(roles: string[]): string[] {
  if (roles.includes('super_admin')) return Object.keys(PERMISSIONS);
  return Object.keys(PERMISSIONS).filter((code) => PERMISSIONS[code].roles.some((r) => roles.includes(r)));
}
