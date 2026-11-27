import client, { req } from './client';
import type { Paged } from './channels';

export interface NotificationItem {
  id: number;
  kind: 'ticket_arrived' | 'ticket_assist' | 'ticket_assigned' | 'ticket_status' | 'system' | string;
  title: string;
  content: string | null;
  link: string | null;
  ref_id: number | null;
  is_read: number;
  created_at: string;
}

export interface NotificationSummary {
  unread: number;
  latest_id: number;
  latest: NotificationItem | null;
}

export const notificationApi = {
  list: (params: { page?: number; page_size?: number; unread_only?: boolean }) =>
    req<Paged<NotificationItem>>(() => client.get('/notifications', { params })),
  summary: () => req<NotificationSummary>(() => client.get('/notifications/summary')),
  read: (id: number) => req<{ updated: number }>(() => client.post(`/notifications/${id}/read`)),
  readAll: () => req<{ updated: number }>(() => client.post('/notifications/read-all')),
};
