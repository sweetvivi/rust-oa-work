import client, { req } from './client';
import { AuthUser } from '@/store/user';

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  access_expires_in: number;
  refresh_expires_in: number;
  user: AuthUser;
}

export interface RegisterBody {
  username: string;
  password: string;
  real_name: string;
  email?: string;
  phone?: string;
}

export const authApi = {
  login: (username: string, password: string) =>
    req<TokenPair>(() => client.post('/auth/login', { username, password })),
  register: (body: RegisterBody) =>
    req<TokenPair>(() => client.post('/auth/register', body)),
  refresh: (refresh_token: string) =>
    req<TokenPair>(() => client.post('/auth/refresh', { refresh_token })),
  logout: () => req<{ ok: boolean }>(() => client.post('/auth/logout')),
  me: () => req<AuthUser>(() => client.get('/auth/me')),
  profile: () => req<Profile>(() => client.get('/auth/profile')),
  updateProfile: (body: UpdateProfileBody) =>
    req<Profile>(() => client.put('/auth/profile', body)),
};

/** 个人资料：本人可改姓名与联系方式 */
export interface Profile {
  id: number;
  username: string;
  real_name: string;
  email: string | null;
  phone: string | null;
  primary_dept_name: string | null;
  role_names: string | null;
  created_at: string;
  dept_names: string[];
  position_names: string[];
}

export interface UpdateProfileBody {
  real_name: string;
  email?: string;
  phone?: string;
}
