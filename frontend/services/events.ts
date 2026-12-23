import type { CreateEventRequest, SchoolEvent } from '@/interfaces';
import { apiGet, apiPost } from './api';

export const eventService = {
  list: (from?: string, to?: string) => apiGet<SchoolEvent[]>('/events', { from, to }),
  create: (body: CreateEventRequest) => apiPost<{ id: number }>('/events', body),
};
