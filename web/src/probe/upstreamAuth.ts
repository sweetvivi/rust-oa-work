import { deskList, deskUpsert } from '@/api/desk';
import { probeCall } from './execute';
import { asRecord, assertUpstreamOk, bearer, findToken, num, str } from './parse';
import { ProbeContext, ProbeError } from './types';

/** 同一个上游地址和账号只保留一份登录 key，平台运营、平台消耗、供应商管理共用。 */
export interface UpstreamSession {
  id: string;
  base_url: string;
  username: string;
  access_token: string;
  refresh_token: string;
  auth_user_id: string;
  access_expires_at: number;
}

const pending = new Map<string, Promise<UpstreamSession>>();

export function jwtExp(token: string): number {
  const part = token.split('.')[1];
  if (!part) return 0;
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof json.exp === 'number' ? json.exp : 0;
  } catch {
    return 0;
  }
}

/** 只有 JWT 本身还没到过期前 30 秒，才跳过登录。没有 exp 的令牌必须再问一次上游。 */
export function accessStillValid(token?: string, expiresAt?: number) {
  if (!token?.trim()) return false;
  const exp = jwtExp(token);
  if (!exp) return false;
  const until = expiresAt && expiresAt > 0 ? Math.min(exp, expiresAt) : exp;
  return until * 1000 > Date.now() + 30_000;
}

function identity(baseUrl: string, username: string) {
  return {
    url: baseUrl.trim().replace(/\/+$/, '').toLowerCase(),
    username: username.trim().toLowerCase(),
  };
}

function sessionId(baseUrl: string, username: string) {
  const raw = `${identity(baseUrl, username).url}|${identity(baseUrl, username).username}`;
  let hash = 2166136261;
  for (let index = 0; index < raw.length; index += 1) {
    hash ^= raw.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `s${(hash >>> 0).toString(16)}`;
}

function originOf(baseUrl: string) {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return '';
  }
}

function refreshCookie(body: unknown) {
  const cookies = asRecord(body)?.__cookies;
  if (!Array.isArray(cookies)) return '';
  const row = cookies.find((item) => asRecord(item)?.name === 'new_api_refresh');
  return str(asRecord(row)?.value);
}

async function readSession(baseUrl: string, username: string): Promise<UpstreamSession | null> {
  const id = sessionId(baseUrl, username);
  const rows = await deskList<UpstreamSession>('upstream_sessions');
  return rows.find((row) => row?.id === id) ?? null;
}

async function writeSession(row: UpstreamSession) {
  await deskUpsert('upstream_sessions', row.id, row);
}

function issued(body: unknown, fallbackUser: string, fallbackRefresh: string): UpstreamSession | null {
  const token = findToken(body);
  if (!token) return null;
  const data = asRecord(asRecord(body)?.data) ?? {};
  const user = asRecord(data.user);
  const userId = num(user?.id) ?? num(data.id);
  return {
    id: '',
    base_url: '',
    username: '',
    access_token: token,
    refresh_token: refreshCookie(body) || str(data.refresh_token) || fallbackRefresh,
    auth_user_id: userId == null ? fallbackUser : String(userId),
    access_expires_at: num(data.access_expires_at) || jwtExp(token),
  };
}

async function keep(ctx: ProbeContext, row: Omit<UpstreamSession, 'id' | 'base_url' | 'username'>): Promise<UpstreamSession> {
  const saved: UpstreamSession = {
    id: sessionId(ctx.baseUrl, ctx.username || ''),
    base_url: ctx.baseUrl.trim().replace(/\/+$/, ''),
    username: (ctx.username || '').trim(),
    ...row,
  };
  await writeSession(saved).catch(() => undefined);
  return saved;
}

function reuseStored(ctx: ProbeContext, saved: UpstreamSession | null) {
  const current = ctx.accessToken?.trim() || '';
  const stored = saved?.access_token || '';
  const token = accessStillValid(current, jwtExp(current))
    ? current
    : accessStillValid(stored, saved?.access_expires_at)
      ? stored
      : current || stored;
  const fromSaved = token !== '' && token === stored && token !== current;
  return {
    token,
    refresh: ctx.refreshToken?.trim() || saved?.refresh_token || '',
    userId: ctx.authUserId || saved?.auth_user_id || '',
    expiresAt: jwtExp(token) || (fromSaved ? saved?.access_expires_at || 0 : 0),
    saved: token !== '' && token === stored ? saved : null,
  };
}

async function probeSelf(ctx: ProbeContext, token: string, userId: string) {
  const body = await probeCall(ctx, {
    method: 'GET',
    path: '/api/user/self',
    headers: { ...bearer(token), ...(userId ? { 'New-Api-User': userId } : {}) },
  });
  assertUpstreamOk(body, '登录已失效');
  const data = asRecord(asRecord(body)?.data);
  if (!data || data.id == null && data.quota == null && data.username == null) throw new ProbeError('登录已失效');
  return body;
}

/**
 * 统一取得 New API 会话。后台读取操作默认禁止密码降级，避免消费统计等自动任务反复创建登录设备。
 * 只有明确由用户触发的连接/同步操作才能传入 allowPassword=true。
 */
export function ensureNewapi(ctx: ProbeContext, allowPassword = false) {
  const key = `newapi:${sessionId(ctx.baseUrl, ctx.username || '')}`;
  const running = pending.get(key);
  if (running) return running as Promise<UpstreamSession>;
  const job = ensureNewapiInner(ctx, allowPassword).finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

async function ensureNewapiInner(ctx: ProbeContext, allowPassword: boolean): Promise<UpstreamSession> {
  const saved = await readSession(ctx.baseUrl, ctx.username || '').catch(() => null);
  const reused = reuseStored(ctx, saved);
  if (reused.saved && accessStillValid(reused.token, reused.expiresAt)) return reused.saved;
  if (accessStillValid(reused.token, reused.expiresAt)) {
    return keep(ctx, {
      access_token: reused.token,
      refresh_token: reused.refresh,
      auth_user_id: reused.userId,
      access_expires_at: reused.expiresAt,
    });
  }
  const { refresh, userId } = reused;
  if (refresh) {
    try {
      const body = await probeCall(ctx, {
        method: 'POST',
        path: '/api/user/auth/refresh',
        headers: {
          Cookie: `new_api_refresh=${refresh}`,
          ...(originOf(ctx.baseUrl) ? { Origin: originOf(ctx.baseUrl) } : {}),
        },
      });
      assertUpstreamOk(body, '刷新登录失败');
      const next = issued(body, userId, refresh);
      if (next) return keep(ctx, next);
    } catch {
      // 这个站点没有刷新接口，或刷新 key 已失效，继续用现有令牌或账号密码。
    }
  }
  const token = reused.token;
  if (token) {
    try {
      const body = await probeSelf(ctx, token, userId);
      const selfId = num(asRecord(asRecord(body)?.data)?.id);
      return keep(ctx, {
        access_token: token,
        refresh_token: refresh,
        auth_user_id: selfId == null ? userId : String(selfId),
        access_expires_at: jwtExp(token),
      });
    } catch {
      // 现有令牌已经被站点拒绝。
    }
  }
  if (!allowPassword) {
    throw new ProbeError('上游会话已失效，请在平台同步或连接操作中手动重新登录；平台消耗不会自动提交密码');
  }
  if (!ctx.username?.trim() || !ctx.password) throw new ProbeError('请先填写平台用户名和密码');
  const body = await probeCall(ctx, {
    method: 'POST',
    path: '/api/user/login',
    body: { username: ctx.username.trim(), password: ctx.password },
  });
  const data = asRecord(asRecord(body)?.data);
  if (data?.require_2fa === true) throw new ProbeError('该账号开启了两步验证，无法自动登录');
  assertUpstreamOk(body, '登录失败');
  const next = issued(body, userId, refresh);
  if (!next) throw new ProbeError('登录失败');
  return keep(ctx, next);
}

/** sub2api：优先复用或刷新；只有显式操作允许账号密码登录。 */
export function ensureSub2(ctx: ProbeContext, allowPassword: boolean) {
  const key = `sub2:${sessionId(ctx.baseUrl, ctx.username || ctx.accessToken || '')}`;
  const running = pending.get(key);
  if (running) return running as Promise<UpstreamSession>;
  const job = ensureSub2Inner(ctx, allowPassword).finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

async function probeSub2(ctx: ProbeContext, token: string) {
  const body = await probeCall(ctx, {
    method: 'GET',
    path: '/api/v1/user/profile',
    headers: bearer(token),
  });
  assertUpstreamOk(body, '登录令牌已失效');
  return body;
}

async function ensureSub2Inner(ctx: ProbeContext, allowPassword: boolean): Promise<UpstreamSession> {
  const saved = await readSession(ctx.baseUrl, ctx.username || ctx.accessToken || '').catch(() => null);
  const reused = reuseStored(ctx, saved);
  if (reused.token && accessStillValid(reused.token, reused.expiresAt)) {
    if (reused.saved) return reused.saved;
    return keep(ctx, {
      access_token: reused.token,
      refresh_token: reused.refresh,
      auth_user_id: reused.userId,
      access_expires_at: reused.expiresAt,
    });
  }
  const { refresh, userId } = reused;
  if (refresh) {
    try {
      const body = await probeCall(ctx, {
        method: 'POST',
        path: '/api/v1/auth/refresh',
        body: { refresh_token: refresh },
      });
      assertUpstreamOk(body, '刷新登录失败');
      const next = issued(body, userId, refresh);
      if (next) return keep(ctx, next);
    } catch {
      // 继续用现有令牌向站点确认，确认失败再账号密码登录。
    }
  }
  const token = reused.token;
  if (token) {
    try {
      await probeSub2(ctx, token);
      return keep(ctx, {
        access_token: token,
        refresh_token: refresh,
        auth_user_id: userId,
        access_expires_at: jwtExp(token),
      });
    } catch {
      // 站点已拒绝这个令牌。
    }
  }
  const username = ctx.username?.trim() || '';
  if (!allowPassword || !username || !ctx.password) {
    throw new ProbeError(token ? '登录令牌已失效' : '请先填写账号或登录令牌');
  }
  const body = await probeCall(ctx, {
    method: 'POST',
    path: '/api/v1/auth/login',
    body: { username, ...(username.includes('@') ? { email: username } : {}), password: ctx.password },
  });
  assertUpstreamOk(body, '登录失败');
  const next = issued(body, userId, refresh);
  if (!next) throw new ProbeError('登录失败');
  return keep(ctx, next);
}
