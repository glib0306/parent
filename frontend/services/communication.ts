import type {
  Announcement,
  Contact,
  Conversation,
  CreateAnnouncementRequest,
  CreateConversationRequest,
  CreateMeetingRequest,
  MeetingRequest,
  Message,
  Notification,
  NotificationPreference,
  Paged,
  UpdateMeetingRequest,
  FlaggedMessage,
  ModerationActionRequest,
} from '@/interfaces';
import { apiGet, apiGetPaged, apiPost, apiPut } from './api';

export const messageService = {
  contacts: () => apiGet<Contact[]>('/contacts'),
  conversations: () => apiGet<Conversation[]>('/conversations'),
  createConversation: (body: CreateConversationRequest) => apiPost<Conversation>('/conversations', body),
  messages: (conversationId: number) => apiGet<Message[]>('/messages', { conversationId }),
  send: (conversationId: number, body: string, fileIds?: number[]) =>
    apiPost<Message>('/messages', fileIds && fileIds.length ? { conversationId, body, fileIds } : { conversationId, body }),
  flag: (messageId: number) => apiPost<unknown>(`/messages/${messageId}/flag`),
};

export const announcementService = {
  list: () => apiGet<Announcement[]>('/announcements'),
  create: (body: CreateAnnouncementRequest) => apiPost<Announcement>('/announcements', body),
};

export const notificationService = {
  list: (params: { unreadOnly?: boolean; page?: number; pageSize?: number }): Promise<Paged<Notification>> =>
    apiGetPaged<Notification>('/notifications', {
      unreadOnly: params.unreadOnly ? 'true' : undefined,
      page: params.page,
      pageSize: params.pageSize,
    }),
  markRead: (id: number) => apiPut<unknown>(`/notifications/${id}/read`),
  markAllRead: () => apiPut<unknown>('/notifications/read-all'),
  preferences: () => apiGet<NotificationPreference[]>('/notifications/preferences'),
  savePreferences: (prefs: NotificationPreference[]) =>
    apiPut<NotificationPreference[]>('/notifications/preferences', prefs),
};

export const meetingService = {
  list: () => apiGet<MeetingRequest[]>('/meetings'),
  create: (body: CreateMeetingRequest) => apiPost<MeetingRequest>('/meetings', body),
  update: (id: number, body: UpdateMeetingRequest) => apiPut<MeetingRequest>(`/meetings/${id}`, body),
};

export const moderationService = {
  list: (status = 'flagged') => apiGet<FlaggedMessage[]>('/moderation/messages', { status }),
  act: (id: number, body: ModerationActionRequest) => apiPut<unknown>(`/moderation/messages/${id}`, body),
};
