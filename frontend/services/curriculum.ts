import type {
  CreateCurriculumRequest,
  CreateObjectiveRequest,
  CreateTimetableSlotRequest,
  Curriculum,
  CurriculumDetail,
  TimetableSlot,
} from '@/interfaces';
import { apiDelete, apiGet, apiPost } from './api';

export const curriculumService = {
  list: (subjectId?: number) => apiGet<Curriculum[]>('/curricula', { subjectId }),
  create: (body: CreateCurriculumRequest) => apiPost<Curriculum>('/curricula', body),
  get: (id: number) => apiGet<CurriculumDetail>(`/curricula/${id}`),
  addObjective: (id: number, body: CreateObjectiveRequest) => apiPost<unknown>(`/curricula/${id}/objectives`, body),
  deleteObjective: (objectiveId: number) => apiDelete<unknown>(`/curricula/objectives/${objectiveId}`),
};

export const timetableService = {
  /** Staff: by classSectionId or teacherId. Students: no params. Parents: studentId. */
  list: (params: { classSectionId?: number; teacherId?: number; studentId?: number }) =>
    apiGet<TimetableSlot[]>('/timetable', params),
  create: (body: CreateTimetableSlotRequest) => apiPost<TimetableSlot>('/timetable', body),
  remove: (id: number) => apiDelete<unknown>(`/timetable/${id}`),
};
