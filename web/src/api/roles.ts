import client, { req } from './client';

export interface Role {
  id: number;
  code: string;
  name: string;
  data_scope: string;
  sort: number;
  remark: string | null;
  permission_count: number;
}
export interface Permission {
  id: number;
  code: string;
  name: string;
  group_name: string;
  kind: string;
  remark: string | null;
}

export const roleApi = {
  list: () => req<Role[]>(() => client.get('/roles')),
  permissions: () => req<Permission[]>(() => client.get('/roles/permissions')),
  assigned: (id: number) => req<number[]>(() => client.get(`/roles/${id}/permissions`)),
  assign: (id: number, permission_ids: number[]) =>
    req<{ ok: boolean }>(() => client.post(`/roles/${id}/permissions`, { permission_ids })),
  scopeDepartments: (id: number) =>
    req<number[]>(() => client.get(`/roles/${id}/data-scope`)),
  updateDataScope: (id: number, data_scope: string, dept_ids: number[]) =>
    req<{ ok: boolean }>(() => client.put(`/roles/${id}/data-scope`, { data_scope, dept_ids })),
};
