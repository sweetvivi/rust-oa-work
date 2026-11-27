import axios, { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { message } from 'antd';
import { useUserStore, type AuthUser } from '@/store/user';

/** 后端统一响应结构 */
export interface ApiEnvelope<T> {
  code: number;
  msg: string;
  data: T | null;
}

const client = axios.create({ baseURL: '/api', timeout: 30_000 });
const raw = axios.create({ baseURL: '/api', timeout: 30_000 });

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean };

function isPublicAuth(url?: string) {
  return !!url && /\/auth\/(login|register|refresh)(?:\?|$)/.test(url);
}

let renewing: Promise<string | null> | null = null;

/** 访问令牌过期时，用刷新令牌换一对新令牌。同一次过期只换一次。 */
function renewAccess() {
  if (!renewing) {
    renewing = (async () => {
      const refreshToken = useUserStore.getState().refreshToken;
      if (!refreshToken) return null;
      try {
        const resp = await raw.post<ApiEnvelope<{ access_token: string; refresh_token: string; user: AuthUser }>>(
          '/auth/refresh',
          { refresh_token: refreshToken },
        );
        const data = resp.data?.data;
        if (!resp.data || resp.data.code !== 0 || !data?.access_token || !data.refresh_token) return null;
        const user = data.user || useUserStore.getState().user;
        if (!user) return null;
        useUserStore.getState().setAuth(data.access_token, data.refresh_token, user);
        return data.access_token;
      } catch {
        return null;
      }
    })().finally(() => {
      renewing = null;
    });
  }
  return renewing;
}

client.interceptors.request.use((cfg) => {
  const token = useUserStore.getState().token;
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

client.interceptors.response.use(
  (resp: AxiosResponse<ApiEnvelope<any>>) => {
    // 后端返回 code != 0 时统一走错误分支
    const body = resp.data;
    if (body && typeof body === 'object' && 'code' in body && body.code !== 0) {
      message.error(body.msg || '请求失败');
      return Promise.reject(new Error(body.msg || 'request error'));
    }
    return resp;
  },
  async (err: AxiosError<ApiEnvelope<any>>) => {
    const status = err.response?.status;
    const cfg = err.config as RetryConfig | undefined;
    if (status === 401 && cfg && !cfg._retry && !isPublicAuth(cfg.url)) {
      const token = await renewAccess();
      if (token) {
        cfg._retry = true;
        cfg.headers.Authorization = `Bearer ${token}`;
        return client.request(cfg);
      }
      useUserStore.getState().clear();
      if (!window.location.pathname.startsWith('/login')) window.location.href = '/login';
    }
    const msg = err.response?.data?.msg || err.message || '网络错误';
    message.error(msg);
    return Promise.reject(err);
  }
);

/** 取出 envelope 中的 data */
export async function req<T>(
  fn: () => Promise<AxiosResponse<ApiEnvelope<T>>>
): Promise<T> {
  const r = await fn();
  return r.data.data as T;
}

export default client;
