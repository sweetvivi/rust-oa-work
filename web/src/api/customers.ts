import client, { req } from './client';
import type { Paged } from './channels';

export interface Customer {
  id: number;
  code: string;
  name: string;
  industry: string | null;
  level: 'A' | 'B' | 'C' | 'D';
  source: string | null;
  region: string | null;
  status: 'potential' | 'following' | 'signed' | 'lost';
  owner_user_id: number | null;
  owner_name: string | null;
  dept_id: number | null;
  dept_name: string | null;
  next_follow_at: string | null;
  remark: string | null;
  created_at: string;
}

export interface SaveCustomerBody {
  name: string;
  industry?: string;
  level?: string;
  source?: string;
  region?: string;
  status?: string;
  owner_user_id?: number;
  dept_id?: number;
  next_follow_at?: string;
  remark?: string;
}

export const customerApi = {
  list: (params: Record<string, unknown>) =>
    req<Paged<Customer>>(() => client.get('/customers', { params })),
  create: (body: SaveCustomerBody) =>
    req<{ id: number }>(() => client.post('/customers', body)),
  update: (id: number, body: SaveCustomerBody) =>
    req<{ ok: boolean }>(() => client.put(`/customers/${id}`, body)),
  delete: (id: number) =>
    req<{ ok: boolean }>(() => client.delete(`/customers/${id}`)),
};
