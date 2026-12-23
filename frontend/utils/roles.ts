import type { AuthUser, RoleCode } from '@/interfaces';

export const ROLE_LABELS: Record<RoleCode, string> = {
  super_admin: 'Super Administrator',
  school_admin: 'School Administrator',
  principal: 'Principal',
  academic_director: 'Academic Director',
  teacher: 'Teacher',
  parent: 'Parent / Guardian',
  student: 'Student',
  exam_officer: 'Examination Officer',
  counselor: 'Counselor',
};

export const ADMIN_ROLES: RoleCode[] = ['super_admin', 'school_admin', 'principal', 'academic_director', 'exam_officer'];
export const TEACHING_ROLES: RoleCode[] = ['teacher', 'counselor'];
export const STAFF_ROLES: RoleCode[] = [...ADMIN_ROLES, ...TEACHING_ROLES];
export const PEOPLE_MANAGER_ROLES: RoleCode[] = ['super_admin', 'school_admin'];
export const EXAM_MANAGER_ROLES: RoleCode[] = ['super_admin', 'school_admin', 'academic_director', 'exam_officer'];
export const EXAM_APPROVER_ROLES: RoleCode[] = ['principal', 'exam_officer'];
export const ALL_ROLES: RoleCode[] = Object.keys(ROLE_LABELS) as RoleCode[];

export function hasAnyRole(user: AuthUser | null | undefined, roles: readonly RoleCode[]): boolean {
  if (!user) return false;
  return user.roles.some((r) => roles.indexOf(r) !== -1);
}

/** Permission check mirroring backend RBAC (super_admin implicitly holds every permission). */
export function hasAnyPermission(user: AuthUser | null | undefined, permissions: readonly string[]): boolean {
  if (!user) return false;
  if (user.roles.indexOf('super_admin') !== -1) return true;
  const held = user.permissions || [];
  return permissions.some((p) => held.indexOf(p) !== -1);
}

export type DashboardKind = 'admin' | 'teacher' | 'parent' | 'student';

/** Picks which dashboard to render. Admin roles win over teacher, etc. */
export function dashboardKind(user: AuthUser): DashboardKind {
  if (hasAnyRole(user, ADMIN_ROLES)) return 'admin';
  if (hasAnyRole(user, ['teacher'])) return 'teacher';
  // A counselor without a teaching post has no classes; the school overview is the useful view.
  if (hasAnyRole(user, ['counselor'])) return 'admin';
  if (hasAnyRole(user, ['parent'])) return 'parent';
  return 'student';
}

export function primaryRoleLabel(user: AuthUser): string {
  const order: RoleCode[] = [...ADMIN_ROLES, 'teacher', 'counselor', 'parent', 'student'];
  const role = order.find((r) => user.roles.indexOf(r) !== -1);
  return role ? ROLE_LABELS[role] : 'User';
}
