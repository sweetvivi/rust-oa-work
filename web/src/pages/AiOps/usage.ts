import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { deskList, deskUpsert } from '@/api/desk';
import { enabledProxies } from '@/api/proxies';
import { type PlatformSite, platformApi } from '@/api/platforms';
import { probeCall } from '@/probe/execute';
import { asRecord, assertUpstreamOk, bearer, num, pickNumber, str } from '@/probe/parse';
import { ProbeError, type ProbeContext } from '@/probe/types';
import { ensureNewapi, ensureSub2 } from '@/probe/upstreamAuth';
import { isNewapi } from './syncNewapi';
import { isSub2 } from './redeemCodes';

dayjs.extend(utc);

const QUOTA_PER_USD = 500_000;
const YIHONG_RATE = 7.3;
const COST_KEYS = ['actual_cost', 'total_actual_cost', 'cost', 'total_cost', 'amount', 'quota'];
const TODAY_TTL = 60 * 60 * 1000;

export interface TodayRow {
  id: number;
  amount: number;
  at: number;
  date: string;
}

export async function loadTodayRows(): Promise<TodayRow[]> {
  return (await deskList<TodayRow>('usage_today')).filter((row) => row && typeof row.id === 'number');
}

export function todayAmount(rows: TodayRow[], id: number, date: string): number | null {
  const row = rows.find((item) => item.id === id);
  return row && row.date === date && typeof row.amount === 'number' ? row.amount : null;
}

export function todayIsFresh(rows: TodayRow[], id: number, date: string, now = Date.now()) {
  const row = rows.find((item) => item.id === id);
  return Boolean(row && row.date === date && typeof row.at === 'number' && now - row.at < TODAY_TTL);
}

export async function saveTodayAmount(id: number, date: string, amount: number) {
  await deskUpsert('usage_today', String(id), { id, amount, at: Date.now(), date });
}

export interface UsageDay {
  date: string;
  amount: number;
}

export function supportsUsage(protocol: string) {
  return isNewapi(protocol) || isSub2(protocol);
}

export function formatUsage(protocol: string, amount: number) {
  if (protocol === 'newapi-yihong') return `积分 ${Number(amount.toFixed(2))}`;
  return `$${Number(amount.toFixed(4))}`;
}

export function usageText(site: PlatformSite, days: UsageDay[]) {
  const total = days.reduce((sum, day) => sum + day.amount, 0);
  return [
    `平台名: ${site.name}`,
    `地址: ${site.base_url}`,
    '----------------',
    ...days.map((day) => `${day.date}  ${formatUsage(site.protocol, day.amount)}`),
    '------------------',
    `总计  ${formatUsage(site.protocol, total)}`,
  ].join('\n');
}

export function eachDay(start: string, end: string) {
  const days: string[] = [];
  let cursor = dayjs(start);
  const last = dayjs(end);
  while (cursor.isValid() && !cursor.isAfter(last, 'day') && days.length < 120) {
    days.push(cursor.format('YYYY-MM-DD'));
    cursor = cursor.add(1, 'day');
  }
  return days;
}

function query(params: Record<string, string>) {
  const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*~]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return Object.entries(params).map(([key, value]) => `${encode(key)}=${encode(value)}`).join('&');
}

function dayBounds(date: string, minutes: number) {
  const start = dayjs(`${date}T00:00:00`).utcOffset(minutes, true);
  return { start: start.unix(), end: start.endOf('day').unix() };
}

function dateOf(value: unknown, minutes: number) {
  if (typeof value === 'number' && value > 0) {
    const ms = value > 10_000_000_000 ? value : value * 1000;
    return dayjs(ms).utcOffset(minutes).format('YYYY-MM-DD');
  }
  const text = str(value);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : '';
}

function fillDays(start: string, end: string, amounts: Map<string, number>): UsageDay[] {
  return eachDay(start, end).map((date) => ({ date, amount: amounts.get(date) ?? 0 }));
}

async function mapPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>) {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await task(current);
    }
  });
  await Promise.all(workers);
}

async function proxyContext(site: PlatformSite): Promise<Partial<ProbeContext>> {
  if (!site.use_proxy) return {};
  const proxies = (await enabledProxies()).map((item) => ({
    enabled: true, host: item.host, port: item.port, username: item.username, password: item.password,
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

async function currentSite(site: PlatformSite) {
  return (await platformApi.get(site.id)) ?? site;
}

async function newapiSession(site: PlatformSite) {
  const session = await ensureNewapi(await contextOf(site));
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
  // 平台消耗是后台批量读取：只能复用或刷新会话，绝不自动提交密码。
  const session = await ensureSub2(await contextOf(site), false);
  if (session.access_token !== site.access_token || (session.refresh_token && session.refresh_token !== site.refresh_token)) {
    await platformApi.rememberAuth(site.id, {
      access_token: session.access_token,
      ...(session.refresh_token ? { refresh_token: session.refresh_token } : {}),
    }).catch(() => undefined);
  }
  return bearer(session.access_token);
}

async function yihongScale(site: PlatformSite) {
  if (site.protocol !== 'newapi-yihong') return { perUnit: QUOTA_PER_USD, rate: 1 };
  const body = await probeCall(await contextOf(site), { method: 'GET', path: '/api/status' }).catch(() => null);
  const data = asRecord(asRecord(body)?.data) ?? {};
  const perUnit = num(data.quota_per_unit);
  const rate = num(data.custom_currency_exchange_rate);
  return {
    perUnit: perUnit && perUnit > 0 ? perUnit : QUOTA_PER_USD,
    rate: rate && rate > 0 ? rate : YIHONG_RATE,
  };
}

function moneyFromQuota(quota: number, scale: { perUnit: number; rate: number }) {
  return quota / scale.perUnit * scale.rate;
}

async function newapiDay(ctx: ProbeContext, headers: Record<string, string>, date: string, minutes: number, scale: { perUnit: number; rate: number }) {
  const bounds = dayBounds(date, minutes);
  const body = await probeCall(ctx, {
    method: 'GET',
    path: `/api/log/stat?type=2&start_timestamp=${bounds.start}&end_timestamp=${bounds.end}`,
    headers,
  });
  assertUpstreamOk(body, '拉取消费失败');
  const quota = num(asRecord(asRecord(body)?.data)?.quota) ?? 0;
  return moneyFromQuota(quota, scale);
}

async function fetchNewapi(site: PlatformSite, headers: Record<string, string>, start: string, end: string, minutes: number) {
  const ctx = await contextOf(site);
  const scale = await yihongScale(site);
  const days = eachDay(start, end);
  const bounds = { start: dayBounds(start, minutes).start, end: dayBounds(end, minutes).end };
  const amounts = new Map<string, number>();
  try {
    const body = await probeCall(ctx, {
      method: 'GET',
      path: `/api/data/?start_timestamp=${bounds.start}&end_timestamp=${bounds.end}`,
      headers,
    });
    assertUpstreamOk(body, '拉取消费失败');
    const raw = asRecord(body)?.data;
    const rows = Array.isArray(raw) ? raw : [];
    rows.forEach((item) => {
      const row = asRecord(item);
      const date = dateOf(row?.created_at, minutes);
      const quota = num(row?.quota);
      if (!date || quota == null) return;
      amounts.set(date, (amounts.get(date) ?? 0) + moneyFromQuota(quota, scale));
    });
  } catch {
    amounts.clear();
  }
  if (!amounts.size) {
    await mapPool(days, 4, async (date) => {
      amounts.set(date, await newapiDay(ctx, headers, date, minutes, scale));
    });
  } else if (end === dayjs().utcOffset(minutes).format('YYYY-MM-DD')) {
    amounts.set(end, await newapiDay(ctx, headers, end, minutes, scale));
  }
  return fillDays(start, end, amounts);
}

function trendRows(body: unknown) {
  const data = asRecord(asRecord(body)?.data);
  const trend = data?.trend ?? data?.items ?? data?.list ?? asRecord(body)?.data;
  return Array.isArray(trend) ? trend : [];
}

async function sub2Day(ctx: ProbeContext, headers: Record<string, string>, date: string) {
  const body = await probeCall(ctx, {
    method: 'GET',
    path: `/api/v1/admin/usage/stats?${query({ start_date: date, end_date: date, timezone: 'Asia/Shanghai' })}`,
    headers,
  });
  assertUpstreamOk(body, '拉取消费失败');
  return pickNumber(body, COST_KEYS) ?? 0;
}

async function fetchSub2(site: PlatformSite, headers: Record<string, string>, start: string, end: string, minutes: number) {
  const ctx = await contextOf(site);
  const amounts = new Map<string, number>();
  try {
    const body = await probeCall(ctx, {
      method: 'GET',
      path: `/api/v1/admin/dashboard/trend?${query({
        start_date: start, end_date: end, granularity: 'day', timezone: 'Asia/Shanghai',
      })}`,
      headers,
    });
    assertUpstreamOk(body, '拉取消费失败');
    trendRows(body).forEach((item) => {
      const row = asRecord(item);
      const date = dateOf(row?.date ?? row?.day ?? row?.bucket ?? row?.time ?? row?.created_at, minutes);
      const amount = pickNumber(row, COST_KEYS);
      if (!date || amount == null) return;
      amounts.set(date, (amounts.get(date) ?? 0) + amount);
    });
  } catch {
    amounts.clear();
  }
  if (!amounts.size) {
    await mapPool(eachDay(start, end), 4, async (date) => {
      amounts.set(date, await sub2Day(ctx, headers, date));
    });
  }
  return fillDays(start, end, amounts);
}

export async function fetchUsage(site: PlatformSite, start: string, end: string, minutes: number) {
  const fresh = await currentSite(site);
  if (!fresh.base_url) throw new ProbeError('请先填写基础地址');
  if (!eachDay(start, end).length) throw new ProbeError('请选择时间范围');
  if (isSub2(fresh.protocol)) return fetchSub2(fresh, await sub2Session(fresh), start, end, minutes);
  if (isNewapi(fresh.protocol)) return fetchNewapi(fresh, await newapiSession(fresh), start, end, minutes);
  throw new ProbeError('当前协议暂不支持消费统计');
}
