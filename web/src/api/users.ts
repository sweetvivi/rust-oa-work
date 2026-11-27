import client, { req } from './client';
import type { Paged } from './channels';

export interface UserItem {
  id: number;
  username: string;
  real_name: string;
  email: string | null;
  phone: string | null;
  primary_dept_id: number | null;
  primary_dept_name: string | null;
  role_names: string | null;
  status: number;
  created_at: string;
}

export interface UserDetail extends UserItem {
  dept_ids: number[];
  position_ids: number[];
  role_ids: number[];
}

export interface SaveUserBody {
  username?: string;
  real_name: string;
  password?: string;
  email?: string;
  phone?: string;
  primary_dept_id?: number;
  status?: number;
  dept_ids: number[];
  position_ids: number[];
  role_ids: number[];
}

export const userApi = {
  list: (params: Record<string, unknown>) =>
    req<Paged<UserItem>>(() => client.get('/users', { params })),
  get: (id: number) => req<UserDetail>(() => client.get(`/users/${id}`)),
  create: (body: SaveUserBody) =>
    req<{ id: number }>(() => client.post('/users', body)),
  update: (id: number, body: SaveUserBody) =>
    req<{ ok: boolean }>(() => client.put(`/users/${id}`, body)),
  delete: (id: number) =>
    req<{ deleted: number }>(() => client.delete(`/users/${id}`)),
};
