import type { AuthUser, RoleCode } from '@/interfaces';
import { ADMIN_ROLES, ALL_ROLES, PEOPLE_MANAGER_ROLES, STAFF_ROLES, hasAnyPermission, hasAnyRole } from './roles';

export type NavIcon =
  | 'dashboard'
  | 'students'
  | 'attendance'
  | 'homework'
  | 'exams'
  | 'messages'
  | 'announcements'
  | 'notifications'
  | 'meetings'
  | 'ai'
  | 'people'
  | 'profile'
  | 'reports'
  | 'school'
  | 'schools'
  | 'curriculum'
  | 'timetable'
  | 'moderation'
  | 'portfolio'
  | 'events';

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  roles: RoleCode[];
  /** Role-specific label overrides (UIR-015). */
  labelFor?: Partial<Record<RoleCode, string>>;
  /** Extra permission-based visibility check, applied in addition to `roles`. */
  visible?: (user: AuthUser) => boolean;
  /** User-specific link target (defaults to `href`). */
  hrefFor?: (user: AuthUser) => string;
}

/* Permission-based access rules shared by the nav and the route guard. */
export const ACCESS = {
  reports: (u: AuthUser) => hasAnyPermission(u, ['reports.view']) || hasAnyRole(u, ['teacher']),
  schoolAdmin: (u: AuthUser) => hasAnyPermission(u, ['school.manage']),
  schools: (u: AuthUser) => hasAnyRole(u, ['super_admin']),
  curriculum: (u: AuthUser) => hasAnyPermission(u, ['academic.manage']) || hasAnyRole(u, ['teacher']),
  curriculumManage: (u: AuthUser) => hasAnyPermission(u, ['academic.manage']),
  moderation: (u: AuthUser) => hasAnyPermission(u, ['messages.moderate']),
  teacherDashboards: (u: AuthUser) => hasAnyPermission(u, ['teachers.manage', 'students.view_all']),
  parentDashboards: (u: AuthUser) => hasAnyPermission(u, ['parents.manage']),
  myPortfolio: (u: AuthUser) => hasAnyRole(u, ['student']) && Boolean(u.profile && u.profile.studentId),
};

const MEETING_ROLES: RoleCode[] = ['teacher', 'counselor', 'parent', 'principal', 'school_admin'];
const EXAM_PAGE_ROLES: RoleCode[] = [...ADMIN_ROLES, 'teacher'];
/** Events belong to a school; the platform administrator has none. */
const SCHOOL_ROLES: RoleCode[] = ALL_ROLES.filter((r) => r !== 'super_admin');
/** School leaders and counselors who may open teacher dashboards but have no People page. */
const TEACHER_VIEWER_ROLES: RoleCode[] = ['principal', 'academic_director', 'exam_officer', 'counselor'];

export const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: 'dashboard', roles: ALL_ROLES },
  { href: '/students', label: 'Students', icon: 'students', roles: STAFF_ROLES },
  {
    href: '/attendance',
    label: 'Attendance',
    icon: 'attendance',
    roles: [...STAFF_ROLES, 'parent', 'student'],
    labelFor: { student: 'My attendance' },
  },
  {
    href: '/homework',
    label: 'Homework',
    icon: 'homework',
    roles: ALL_ROLES,
    labelFor: { student: 'My homework' },
  },
  { href: '/examinations', label: 'Examinations', icon: 'exams', roles: EXAM_PAGE_ROLES },
  { href: '/messages', label: 'Messages', icon: 'messages', roles: ALL_ROLES },
  { href: '/announcements', label: 'Announcements', icon: 'announcements', roles: ALL_ROLES },
  { href: '/meetings', label: 'Meetings', icon: 'meetings', roles: MEETING_ROLES },
  { href: '/events', label: 'Events', icon: 'events', roles: SCHOOL_ROLES },
  {
    href: '/students/portfolio',
    label: 'My portfolio',
    icon: 'portfolio',
    roles: ['student'],
    visible: ACCESS.myPortfolio,
    hrefFor: (u) => `/students/${u.profile.studentId}?tab=portfolio`,
  },
  { href: '/timetable', label: 'Timetable', icon: 'timetable', roles: ALL_ROLES },
  { href: '/ai', label: 'AI insights', icon: 'ai', roles: STAFF_ROLES },
  { href: '/reports', label: 'Reports', icon: 'reports', roles: STAFF_ROLES, visible: ACCESS.reports },
  { href: '/curriculum', label: 'Curriculum', icon: 'curriculum', roles: STAFF_ROLES, visible: ACCESS.curriculum },
  { href: '/moderation', label: 'Moderation', icon: 'moderation', roles: ALL_ROLES, visible: ACCESS.moderation },
  { href: '/admin/people', label: 'People', icon: 'people', roles: PEOPLE_MANAGER_ROLES },
  { href: '/admin/teachers', label: 'Teachers', icon: 'people', roles: TEACHER_VIEWER_ROLES, visible: ACCESS.teacherDashboards },
  { href: '/admin/school', label: 'School admin', icon: 'school', roles: PEOPLE_MANAGER_ROLES, visible: ACCESS.schoolAdmin },
  { href: '/admin/schools', label: 'Schools', icon: 'schools', roles: ['super_admin'], visible: ACCESS.schools },
  { href: '/notifications', label: 'Notifications', icon: 'notifications', roles: ALL_ROLES },
  { href: '/profile', label: 'Profile', icon: 'profile', roles: ALL_ROLES },
];

export const PUBLIC_ROUTES = ['/', '/login', '/forgot-password', '/reset-password', '/404', '/_error'];

/** Signed-in routes rendered without the dashboard chrome (no navigation away). */
export const STANDALONE_ROUTES = ['/change-password'];

/** Route (pathname pattern) → roles allowed. Unlisted private routes allow any signed-in user. */
export const ROUTE_ROLES: Record<string, RoleCode[]> = {
  '/students': STAFF_ROLES,
  '/students/[id]': [...STAFF_ROLES, 'parent', 'student'],
  '/attendance': [...STAFF_ROLES, 'parent', 'student'],
  '/homework': ALL_ROLES,
  '/homework/[id]': [...STAFF_ROLES, 'student', 'parent'],
  '/examinations': EXAM_PAGE_ROLES,
  '/examinations/[id]': EXAM_PAGE_ROLES,
  '/meetings': MEETING_ROLES,
  '/events': SCHOOL_ROLES,
  '/ai': STAFF_ROLES,
  '/admin/people': PEOPLE_MANAGER_ROLES,
  '/admin/school': PEOPLE_MANAGER_ROLES,
  '/admin/schools': ['super_admin'],
  '/admin/teachers': ADMIN_ROLES.concat(['counselor']),
  '/admin/teachers/[id]': ADMIN_ROLES.concat(['counselor']),
  '/admin/parents/[id]': PEOPLE_MANAGER_ROLES,
  '/reports': STAFF_ROLES,
  '/curriculum': STAFF_ROLES,
};

/** Additional permission checks per route (applied after ROUTE_ROLES). */
export const ROUTE_ACCESS: Record<string, (user: AuthUser) => boolean> = {
  '/reports': ACCESS.reports,
  '/admin/school': ACCESS.schoolAdmin,
  '/admin/schools': ACCESS.schools,
  '/curriculum': ACCESS.curriculum,
  '/moderation': ACCESS.moderation,
  '/admin/teachers': ACCESS.teacherDashboards,
  '/admin/teachers/[id]': ACCESS.teacherDashboards,
  '/admin/parents/[id]': ACCESS.parentDashboards,
};

export function navHref(item: NavItem, user: AuthUser): string {
  return item.hrefFor ? item.hrefFor(user) : item.href;
}

export function navLabel(item: NavItem, roles: RoleCode[]): string {
  if (item.labelFor) {
    for (const r of roles) {
      const l = item.labelFor[r];
      if (l) return l;
    }
  }
  return item.label;
}
