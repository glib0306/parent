import type {
  CreateHomeworkRequest,
  HomeworkDetail,
  HomeworkFeedbackRequest,
  StudentHomework,
  TeacherHomework,
} from '@/interfaces';
import { apiGet, apiPost } from './api';

export const homeworkService = {
  /** Teacher / staff view. */
  listForTeacher: (classSectionId?: number) => apiGet<TeacherHomework[]>('/homework', { classSectionId }),
  /** Student (own) or parent (must pass studentId) view. */
  listForStudent: (studentId?: number) => apiGet<StudentHomework[]>('/homework', { studentId }),
  create: (body: CreateHomeworkRequest) => apiPost<{ id: number }>('/homework', body),
  get: (id: number) => apiGet<HomeworkDetail>(`/homework/${id}`),
  submit: (id: number, content: string, fileIds?: number[]) =>
    apiPost<unknown>(`/homework/${id}/submit`, fileIds && fileIds.length ? { content, fileIds } : { content }),
  feedback: (id: number, body: HomeworkFeedbackRequest) => apiPost<unknown>(`/homework/${id}/feedback`, body),
};
