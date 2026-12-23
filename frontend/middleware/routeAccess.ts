import type { AuthUser, RoleCode } from '@/interfaces';
import { PUBLIC_ROUTES, ROUTE_ACCESS, ROUTE_ROLES, STANDALONE_ROUTES } from '@/utils/navigation';

/** `pathname` is Next's route pattern (router.pathname), e.g. "/students/[id]". */
export function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.indexOf(pathname) !== -1;
}

export function rolesForRoute(pathname: string): RoleCode[] | undefined {
  return ROUTE_ROLES[pathname];
}

export function isStandaloneRoute(pathname: string): boolean {
  return STANDALONE_ROUTES.indexOf(pathname) !== -1;
}

export function accessCheckForRoute(pathname: string): ((user: AuthUser) => boolean) | undefined {
  return ROUTE_ACCESS[pathname];
}
