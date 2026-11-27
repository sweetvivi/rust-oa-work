import client, { req } from './client';

export interface Dept {
  id: number;
  code: string;
  name: string;
  parent_id: number;
  sort: number;
  leader_user_id: number | null;
  leader_name: string | null;
  status: number;
  children?: Dept[];
}
export interface DeptOption { id: number; name: string; parent_id: number; }
export interface DeptUserOption { id: number; name: string; }
export interface Position {
  id: number;
  code: string;
  name: string;
  dept_id: number | null;
  dept_name: string | null;
  sort: number;
  status: number;
  remark: string | null;
  role_ids: number[];
}
export interface SaveDept {
  code: string; name: string; parent_id?: number; sort?: number;
  leader_user_id?: number; status?: number;
}
export interface SavePosition {
  code: string; name: string; dept_id?: number; sort?: number;
  status?: number; remark?: string; role_ids?: number[];
}

export const organizationApi = {
  depts: () => req<Dept[]>(() => client.get('/depts')),
  deptOptions: () => req<DeptOption[]>(() => client.get('/depts/options')),
  deptUsers: (id: number) => req<DeptUserOption[]>(() => client.get(`/depts/${id}/users`)),
  createDept: (body: SaveDept) => req<{ id: number }>(() => client.post('/depts', body)),
  updateDept: (id: number, body: SaveDept) => req<{ ok: boolean }>(() => client.put(`/depts/${id}`, body)),
  deleteDept: (id: number) => req<{ ok: boolean }>(() => client.delete(`/depts/${id}`)),
  positions: () => req<Position[]>(() => client.get('/positions')),
  createPosition: (body: SavePosition) => req<{ id: number }>(() => client.post('/positions', body)),
  updatePosition: (id: number, body: SavePosition) => req<{ ok: boolean }>(() => client.put(`/positions/${id}`, body)),
  deletePosition: (id: number) => req<{ ok: boolean }>(() => client.delete(`/positions/${id}`)),
};
