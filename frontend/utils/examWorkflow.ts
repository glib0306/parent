import type { AuthUser, ExamStatus, RoleCode } from '@/interfaces';
import { EXAM_APPROVER_ROLES, EXAM_MANAGER_ROLES, hasAnyRole } from './roles';

export interface ExamTransition {
  to: ExamStatus;
  label: string;
  roles: RoleCode[];
  confirm: string;
}

/**
 * Forward-only status workflow from API.md:
 * draft → scheduled → marks_entry → pending_approval → approved → published.
 * Role gating here is UX only; the API is the authority (FR-1xx).
 */
const TRANSITIONS: Record<ExamStatus, ExamTransition | null> = {
  draft: {
    to: 'scheduled',
    label: 'Mark as scheduled',
    roles: EXAM_MANAGER_ROLES,
    confirm: 'Schedules are finalised and the examination becomes visible to teachers.',
  },
  scheduled: {
    to: 'marks_entry',
    label: 'Open marks entry',
    roles: EXAM_MANAGER_ROLES,
    confirm: 'Teachers will be able to enter marks for each schedule.',
  },
  marks_entry: {
    to: 'pending_approval',
    label: 'Submit for approval',
    roles: [...EXAM_MANAGER_ROLES, 'teacher'],
    confirm: 'Marks entry will be locked and the results sent to the principal / examination officer for approval.',
  },
  pending_approval: {
    to: 'approved',
    label: 'Approve results',
    roles: EXAM_APPROVER_ROLES,
    confirm: 'Approve these results. They will not yet be visible to parents or students.',
  },
  approved: {
    to: 'published',
    label: 'Publish results',
    roles: EXAM_APPROVER_ROLES,
    confirm: 'Results become visible to parents and students, and parents will be notified.',
  },
  published: null,
};

export function nextTransition(status: ExamStatus, user: AuthUser | null): ExamTransition | null {
  const t = TRANSITIONS[status];
  return t && hasAnyRole(user, t.roles) ? t : null;
}

export function canEnterMarks(status: ExamStatus, user: AuthUser | null): boolean {
  return status === 'marks_entry' && hasAnyRole(user, [...EXAM_MANAGER_ROLES, 'teacher']);
}
