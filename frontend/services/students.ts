import type {
  CreateDevelopmentRequest,
  CreateStudentRequest,
  Guardian,
  PortfolioItem,
  Student,
  StudentAttendance,
  StudentDevelopment,
  StudentGrade,
  StudentHomework,
  StudentListParams,
  StudentProgress,
  UpdateStudentRequest,
  CreatePortfolioItemRequest,
  CreateStudentDocumentRequest,
  StudentDocument,
  StudentImportResult,
  TermComparison,
} from '@/interfaces';
import { apiGet, apiGetPaged, apiPost, apiPut, apiUpload, downloadFile } from './api';

export const studentService = {
  list: (params: StudentListParams) => apiGetPaged<Student>('/students', { ...params }),
  create: (body: CreateStudentRequest) => apiPost<Student>('/students', body),
  get: (id: number) => apiGet<Student>(`/students/${id}`),
  update: (id: number, body: UpdateStudentRequest) => apiPut<Student>(`/students/${id}`, body),
  progress: (id: number) => apiGet<StudentProgress>(`/students/${id}/progress`),
  attendance: (id: number, from?: string, to?: string) =>
    apiGet<StudentAttendance>(`/students/${id}/attendance`, { from, to }),
  grades: (id: number) => apiGet<StudentGrade[]>(`/students/${id}/grades`),
  homework: (id: number) => apiGet<StudentHomework[]>(`/students/${id}/homework`),
  portfolio: (id: number) => apiGet<PortfolioItem[]>(`/students/${id}/portfolio`),
  development: (id: number) => apiGet<StudentDevelopment>(`/students/${id}/development`),
  addDevelopment: (id: number, body: CreateDevelopmentRequest) => apiPost<unknown>(`/students/${id}/development`, body),
  guardians: (id: number) => apiGet<Guardian[]>(`/students/${id}/guardians`),

  /* v1.1 */
  setPhoto: (id: number, fileId: number) => apiPut<unknown>(`/students/${id}/photo`, { fileId }),
  documents: (id: number) => apiGet<StudentDocument[]>(`/students/${id}/documents`),
  addDocument: (id: number, body: CreateStudentDocumentRequest) => apiPost<StudentDocument>(`/students/${id}/documents`, body),
  /** CSV/XLSX import; nothing is written when dryRun is true or any row is invalid. */
  import(file: File, dryRun: boolean, onProgress?: (p: number) => void): Promise<StudentImportResult> {
    const form = new FormData();
    form.append('file', file);
    form.append('dryRun', dryRun ? 'true' : 'false');
    return apiUpload<StudentImportResult>('/students/import', form, onProgress);
  },
  export: (format: 'csv' | 'xlsx') => downloadFile('/students/export', `students.${format}`, { format }),
  termComparison: (id: number) => apiGet<TermComparison[]>(`/students/${id}/term-comparison`),
  downloadReportCard: (id: number, studentNo: string, termId?: number) =>
    downloadFile(`/reports/report-card/${id}`, `report-card-${studentNo || id}.pdf`, { termId }),
  downloadDataExport: (id: number, studentNo: string) =>
    downloadFile(`/students/${id}/data-export`, `student-${studentNo || id}-data.json`),
  anonymize: (id: number, confirmStudentNo: string) => apiPost<unknown>(`/students/${id}/anonymize`, { confirmStudentNo }),

  /* Portfolio (FR-134..147) */
  addPortfolioItem: (id: number, body: CreatePortfolioItemRequest) => apiPost<PortfolioItem>(`/students/${id}/portfolio`, body),
};

export const portfolioService = {
  setStatus: (itemId: number, status: 'draft' | 'reviewed' | 'published') =>
    apiPut<unknown>(`/portfolio/items/${itemId}/status`, { status }),
  comment: (itemId: number, comment: string) => apiPost<unknown>(`/portfolio/items/${itemId}/comments`, { comment }),
};
