import type {
  ChildSummary,
  Conversation,
  CreatedAccount,
  CreateParentRequest,
  CreateTeacherRequest,
  LinkChildRequest,
  ParentDashboard,
  ParentListItem,
  TeacherAssignmentRequest,
  TeacherClass,
  TeacherDashboard,
  TeacherListItem,
  UpdateTeacherRequest,
} from '@/interfaces';
import { apiGet, apiGetPaged, apiPost, apiPut } from './api';

export const parentService = {
  list: (params: { search?: string; page?: number; pageSize?: number }) =>
    apiGetPaged<ParentListItem>('/parents', params),
  create: (body: CreateParentRequest) => apiPost<CreatedAccount>('/parents', body),
  linkChild: (parentId: number, body: LinkChildRequest) => apiPost<unknown>(`/parents/${parentId}/students`, body),
  children: (parentId: number) => apiGet<ChildSummary[]>(`/parents/${parentId}/students`),
  messages: (parentId: number) => apiGet<Conversation[]>(`/parents/${parentId}/messages`),
  feedback: (parentId: number, studentId: number, message: string) =>
    apiPost<unknown>(`/parents/${parentId}/feedback`, { studentId, message }),
  dashboard: (parentId: number, studentId?: number) =>
    apiGet<ParentDashboard>(`/parents/${parentId}/dashboard`, { studentId }),
};

export const teacherService = {
  list: (search?: string) => apiGet<TeacherListItem[]>('/teachers', { search }),
  create: (body: CreateTeacherRequest) => apiPost<CreatedAccount>('/teachers', body),
  get: (id: number) => apiGet<TeacherListItem>(`/teachers/${id}`),
  update: (id: number, body: UpdateTeacherRequest) => apiPut<TeacherListItem>(`/teachers/${id}`, body),
  classes: (id: number) => apiGet<TeacherClass[]>(`/teachers/${id}/classes`),
  assign: (id: number, body: TeacherAssignmentRequest) => apiPost<unknown>(`/teachers/${id}/assignments`, body),
  dashboard: (id: number) => apiGet<TeacherDashboard>(`/teachers/${id}/dashboard`),
};
