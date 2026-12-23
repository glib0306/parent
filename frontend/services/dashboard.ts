import type { AdminDashboard, ParentDashboard, StudentDashboard, TeacherDashboard } from '@/interfaces';
import { apiGet } from './api';

export const dashboardService = {
  /** schoolId is only needed (and only honoured) for platform administrators. */
  admin: (schoolId?: number) => apiGet<AdminDashboard>('/dashboard/admin', { schoolId }),
  teacher: () => apiGet<TeacherDashboard>('/dashboard/teacher'),
  parent: (studentId?: number) => apiGet<ParentDashboard>('/dashboard/parent', { studentId }),
  student: () => apiGet<StudentDashboard>('/dashboard/student'),
};
