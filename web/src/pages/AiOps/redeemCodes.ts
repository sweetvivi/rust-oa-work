import { deskList, deskUpsert } from '@/api/desk';
import { enabledProxies } from '@/api/proxies';
import { type PlatformSite, platformApi } from '@/api/platforms';
import { probeCall } from '@/probe/execute';
import { asRecord, assertUpstreamOk, bearer, num, str } from '@/probe/parse';
import { ProbeError, type ProbeContext } from '@/probe/types';
import { ensureNewapi, ensureSub2 } from '@/probe/upstreamAuth';

export type RedeemPurpose = 'test' | 'topup';
export type ExpireKind = 'never' | 'month' | 'week' | 'day';

export interface RedeemCode {
  id: string;
  name: string;
  code: string;
  amount: number | null;
  purpose: RedeemPurpose | '';
  status: string;
  expired_at: string;
  created_at: string;
  /** New API 原始额度，改名称时原样带回，避免把额度写成 0 */
  quota?: number | null;
  expired_unix?: number;
}

const QUOTA_PER_USD = 500_000;
const YIHONG_RATE = 7.3;

interface LocalMeta {
  code: string;
  name: string;
  purpose: RedeemPurpose;
}

interface DeskRows<T> {
  id: number;
  rows: T[];
}

async function loadBucket<T>(bucket: string): Promise<DeskRows<T>[]> {
  return (await deskList<DeskRows<T>>(bucket)).filter((item) => item && typeof item.id === 'number' && Array.isArray(item.rows));
}

async function loadMeta(platformId: number): Promise<LocalMeta[]> {
  const items = await loadBucket<LocalMeta>('redeem_meta');
  return items.find((item) => item.id === platformId)?.rows || [];
}

async function saveMeta(platformId: number, rows: LocalMeta[]) {
  await deskUpsert('redeem_meta', String(platformId), { id: platformId, rows });
}

export async function loadRedeemList(platformId: number): Promise<RedeemCode[]> {
  const items = await loadBucket<RedeemCode>('redeem_list');
  return items.find((item) => item.id === platformId)?.rows || [];
}

export async function saveRedeemList(platformId: number, rows: RedeemCode[]) {
  await deskUpsert('redeem_list', String(platformId), { id: platformId, rows });
}

async function remember(platformId: number, rows: LocalMeta[]) {
  const current = await loadMeta(platformId);
  const byCode = new Map(current.map((item) => [item.code, item]));
  rows.forEach((item) => { if (item.code) byCode.set(item.code, item); });
  await saveMeta(platformId, [...byCode.values()]);
}

export function isSub2(protocol: string) {
  return protocol === 'su2api' || protocol === 'su2api-token';
}

export function expiredUnix(kind: ExpireKind, clock: string) {
  if (kind === 'never') return 0;
  if (clock && !/^\d{2}:\d{2}:\d{2}$/.test(clock)) throw new ProbeError('时间格式为 00:00:00');
  const date = new Date();
  if (kind === 'month') date.setMonth(date.getMonth() + 1);
  if (kind === 'week') date.setDate(date.getDate() + 7);
  if (kind === 'day') date.setDate(date.getDate() + 1);
  const [hour, minute, second] = (clock || '00:00:00').split(':').map((item) => Number(item) || 0);
  date.setHours(hour, minute, second, 0);
  const unix = Math.floor(date.getTime() / 1000);
  if (!Number.isFinite(unix) || unix * 1000 <= Date.now()) throw new ProbeError('过期时间需要晚于当前时间');
  return unix;
}

function query(params: Record<string, string>) {
  const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*~]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return Object.entries(params).map(([key, value]) => `${encode(key)}=${encode(value)}`).join('&');
}

async function currentSite(site: PlatformSite) {
  return (await platformApi.get(site.id)) ?? site;
}

async function proxyContext(site: PlatformSite): Promise<Partial<ProbeContext>> {
  if (!site.use_proxy) return {};
  const proxies = (await enabledProxies()).map((item) => ({
    enabled: true,
    host: item.host,
    port: item.port,
    username: item.username,
    password: item.password,
  }));
  if (!proxies.length) throw new ProbeError('已开启代理，请先在「代理设置」里添加并启用代理');
  return { proxies, socks5: proxies[0] };
}

async function contextOf(site: PlatformSite): Promise<ProbeContext> {
  return {
    baseUrl: site.base_url,
    username: site.username,
    password: site.password,
    accessToken: site.access_token || undefined,
    refreshToken: site.refresh_token || undefined,
    authUserId: site.auth_user_id || undefined,
    ...(await proxyContext(site)),
  };
}

async function newapiSession(site: PlatformSite) {
  // 兑换码操作由用户显式触发，必要时允许一次密码登录重建会话。
  const session = await ensureNewapi(await contextOf(site), true);
  if (session.access_token !== site.access_token || session.auth_user_id !== site.auth_user_id) {
    await platformApi.rememberAuth(site.id, {
      access_token: session.access_token,
      auth_user_id: session.auth_user_id,
      ...(session.refresh_token ? { refresh_token: session.refresh_token } : {}),
    }).catch(() => undefined);
  }
  return { ...bearer(session.access_token), ...(session.auth_user_id ? { 'New-Api-User': session.auth_user_id } : {}) };
}

async function sub2Session(site: PlatformSite) {
  // 兑换码操作由用户显式触发，必要时允许一次密码登录重建会话。
  const session = await ensureSub2(await contextOf(site), site.protocol !== 'su2api-token');
  if (session.access_token !== site.access_token || (session.refresh_token && session.refresh_token !== site.refresh_token)) {
    await platformApi.rememberAuth(site.id, {
      access_token: session.access_token,
      ...(session.refresh_token ? { refresh_token: session.refresh_token } : {}),
    }).catch(() => undefined);
  }
  return bearer(session.access_token);
}

function itemsOf(body: unknown): unknown[] {
  const root = asRecord(body);
  const data = root?.data;
  if (Array.isArray(data)) return data;
  const record = asRecord(data);
  for (const key of ['items', 'list', 'codes', 'redeem_codes']) {
    if (Array.isArray(record?.[key])) return record[key] as unknown[];
  }
  return [];
}

function stamp(value: unknown) {
  if (typeof value === 'number' && value > 0) return new Date(value > 10_000_000_000 ? value : value * 1000).toISOString();
  if (typeof value === 'string' && value) return value;
  return '';
}

function newapiAmount(quota: number | null, points: boolean) {
  if (quota == null) return null;
  const usd = quota / QUOTA_PER_USD;
  return points ? usd * YIHONG_RATE : usd;
}

async function attach(platformId: number, rows: RedeemCode[]) {
  const meta = new Map((await loadMeta(platformId)).map((item) => [item.code, item]));
  return rows.map((row) => {
    const saved = meta.get(row.code);
    return saved ? { ...row, name: saved.name || row.name, purpose: saved.purpose || row.purpose } : row;
  });
}

const FETCH_PAGE = 100;
const FETCH_LIMIT = 1000;

async function pullNewapi(site: PlatformSite, headers: Record<string, string>, keyword: string, page: number) {
  const points = site.protocol === 'newapi-yihong';
  const path = keyword
    ? `/api/redemption/search?${query({ keyword, p: String(page), page_size: String(FETCH_PAGE) })}`
    : `/api/redemption/?${query({ p: String(page), page_size: String(FETCH_PAGE) })}`;
  const body = await probeCall(await contextOf(site), { method: 'GET', path, headers });
  assertUpstreamOk(body, '拉取兑换码失败');
  const total = num(asRecord(asRecord(body)?.data)?.total);
  const rows = itemsOf(body).flatMap((item) => {
    const row = asRecord(item);
    const id = num(row?.id);
    if (id == null) return [];
    const status = num(row?.status);
    const expired = num(row?.expired_time) ?? 0;
    let label = status === 3 ? '已使用' : status === 2 ? '已禁用' : '未使用';
    if (status === 1 && expired > 0 && expired * 1000 < Date.now()) label = '已过期';
    return [{
      id: String(id),
      name: str(row?.name),
      code: str(row?.key),
      amount: newapiAmount(num(row?.quota), points),
      purpose: '' as const,
      status: label,
      expired_at: expired > 0 ? stamp(expired) : '',
      created_at: stamp(row?.created_time),
      quota: num(row?.quota),
      expired_unix: expired,
    }];
  });
  return { rows, total };
}

async function listNewapi(site: PlatformSite, keyword: string) {
  const headers = await newapiSession(site);
  const rows: RedeemCode[] = [];
  const seen = new Set<string>();
  for (let page = 1; rows.length < FETCH_LIMIT; page += 1) {
    const batch = await pullNewapi(site, headers, keyword, page);
    batch.rows.forEach((item) => {
      if (seen.has(item.id) || rows.length >= FETCH_LIMIT) return;
      seen.add(item.id);
      rows.push(item);
    });
    if (batch.rows.length < FETCH_PAGE) break;
    if (batch.total != null && seen.size >= batch.total) break;
  }
  return await attach(site.id, rows);
}

async function pullSub2(site: PlatformSite, headers: Record<string, string>, keyword: string) {
  const path = `/api/v1/admin/redeem-codes?${query({
    page: '1', page_size: String(FETCH_LIMIT), type: 'balance', sort_by: 'id', sort_order: 'desc', ...(keyword ? { search: keyword } : {}),
  })}`;
  const body = await probeCall(await contextOf(site), { method: 'GET', path, headers });
  assertUpstreamOk(body, '拉取兑换码失败');
  return itemsOf(body).flatMap((item) => {
    const row = asRecord(item);
    const id = num(row?.id);
    const kind = str(row?.type).toLowerCase();
    if (id == null || (kind && kind !== 'balance' && kind !== '余额')) return [];
    const status = str(row?.status);
    const label = status === 'used' ? '已使用' : status === 'expired' ? '已过期' : status === 'disabled' ? '已禁用' : '未使用';
    return [{
      id: String(id),
      name: str(row?.notes) || str(row?.name),
      code: str(row?.code),
      amount: num(row?.value),
      purpose: '' as const,
      status: label,
      expired_at: stamp(row?.expires_at) || stamp(row?.expire_at),
      created_at: stamp(row?.created_at) || stamp(row?.createdAt) || stamp(row?.create_time),
    }];
  });
}

async function listSub2(site: PlatformSite, keyword: string) {
  const headers = await sub2Session(site);
  const recent = await pullSub2(site, headers, '');
  const extra = keyword ? await pullSub2(site, headers, keyword) : [];
  const seen = new Set<string>();
  const rows = [...extra, ...recent].filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return await attach(site.id, rows);
}

function savedCodes(body: unknown, name: string, purpose: RedeemPurpose) {
  return itemsOf(body).flatMap((item) => {
    if (typeof item === 'string' && item.trim()) return [{ code: item.trim(), name, purpose }];
    const row = asRecord(item);
    const code = str(row?.code) || str(row?.key);
    return code ? [{ code, name, purpose }] : [];
  });
}

export async function refreshRedeemList(site: PlatformSite) {
  const rows = await listRedeemCodes(site, '');
  await saveRedeemList(site.id, rows);
  return rows;
}

export async function listRedeemCodes(site: PlatformSite, keyword: string) {
  const fresh = await currentSite(site);
  if (!fresh.base_url) throw new ProbeError('请先填写基础地址');
  const text = keyword.trim();
  return isSub2(fresh.protocol) ? listSub2(fresh, text) : listNewapi(fresh, text);
}

export async function createRedeemCodes(site: PlatformSite, input: {
  name: string;
  amount: number;
  count: number;
  purpose: RedeemPurpose;
  expire: ExpireKind;
  clock: string;
}) {
  const fresh = await currentSite(site);
  const purpose = input.purpose;
  const name = input.name.trim();
  if (isSub2(fresh.protocol)) {
    const headers = {
      ...await sub2Session(fresh),
      'Idempotency-Key': `redeem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };
    const expires = expiredUnix(input.expire, input.clock);
    const body = await probeCall(await contextOf(fresh), {
      method: 'POST',
      path: '/api/v1/admin/redeem-codes/generate',
      headers,
      body: {
        count: input.count,
        type: 'balance',
        value: input.amount,
        ...(expires ? { expires_at: new Date(expires * 1000).toISOString() } : {}),
      },
    });
    assertUpstreamOk(body, '创建兑换码失败');
    const created = savedCodes(body, name, purpose);
    if (!created.length) throw new ProbeError('站点没有返回兑换码');
    await remember(fresh.id, created);
    return created.length;
  }
  const headers = await newapiSession(fresh);
  const points = fresh.protocol === 'newapi-yihong';
  const quota = points
    ? Math.round(input.amount / YIHONG_RATE * QUOTA_PER_USD)
    : Math.round(input.amount * QUOTA_PER_USD);
  const body = await probeCall(await contextOf(fresh), {
    method: 'POST',
    path: '/api/redemption/',
    headers,
    body: { name, quota, count: input.count, expired_time: expiredUnix(input.expire, input.clock) },
  });
  assertUpstreamOk(body, '创建兑换码失败');
  const created = savedCodes(body, name, purpose);
  if (!created.length) throw new ProbeError('站点没有返回兑换码');
  await remember(fresh.id, created);
  return created.length;
}

export async function updateRedeemCode(site: PlatformSite, row: RedeemCode, input: { name: string; purpose: RedeemPurpose }) {
  const fresh = await currentSite(site);
  const name = input.name.trim();
  if (!name || [...name].length > 20) throw new ProbeError('名称需要 1-20 个字');
  if (!isSub2(fresh.protocol) && name !== row.name && row.quota != null) {
    const headers = await newapiSession(fresh);
    const body = await probeCall(await contextOf(fresh), {
      method: 'PUT',
      path: '/api/redemption/',
      headers,
      body: { id: Number(row.id), name, quota: row.quota, expired_time: row.expired_unix ?? 0 },
    });
    assertUpstreamOk(body, '修改兑换码失败');
  }
  if (row.code) await remember(fresh.id, [{ code: row.code, name, purpose: input.purpose }]);
  const next = (await loadRedeemList(fresh.id)).map((item) => (
    item.id === row.id && item.code === row.code ? { ...item, name, purpose: input.purpose } : item
  ));
  await saveRedeemList(fresh.id, next);
  return next;
}
