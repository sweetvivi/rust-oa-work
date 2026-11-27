import { utc8Today } from '@/utils/utc8';
import { assertUpstreamOk, asRecord, bearer, findToken, num, openaiModelNames, payloadError, str, unique } from './parse';
import { GroupQuote, ModelQuote, ProbeAdapter, ProbeError, ProbeStep, RatioQuote } from './types';

/** new-api 默认 500000 额度 = 1 美元。 */
const QUOTA_PER_USD = 500_000;

function pricingRows(body: unknown): Record<string, unknown>[] {
  const root = asRecord(body);
  if (!root) return [];
  const data = root.data;
  if (Array.isArray(data)) return data.map(asRecord).filter((row): row is Record<string, unknown> => Boolean(row));
  const nested = asRecord(data);
  if (!nested) return [];
  for (const key of ['model_info', 'models', 'items']) {
    if (Array.isArray(nested[key])) {
      return (nested[key] as unknown[]).map(asRecord).filter((row): row is Record<string, unknown> => Boolean(row));
    }
  }
  return [];
}

function groupsOf(body: unknown): GroupQuote[] {
  const root = asRecord(body);
  const ratios = asRecord(root?.group_ratio) ?? {};
  const labels = asRecord(root?.usable_group) ?? {};
  return Object.entries(ratios).flatMap(([name, value]) => {
    const ratio = num(value);
    if (ratio == null) return [];
    return [{ name, label: str(labels[name]) || name, ratio }];
  });
}

function modelsOf(body: unknown): ModelQuote[] {
  return pricingRows(body).flatMap((row) => {
    const name = str(row.model_name) || str(row.model) || str(row.name);
    if (!name) return [];
    const price = num(row.model_price);
    return [{
      name,
      modelRatio: num(row.model_ratio),
      completionRatio: num(row.completion_ratio),
      price: price && price > 0 ? price : null,
    }];
  });
}

export const newapiAdapter: ProbeAdapter = {
  id: 'newapi',
  label: 'New API',
  modelSteps: () => [
    {
      id: 'models',
      missing: '请先填写渠道密钥',
      build: (_bag, ctx) => (ctx.apiKey ? { method: 'GET', path: '/v1/models', headers: bearer(ctx.apiKey) } : null),
    },
    {
      id: 'pricing',
      optional: true,
      build: (_bag, ctx) => ({ method: 'GET', path: '/api/pricing', headers: bearer(ctx.apiKey) }),
    },
  ],
  parseModels: (payloads) => {
    const failed = payloadError(payloads.models);
    if (failed) throw new ProbeError(failed);
    assertUpstreamOk(payloads.models, '拉取模型失败');
    const names = unique([...openaiModelNames(payloads.models), ...modelsOf(payloads.pricing).map((row) => row.name)]);
    if (!names.length) throw new ProbeError('上游没有返回模型');
    return names;
  },
  ratioSteps: () => [
    {
      id: 'pricing',
      missing: '请先填写渠道密钥',
      build: (_bag, ctx) => (ctx.apiKey ? { method: 'GET', path: '/api/pricing', headers: bearer(ctx.apiKey) } : null),
    },
    {
      id: 'models',
      optional: true,
      build: (_bag, ctx) => (ctx.apiKey ? { method: 'GET', path: '/v1/models', headers: bearer(ctx.apiKey) } : null),
    },
  ],
  parseRatios: (payloads) => {
    const failed = payloadError(payloads.pricing);
    if (failed) throw new ProbeError(failed);
    assertUpstreamOk(payloads.pricing, '拉取倍率失败');
    const priced = modelsOf(payloads.pricing);
    const known = new Set(priced.map((row) => row.name));
    const extra = openaiModelNames(payloads.models)
      .filter((name) => !known.has(name))
      .map((name) => ({ name, modelRatio: null, completionRatio: null, price: null }));
    const quote: RatioQuote = { groups: groupsOf(payloads.pricing), models: [...priced, ...extra] };
    if (!quote.models.length && !quote.groups.length) throw new ProbeError('没有解析到分组倍率或模型倍率');
    return quote;
  },
  balanceSteps: () => newapiBalanceSteps(false),
  parseBalance: (payloads) => interpretNewapiBalance(payloads, false),
};

export function newapiBalanceSteps(points: boolean): ProbeStep[] {
  const steps: ProbeStep[] = [
    {
      id: 'session',
      optional: true,
      build: (_bag, ctx) => {
        if (!ctx.accessToken?.trim()) return null;
        return {
          method: 'GET',
          path: '/api/user/self',
          headers: {
            ...bearer(ctx.accessToken),
            ...(ctx.authUserId ? { 'New-Api-User': ctx.authUserId } : {}),
          },
        };
      },
      capture: (body, bag) => {
        assertUpstreamOk(body, '登录已失效');
        if (!newapiQuota(body)) throw new ProbeError('登录已失效');
        bag.authed = true;
      },
    },
    {
      id: 'login',
      optional: true,
      build: (bag, ctx) => {
        if (bag.authed) return null;
        if (!ctx.username?.trim() || !ctx.password) return null;
        return {
          method: 'POST',
          path: '/api/user/login',
          body: { username: ctx.username.trim(), password: ctx.password },
        };
      },
      capture: (body, bag) => {
        const data = asRecord(asRecord(body)?.data);
        if (data?.require_2fa === true) throw new ProbeError('该账号开启了两步验证，无法自动同步余额');
        assertUpstreamOk(body, '登录失败');
        const token = findToken(body);
        if (token) bag.token = token;
        const user = asRecord(data?.user);
        const id = num(user?.id) ?? num(data?.id);
        if (id != null) bag.userId = String(id);
      },
    },
    {
      id: 'usage',
      optional: true,
      build: (bag, ctx) => {
        const headers = sessionHeaders(bag, ctx);
        if (!headers) return null;
        const range = utc8Today();
        return {
          method: 'GET',
          path: `/api/log/self/stat?type=2&start_timestamp=${range.start}&end_timestamp=${range.end}`,
          headers,
        };
      },
    },
  ];
  if (!points) return steps;
  return [
    {
      id: 'status',
      optional: true,
      build: () => ({ method: 'GET', path: '/api/status' }),
    },
    ...steps,
  ];
}

/** 易红把额度按自定义货币展示：额度 / quota_per_unit × 汇率，单位是积分。 */
export function interpretNewapiBalance(payloads: Record<string, unknown>, points: boolean) {
  const scale = pointsScale(payloads.status, points);
  const session = newapiQuota(payloads.session, scale);
  const logged = newapiQuota(payloads.login, scale);
  const quote = session ?? logged;
  if (!quote) {
    const reason = payloadError(payloads.login) || payloadError(payloads.session);
    const tried = payloads.login || payloads.session;
    throw new ProbeError(reason || (tried ? '没有读到余额' : '请先填写供应商用户名和密码'));
  }
  const token = findToken(payloads.login);
  const data = asRecord(asRecord(payloads.login)?.data);
  const user = asRecord(data?.user);
  const id = num(user?.id) ?? num(data?.id);
  return { ...quote, token: token || null, userId: id == null ? null : String(id), todayUsed: newapiToday(payloads.usage, scale) };
}

function sessionHeaders(bag: Record<string, unknown>, ctx: { accessToken?: string; authUserId?: string }) {
  const token = str(bag.token) || ctx.accessToken?.trim() || '';
  if (!token) return null;
  const userId = str(bag.userId) || ctx.authUserId || '';
  return { ...bearer(token), ...(userId ? { 'New-Api-User': userId } : {}) };
}

/** 易红站点当前汇率。状态接口读不到时用这个。 */
const YIHONG_RATE = 7.3;

function pointsScale(statusBody: unknown, points: boolean) {
  if (!points) return { perUnit: QUOTA_PER_USD, rate: 1, points: false };
  const data = asRecord(asRecord(statusBody)?.data) ?? {};
  const perUnit = num(data.quota_per_unit);
  const rate = num(data.custom_currency_exchange_rate);
  return {
    perUnit: perUnit && perUnit > 0 ? perUnit : QUOTA_PER_USD,
    rate: rate && rate > 0 ? rate : YIHONG_RATE,
    points: true,
  };
}

function convertQuota(quota: number, scale: { perUnit: number; rate: number; points: boolean }) {
  const amount = quota / scale.perUnit * scale.rate;
  return scale.points ? { amount, text: null } : { amount, text: `额度 ${quota}` };
}

function newapiToday(body: unknown, scale: { perUnit: number; rate: number; points: boolean }): number | null {
  if (!body || payloadError(body)) return null;
  const root = asRecord(body);
  if (root?.success === false) return null;
  const data = asRecord(root?.data) ?? root;
  const quota = num(data?.quota);
  if (quota == null) return null;
  return convertQuota(quota, scale).amount;
}

function newapiQuota(body: unknown, scale = { perUnit: QUOTA_PER_USD, rate: 1, points: false }): { amount: number | null; text: string | null } | null {
  if (!body || payloadError(body)) return null;
  const root = asRecord(body);
  if (root?.success === false) return null;
  const data = asRecord(root?.data) ?? root;
  if (!data) return null;
  const user = asRecord(data.user);
  if (data.unlimited_quota === true || user?.unlimited_quota === true) return { amount: null, text: '无限额度' };
  const quota = num(data.quota) ?? num(user?.quota);
  if (quota == null) return null;
  return convertQuota(quota, scale);
}
