import type { SchoolEvent } from '@/interfaces';
import { apiGet, apiPost } from './api';

export const eventService = {
  list: (from?: string, to?: string) => apiGet<SchoolEvent[]>('/events', { from, to }),
  create: (body: Omit<SchoolEvent, 'id'>) => apiPost<SchoolEvent>('/events', body),
};
