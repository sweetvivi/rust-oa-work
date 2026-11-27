import client, { req } from './client';

export interface Announcement {
  id: number;
  title: string;
  content: string;
  author_name: string;
  created_at: string;
  updated_at: string;
}

export interface AnnouncementBoard {
  items: Announcement[];
  can_publish: boolean;
  can_manage: boolean;
}

export interface PublisherRole {
  id: number;
  code: string;
  name: string;
  remark: string | null;
  locked: boolean;
}

export interface PublisherSettings {
  role_ids: number[];
  roles: PublisherRole[];
}

export const announcementApi = {
  board: () => req<AnnouncementBoard>(() => client.get('/announcements')),
  create: (body: { title: string; content: string }) =>
    req<{ id: number }>(() => client.post('/announcements', body)),
  update: (id: number, body: { title: string; content: string }) =>
    req<{ ok: boolean }>(() => client.put(`/announcements/${id}`, body)),
  remove: (id: number) => req<{ ok: boolean }>(() => client.delete(`/announcements/${id}`)),
  publishers: () => req<PublisherSettings>(() => client.get('/announcements/publishers')),
  updatePublishers: (role_ids: number[]) =>
    req<{ role_ids: number[] }>(() => client.put('/announcements/publishers', { role_ids })),
};
