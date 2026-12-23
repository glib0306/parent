import type {
  AuditLogEntry,
  Branch,
  BranchRequest,
  CreateSchoolRequest,
  CreateSchoolResponse,
  Department,
  DepartmentRequest,
  Paged,
  SchoolProfile,
  SchoolSetting,
  SchoolSummary,
  UpdateSchoolRequest,
  UserListItem,
  UserStatus,
} from '@/interfaces';
import { apiGet, apiGetPaged, apiPost, apiPut } from './api';

/** School administration (school_admin / super_admin). */
export const schoolService = {
  get: () => apiGet<SchoolProfile>('/school'),
  update: (body: UpdateSchoolRequest) => apiPut<SchoolProfile>('/school', body),
  branches: () => apiGet<Branch[]>('/branches'),
  createBranch: (body: BranchRequest) => apiPost<Branch>('/branches', body),
  updateBranch: (id: number, body: BranchRequest) => apiPut<Branch>(`/branches/${id}`, body),
  departments: () => apiGet<Department[]>('/departments'),
  createDepartment: (body: DepartmentRequest) => apiPost<Department>('/departments', body),
  settings: () => apiGet<SchoolSetting[]>('/settings'),
  saveSettings: (settings: SchoolSetting[]) => apiPut<SchoolSetting[]>('/settings', settings),
  auditLogs: (page: number, pageSize: number): Promise<Paged<AuditLogEntry>> =>
    apiGetPaged<AuditLogEntry>('/audit-logs', { page, pageSize }),
};

export const userService = {
  list: (params: { search?: string; role?: string; page?: number; pageSize?: number }) =>
    apiGetPaged<UserListItem>('/users', params),
  setStatus: (id: number, status: UserStatus) => apiPut<unknown>(`/users/${id}/status`, { status }),
  resetMfa: (id: number) => apiPost<unknown>(`/users/${id}/mfa/reset`, {}),
};

/** Platform administration (super_admin). */
export const platformService = {
  schools: () => apiGet<SchoolSummary[]>('/schools'),
  createSchool: (body: CreateSchoolRequest) => apiPost<CreateSchoolResponse>('/schools', body),
  updateSchool: (id: number, body: { name?: string; isActive?: boolean }) => apiPut<unknown>(`/schools/${id}`, body),
};
