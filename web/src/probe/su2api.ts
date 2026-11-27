import { utc8Today } from '@/utils/utc8';
import { assertUpstreamOk, asRecord, bearer, findToken, num, openaiModelNames, payloadError, pickNumber, str, unique } from './parse';
import { GroupQuote, ModelQuote, ProbeAdapter, ProbeError, ProbeStep } from './types';

const BALANCE_KEYS = ['balance', 'wallet_balance', 'remain_balance'];

function loginStep(): ProbeStep {
  return {
    id: 'login',
    optional: true,
    build: (_bag, ctx) => {
      if (!ctx.username?.trim() || !ctx.password) return null;
      const username = ctx.username.trim();
      return {
        method: 'POST',
        path: '/api/v1/auth/login',
        body: {
          username,
          ...(username.includes('@') ? { email: username } : {}),
          password: ctx.password,
        },
      };
    },
    capture: (body, bag) => {
      assertUpstreamOk(body, '登录失败');
      const token = findToken(body);
      if (token) bag.token = token;
      const refresh = findRefresh(body);
      if (refresh) bag.refresh = refresh;
    },
  };
}

function groupsOf(body: unknown): GroupQuote[] {
  if (payloadError(body)) return [];
  const root = asRecord(body);
  const data = asRecord(root?.data);
  const lists = [root?.data, root?.groups, data?.groups, data?.items];
  const rows = lists.find(Array.isArray) as unknown[] | undefined;
  if (!rows) return [];
  return rows.flatMap((item) => {
    const record = asRecord(item);
    if (!record) return [];
    const ratio = num(record.rate_multiplier) ?? num(record.group_ratio) ?? num(record.ratio);
    const name = str(record.name) || str(record.group_name) || str(record.id);
    if (!name || ratio == null) return [];
    return [{ name, label: str(record.display_name) || name, ratio }];
  });
}

function priceOf(record: Record<string, unknown>): number | null {
  const actual = asRecord(record.actual_price) ?? asRecord(record.list_price) ?? asRecord(record.base_price);
  if (actual) return num(actual.input) ?? num(actual.input_price);
  return num(record.input_price) ?? num(record.price);
}

/** 公开定价快照 /api/v1/pricing：分组里带模型和实际价。 */
function pricingModels(body: unknown): ModelQuote[] {
  if (payloadError(body)) return [];
  const root = asRecord(body);
  const data = asRecord(root?.data);
  const groups = (Array.isArray(root?.groups) ? root.groups : Array.isArray(data?.groups) ? data.groups : []) as unknown[];
  const models: ModelQuote[] = [];
  groups.forEach((group) => {
    const record = asRecord(group);
    const rows = Array.isArray(record?.models) ? record.models : [];
    rows.forEach((item) => {
      const model = asRecord(item);
      const name = str(model?.name) || str(model?.model);
      if (!name || !model) return;
      models.push({
        name,
        modelRatio: num(model.model_ratio),
        completionRatio: num(model.completion_ratio),
        price: priceOf(model),
      });
    });
  });
  return models;
}

function mergeModels(payloads: Record<string, unknown>): ModelQuote[] {
  const map = new Map<string, ModelQuote>();
  pricingModels(payloads.pricing).forEach((row) => map.set(row.name, row));
  openaiModelNames(payloads.models).forEach((name) => {
    if (!map.has(name)) map.set(name, { name, modelRatio: null, completionRatio: null, price: null });
  });
  return [...map.values()];
}

/** 只使用已导入的令牌，不走账号密码登录。 */
export const su2apiTokenAdapter: ProbeAdapter = {
  id: 'su2api-token',
  label: 'sub2api-token',
  modelSteps: () => su2apiAdapter.modelSteps(),
  parseModels: (payloads) => su2apiAdapter.parseModels(payloads),
  ratioSteps: () => su2apiAdapter.ratioSteps().filter((step) => step.id !== 'login'),
  parseRatios: (payloads) => su2apiAdapter.parseRatios(payloads),
  balanceSteps: () => su2apiAdapter.balanceSteps().filter((step) => step.id !== 'login'),
  parseBalance: (payloads) => su2apiAdapter.parseBalance(payloads),
};

export const su2apiAdapter: ProbeAdapter = {
  id: 'su2api',
  label: 'su2api',
  modelSteps: () => [
    {
      id: 'models',
      missing: '请先填写渠道密钥',
      build: (_bag, ctx) => (ctx.apiKey ? {
        method: 'GET',
        path: '/v1/models',
        headers: { ...bearer(ctx.apiKey), 'x-api-key': ctx.apiKey },
      } : null),
    },
  ],
  parseModels: (payloads) => {
    const failed = payloadError(payloads.models);
    if (failed) throw new ProbeError(failed);
    assertUpstreamOk(payloads.models, '拉取模型失败');
    const names = unique(openaiModelNames(payloads.models));
    if (!names.length) throw new ProbeError('上游没有返回模型');
    return names;
  },
  ratioSteps: () => [
    loginStep(),
    {
      id: 'groups',
      optional: true,
      build: (bag, ctx) => {
        const token = typeof bag.token === 'string' ? bag.token : ctx.accessToken?.trim() || '';
        if (!token) return null;
        return { method: 'GET', path: '/api/v1/groups', headers: bearer(token) };
      },
    },
    {
      id: 'pricing',
      optional: true,
      build: () => ({ method: 'GET', path: '/api/v1/pricing' }),
    },
    {
      id: 'models',
      optional: true,
      build: (_bag, ctx) => (ctx.apiKey ? {
        method: 'GET',
        path: '/v1/models',
        headers: { ...bearer(ctx.apiKey), 'x-api-key': ctx.apiKey },
      } : null),
    },
  ],
  parseRatios: (payloads) => {
    const seen = new Set<string>();
    const deduped = [...groupsOf(payloads.groups), ...groupsOf(payloads.pricing)].filter((group) => {
      if (seen.has(group.name)) return false;
      seen.add(group.name);
      return true;
    });
    const models = mergeModels(payloads);
    if (!deduped.length && !models.length) {
      const reason = payloadError(payloads.groups) || payloadError(payloads.models) || payloadError(payloads.pricing);
      throw new ProbeError(reason || '没有解析到分组倍率或模型');
    }
    return { groups: deduped, models };
  },
  balanceSteps: () => [
    {
      id: 'session',
      optional: true,
      build: (_bag, ctx) => (ctx.accessToken?.trim()
        ? { method: 'GET', path: '/api/v1/user/profile', headers: bearer(ctx.accessToken) }
        : null),
      capture: (body, bag) => {
        assertUpstreamOk(body, '登录已失效');
        if (pickNumber(body, BALANCE_KEYS) == null) throw new ProbeError('登录已失效');
        bag.authed = true;
      },
    },
    {
      id: 'refresh',
      optional: true,
      build: (bag, ctx) => {
        if (bag.authed || !ctx.refreshToken?.trim()) return null;
        return { method: 'POST', path: '/api/v1/auth/refresh', body: { refresh_token: ctx.refreshToken.trim() } };
      },
      capture: (body, bag) => {
        assertUpstreamOk(body, '刷新令牌失败');
        const token = findToken(body);
        if (!token) throw new ProbeError('刷新令牌失败');
        bag.token = token;
        const refresh = findRefresh(body);
        if (refresh) bag.refresh = refresh;
      },
    },
    {
      ...loginStep(),
      optional: true,
      build: (bag, ctx) => (bag.authed || bag.token ? null : loginStep().build(bag, ctx)),
    },
    {
      id: 'profile',
      optional: true,
      build: (bag) => {
        if (bag.authed) return null;
        const token = typeof bag.token === 'string' ? bag.token : '';
        if (!token) return null;
        return { method: 'GET', path: '/api/v1/user/profile', headers: bearer(token) };
      },
    },
    {
      id: 'usage',
      optional: true,
      build: (bag, ctx) => {
        const token = str(bag.token) || ctx.accessToken?.trim() || '';
        if (!token) return null;
        const range = utc8Today();
        return {
          method: 'GET',
          path: `/api/v1/usage/stats?start_date=${range.date}&end_date=${range.date}&timezone=Asia%2FShanghai`,
          headers: bearer(token),
        };
      },
    },
  ],
  parseBalance: (payloads) => {
    const amount = pickNumber(payloads.session, BALANCE_KEYS)
      ?? pickNumber(payloads.profile, BALANCE_KEYS)
      ?? pickNumber(payloads.login, BALANCE_KEYS);
    if (amount == null) {
      const reason = payloadError(payloads.login) || payloadError(payloads.refresh) || payloadError(payloads.profile) || payloadError(payloads.session);
      const tried = payloads.login || payloads.refresh || payloads.profile || payloads.session;
      throw new ProbeError(explainLogin(reason || '') || (tried ? '没有读到余额' : '请先填写供应商用户名和密码，或导入登录令牌'));
    }
    return {
      amount,
      text: null,
      token: findToken(payloads.login) || findToken(payloads.refresh) || null,
      refreshToken: findRefresh(payloads.refresh) || findRefresh(payloads.login) || null,
      userId: null,
      todayUsed: su2apiToday(payloads.usage),
    };
  },
};

function findRefresh(body: unknown) {
  const root = asRecord(body);
  const data = asRecord(root?.data) ?? root;
  return str(data?.refresh_token) || str(root?.refresh_token);
}

function explainLogin(reason: string) {
  if (/turnstile|captcha|验证码|人机验证/i.test(reason)) {
    return '登录需要 Cloudflare 人机验证，账号密码过不去。请在编辑供应商里导入 Local Storage 的 auth_token';
  }
  return reason;
}

function su2apiToday(body: unknown): number | null {
  if (!body || payloadError(body)) return null;
  const root = asRecord(body);
  if (root?.success === false) return null;
  if (typeof root?.code === 'number' && root.code !== 0 && root.code !== 200) return null;
  return pickNumber(body, ['total_actual_cost', 'actual_cost', 'total_cost', 'cost']);
}
