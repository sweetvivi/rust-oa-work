import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface AuthUser {
  user_id: number;
  username: string;
  real_name: string;
  primary_dept_id: number | null;
  dept_ids: number[];
  position_ids: number[];
  role_codes: string[];
  permissions: string[];
  /**
   * 后端 AuthUser.data_scope 是 DataScopeKind 的 snake_case 序列化结果，
   * 枚举 SelfOnly 输出的是 `self_only`（不是 `self`），这里如实声明，
   * 避免下游按 `self` 判断时静默失效。
   */
  data_scope: 'all' | 'dept' | 'dept_own' | 'self_only' | 'self' | 'custom';
  custom_scope_dept_ids: number[];
  scope_dept_ids?: number[];
  is_super: boolean;
}

interface UserState {
  token: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  setAuth: (t: string, r: string, u: AuthUser) => void;
  clear: () => void;
  hasPerm: (code: string) => boolean;
}

export const useUserStore = create<UserState>()(
  persist(
    (set, get) => ({
      token: null,
      refreshToken: null,
      user: null,
      setAuth: (token, refreshToken, user) => set({ token, refreshToken, user }),
      clear: () => set({ token: null, refreshToken: null, user: null }),
      hasPerm: (code) => {
        const u = get().user;
        if (!u) return false;
        return u.is_super || (u.permissions || []).includes(code);
      },
    }),
    { name: 'rust_oa_auth' }
  )
);
