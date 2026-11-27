import { enabledProxies } from '@/api/proxies';
import {
  type PlatformChannel, type PlatformGroupPrice, type PlatformGroupRule, type PlatformKey,
  type PlatformSite, platformApi,
} from '@/api/platforms';
import { probeCall } from '@/probe/execute';
import { asRecord, assertUpstreamOk, bearer, num, payloadError, str } from '@/probe/parse';
import { ProbeError } from '@/probe/types';
import { ensureNewapi } from '@/probe/upstreamAuth';

const PAGE_SIZE = 100;

export function isNewapi(protocol: string) {
  return protocol === 'newapi' || protocol === 'newapi-yihong';
}

async function proxyContext(site: PlatformSite) {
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

function headers(token: string, userId: string) {
  return { ...bearer(token), ...(userId ? { 'New-Api-User': userId } : {}) };
}

async function fetchPages(
  ctx: Parameters<typeof probeCall>[0],
  path: string,
  header: Record<string, string>,
  label: string,
) {
  const items: unknown[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const body = await probeCall(ctx, { method: 'GET', path: `${path}?p=${page}&size=${PAGE_SIZE}`, headers: header });
    const failed = payloadError(body);
    if (failed) throw new ProbeError(failed);
    assertUpstreamOk(body, `拉取${label}失败`);
    const data = asRecord(asRecord(body)?.data);
    const batch = Array.isArray(data?.items) ? data.items : [];
    items.push(...batch);
    const total = num(data?.total) ?? items.length;
    if (!batch.length || items.length >= total) break;
  }
  return items;
}

function channelOf(raw: unknown): PlatformChannel | null {
  const row = asRecord(raw);
  const id = num(row?.id);
  const name = str(row?.name);
  if (id == null || !name) return null;
  return {
    id: String(id),
    name,
    type: num(row?.type) ?? 0,
    status: num(row?.status) ?? 0,
    group: str(row?.group),
    models: str(row?.models),
    base_url: str(row?.base_url),
    balance: num(row?.balance),
    priority: num(row?.priority),
    weight: num(row?.weight),
    response_time: num(row?.response_time),
    remark: str(row?.remark),
  };
}

function keyOf(raw: unknown): PlatformKey | null {
  const row = asRecord(raw);
  const id = num(row?.id);
  const name = str(row?.name);
  if (id == null || !name) return null;
  return {
    id: String(id),
    name,
    key_mask: str(row?.key),
    status: num(row?.status) ?? 0,
    group: str(row?.group),
    remain_quota: num(row?.remain_quota),
    used_quota: num(row?.used_quota),
    unlimited: row?.unlimited_quota === true,
    expired_time: num(row?.expired_time) ?? -1,
    model_limits: str(row?.model_limits),
  };
}

function jsonObject(value: unknown) {
  if (typeof value === 'string') {
    try { return asRecord(JSON.parse(value)) ?? {}; } catch { return {}; }
  }
  return asRecord(value) ?? {};
}

function groupsOf(options: Record<string, unknown>) {
  const ratios = jsonObject(options.GroupRatio);
  const usable = jsonObject(options.UserUsableGroups);
  const topup = jsonObject(options.TopupGroupRatio);
  const names = new Set([...Object.keys(ratios), ...Object.keys(usable), ...Object.keys(topup)]);
  const groups: PlatformGroupPrice[] = [...names].map((name) => ({
    name,
    ratio: num(ratios[name]),
    topup_ratio: num(topup[name]),
    description: str(usable[name]),
    selectable: Object.prototype.hasOwnProperty.call(usable, name),
  }));
  const nested = jsonObject(options.GroupGroupRatio);
  const group_rules: PlatformGroupRule[] = [];
  for (const [userGroup, inner] of Object.entries(nested)) {
    const map = asRecord(inner);
    if (!map) continue;
    for (const [billing, value] of Object.entries(map)) {
      const ratio = num(value);
      if (ratio == null) continue;
      group_rules.push({ user_group: userGroup, billing_group: billing, ratio });
    }
  }
  return { groups, group_rules };
}

/** 用平台账号登录 New API，拉取渠道、令牌和分组定价。 */
export async function syncNewapiDesk(site: PlatformSite) {
  if (!isNewapi(site.protocol)) throw new ProbeError('当前只支持 New API 协议');
  if (!site.base_url) throw new ProbeError('请先填写基础地址');
  const ctx = {
    baseUrl: site.base_url,
    username: site.username,
    password: site.password,
    accessToken: site.access_token || undefined,
    authUserId: site.auth_user_id || undefined,
    ...(await proxyContext(site)),
  };
  // 这是用户明确发起的平台同步，必要时允许一次密码登录重建会话。
  const session = await ensureNewapi(ctx, true);
  const header = headers(session.access_token, session.auth_user_id);
  const [channelRows, keyRows, optionBody] = await Promise.all([
    fetchPages(ctx, '/api/channel', header, '渠道'),
    fetchPages(ctx, '/api/token/', header, '密钥'),
    probeCall(ctx, { method: 'GET', path: '/api/option/', headers: header }),
  ]);
  assertUpstreamOk(optionBody, '拉取分组定价失败');
  const optionList = asRecord(optionBody)?.data;
  const options: Record<string, unknown> = {};
  if (Array.isArray(optionList)) {
    optionList.forEach((item) => {
      const row = asRecord(item);
      const key = str(row?.key);
      if (key) options[key] = row?.value;
    });
  }
  const { groups, group_rules } = groupsOf(options);
  const channels = channelRows.flatMap((row) => {
    const channel = channelOf(row);
    return channel ? [channel] : [];
  });
  const keys = keyRows.flatMap((row) => {
    const key = keyOf(row);
    return key ? [key] : [];
  });
  await platformApi.saveSync(site.id, {
    channels,
    keys,
    groups,
    group_rules,
    access_token: session.access_token,
    auth_user_id: session.auth_user_id,
  });
  return { channels: channels.length, keys: keys.length, groups: groups.length };
}
