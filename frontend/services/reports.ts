import type { CreateReportRequest, ReportJob, ReportType } from '@/interfaces';
import { apiGet, apiPost, downloadFile } from './api';

export const reportService = {
  types: () => apiGet<ReportType[]>('/reports/types'),
  /** 202 { id, status: 'queued' }; generated in the background. */
  create: (body: CreateReportRequest) => apiPost<{ id: number; status: string }>('/reports', body),
  list: () => apiGet<ReportJob[]>('/reports'),
  download: (job: Pick<ReportJob, 'id' | 'type' | 'format'>) =>
    downloadFile(`/reports/${job.id}/download`, `${job.type || 'report'}-${job.id}.${job.format || 'pdf'}`),
};
