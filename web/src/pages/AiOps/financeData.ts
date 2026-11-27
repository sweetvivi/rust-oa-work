import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { deskList, deskUpsert } from '@/api/desk';
import { type Supplier, supplierApi } from '@/api/suppliers';
import { type PlatformSite } from '@/api/platforms';
import { probeCall } from '@/probe/execute';
import { asRecord, assertUpstreamOk, bearer, num, pickNumber } from '@/probe/parse';
import { ProbeError, type ProbeContext } from '@/probe/types';
import { ensureNewapi, ensureSub2 } from '@/probe/upstreamAuth';
import { proxyContext } from '../Suppliers/syncBalance';
import { isSub2 } from './redeemCodes';
import { isNewapi } from './syncNewapi';
import { fetchUsage, type UsageDay } from './usage';

dayjs.extend(utc);

const QUOTA_PER_USD = 500_000;
const YIHONG_RATE = 7.3;
const COST_KEYS = ['actual_cost', 'total_actual_cost', 'cost', 'total_cost', 'amount', 'quota'];

export type FinanceKind = 'platform' | 'supplier';

export interface HistoryRow {
  id: string;
  kind: FinanceKind;
  owner_id: number;
  date: string;
  amount: number;
}

function historyId(kind: FinanceKind, id: number, date: string) {
  return `${kind}-${id}-${date}`;
}

export async function loadHistory(): Promise<HistoryRow[]> {
  return (await deskList<HistoryRow>('finance_history')).filter((row) => row && (row.kind === 'platform' || row.kind === 'supplier'));
}

export function historyAmount(rows: HistoryRow[], kind: FinanceKind, id: number, date: string): number | null {
  const amount = rows.find((row) => row.kind === kind && row.owner_id === id && row.date === date)?.amount;
  return typeof amount === 'number' ? amount : null;
}

export async function saveHistory(kind: FinanceKind, id: number, date: string, amount: number) {
  const doc: HistoryRow = { id: historyId(kind, id, date), kind, owner_id: id, date, amount };
  await deskUpsert('finance_history', doc.id, doc);
}

function query(params: Record<string, string>) {
  const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*~]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return Object.entries(params).map(([key, value]) => `${encode(key)}=${encode(value)}`).join('&');
}

function dayBounds(date: string, minutes: number) {
  const start = dayjs(`${date}T00:00:00`).utcOffset(minutes, true);
  return { start: start.unix(), end: start.endOf('day').unix() };
}

async function mapPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>) {
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await task(current);
    }
  }));
}

async function contextOf(supplier: Supplier): Promise<ProbeContext> {
  return {
    baseUrl: supplier.base_url,
    username: supplier.username,
    password: supplier.password,
    accessToken: supplier.access_token || undefined,
    refreshToken: supplier.refresh_token || undefined,
    authUserId: supplier.auth_user_id || undefined,
    ...(await proxyContext(supplier)),
  };
}

async function freshSupplier(supplier: Supplier) {
  return (await supplierApi.get(supplier.id)) ?? supplier;
}

async function newapiHeaders(supplier: Supplier) {
  const fresh = await freshSupplier(supplier);
  const ctx = await contextOf(fresh);
  const session = await ensureNewapi(ctx);
  if (session.access_token !== fresh.access_token || session.auth_user_id !== fresh.auth_user_id) {
    await supplierApi.rememberAuth(fresh.id, {
      access_token: session.access_token,
      auth_user_id: session.auth_user_id,
      ...(session.refresh_token ? { refresh_token: session.refresh_token } : {}),
    }).catch(() => undefined);
  }
  return {
    ctx: { ...ctx, accessToken: session.access_token, refreshToken: session.refresh_token, authUserId: session.auth_user_id },
    headers: { ...bearer(session.access_token), ...(session.auth_user_id ? { 'New-Api-User': session.auth_user_id } : {}) },
    points: fresh.platform === 'newapi-yihong',
  };
}

async function sub2Headers(supplier: Supplier) {
  const fresh = await freshSupplier(supplier);
  const ctx = await contextOf(fresh);
  // 平台消耗是后台批量读取：只能复用或刷新会话，绝不自动提交密码。
  const session = await ensureSub2(ctx, false);
  if (session.access_token !== fresh.access_token || (session.refresh_token && session.refresh_token !== fresh.refresh_token)) {
    await supplierApi.rememberAuth(fresh.id, {
      access_token: session.access_token,
      ...(session.refresh_token ? { refresh_token: session.refresh_token } : {}),
    }).catch(() => undefined);
  }
  return {
    ctx: { ...ctx, accessToken: session.access_token, refreshToken: session.refresh_token },
    headers: bearer(session.access_token),
  };
}

async function yihongScale(ctx: ProbeContext, points: boolean) {
  if (!points) return { perUnit: QUOTA_PER_USD, rate: 1 };
  const body = await probeCall(ctx, { method: 'GET', path: '/api/status' }).catch(() => null);
  const data = asRecord(asRecord(body)?.data) ?? {};
  const perUnit = num(data.quota_per_unit);
  const rate = num(data.custom_currency_exchange_rate);
  return {
    perUnit: perUnit && perUnit > 0 ? perUnit : QUOTA_PER_USD,
    rate: rate && rate > 0 ? rate : YIHONG_RATE,
  };
}

export async function fetchSupplierDays(supplier: Supplier, dates: string[], minutes: number): Promise<UsageDay[]> {
  const wanted = [...new Set(dates)].sort();
  if (!wanted.length) return [];
  if (!supplier.base_url) throw new ProbeError('请先填写基础地址');
  const amounts = new Map<string, number>();
  if (isNewapi(supplier.platform)) {
    const session = await newapiHeaders(supplier);
    const scale = await yihongScale(session.ctx, session.points);
    await mapPool(wanted, 4, async (date) => {
      const bounds = dayBounds(date, minutes);
      const body = await probeCall(session.ctx, {
        method: 'GET',
        path: `/api/log/self/stat?type=2&start_timestamp=${bounds.start}&end_timestamp=${bounds.end}`,
        headers: session.headers,
      });
      assertUpstreamOk(body, '拉取消费失败');
      const quota = num(asRecord(asRecord(body)?.data)?.quota) ?? 0;
      amounts.set(date, quota / scale.perUnit * scale.rate);
    });
  } else if (isSub2(supplier.platform)) {
    const session = await sub2Headers(supplier);
    await mapPool(wanted, 4, async (date) => {
      const body = await probeCall(session.ctx, {
        method: 'GET',
        path: `/api/v1/usage/stats?${query({ start_date: date, end_date: date, timezone: 'Asia/Shanghai' })}`,
        headers: session.headers,
      });
      assertUpstreamOk(body, '拉取消费失败');
      amounts.set(date, pickNumber(body, COST_KEYS) ?? 0);
    });
  } else {
    throw new ProbeError('当前协议暂不支持消费统计');
  }
  return wanted.map((date) => ({ date, amount: amounts.get(date) ?? 0 }));
}

export async function fetchPlatformDays(site: PlatformSite, dates: string[], minutes: number) {
  if (!dates.length) return [];
  const days = await fetchUsage(site, dates[0], dates[dates.length - 1], minutes);
  const wanted = new Set(dates);
  return days.filter((day) => wanted.has(day.date));
}
