import type {
  AttendanceExplanation,
  AttendanceReportRow,
  AttendanceStatus,
  RosterRow,
  SaveAttendanceRequest,
  SaveAttendanceResponse,
} from '@/interfaces';
import { apiGet, apiPost, apiPut } from './api';

export const attendanceService = {
  roster: (classSectionId: number, date: string, subjectId?: number) =>
    apiGet<RosterRow[]>('/attendance', { classSectionId, date, subjectId }),
  save: (body: SaveAttendanceRequest) => apiPost<SaveAttendanceResponse>('/attendance', body),
  update: (id: number, status: AttendanceStatus, remarks?: string) =>
    apiPut<unknown>(`/attendance/${id}`, { status, remarks }),
  reports: (classSectionId: number, from?: string, to?: string) =>
    apiGet<AttendanceReportRow[]>('/attendance/reports', { classSectionId, from, to }),
  explain: (attendanceRecordId: number, explanation: string, fileId?: number) =>
    apiPost<unknown>('/attendance/explanations', fileId ? { attendanceRecordId, explanation, fileId } : { attendanceRecordId, explanation }),
  explanations: (status?: 'pending' | 'accepted' | 'rejected') =>
    apiGet<AttendanceExplanation[]>('/attendance/explanations', { status }),
  reviewExplanation: (id: number, status: 'accepted' | 'rejected', reviewNote?: string) =>
    apiPut<unknown>(`/attendance/explanations/${id}`, { status, reviewNote }),
};
