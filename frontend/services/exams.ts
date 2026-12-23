import type {
  CreateExamRequest,
  CreateScheduleRequest,
  Examination,
  ExaminationDetail,
  ExamStatus,
  SaveResultsRequest,
  ScheduleResults,
} from '@/interfaces';
import { apiGet, apiPost } from './api';

export const examService = {
  list: () => apiGet<Examination[]>('/examinations'),
  create: (body: CreateExamRequest) => apiPost<Examination>('/examinations', body),
  get: (id: number) => apiGet<ExaminationDetail>(`/examinations/${id}`),
  addSchedule: (id: number, body: CreateScheduleRequest) => apiPost<unknown>(`/examinations/${id}/schedules`, body),
  results: (scheduleId: number) => apiGet<ScheduleResults>(`/examinations/schedules/${scheduleId}/results`),
  saveResults: (id: number, body: SaveResultsRequest) => apiPost<unknown>(`/examinations/${id}/results`, body),
  setStatus: (id: number, status: ExamStatus) => apiPost<unknown>(`/examinations/${id}/status`, { status }),
};
