import type {
  AcademicYear,
  CreateAcademicYearRequest,
  CreateGradingScaleRequest,
  GradeLevel,
  GradingScale,
  RolloverRequest,
  RolloverResult,
  SchoolClass,
  Student,
  Subject,
} from '@/interfaces';
import { apiGet, apiPost } from './api';

export const academicService = {
  years: () => apiGet<AcademicYear[]>('/academic-years'),
  createYear: (body: CreateAcademicYearRequest) => apiPost<AcademicYear>('/academic-years', body),
  rollover: (yearId: number, body: RolloverRequest) => apiPost<RolloverResult>(`/academic-years/${yearId}/rollover`, body),
  addSection: (classId: number, body: { name: string; capacity?: number }) => apiPost<unknown>(`/classes/${classId}/sections`, body),
  createGradingScale: (body: CreateGradingScaleRequest) => apiPost<GradingScale>('/grading-scales', body),
  gradeLevels: () => apiGet<GradeLevel[]>('/grade-levels'),
  classes: () => apiGet<SchoolClass[]>('/classes'),
  createClass: (body: { name: string; academicYearId?: number; sections?: string[] }) =>
    apiPost<SchoolClass>('/classes', body),
  sectionStudents: (sectionId: number) => apiGet<Student[]>(`/sections/${sectionId}/students`),
  subjects: () => apiGet<Subject[]>('/subjects'),
  createSubject: (body: { code: string; name: string; description?: string }) => apiPost<Subject>('/subjects', body),
  gradingScales: () => apiGet<GradingScale[]>('/grading-scales'),
};
