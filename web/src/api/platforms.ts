import type { Paged } from './channels';
import { deskList, deskReplace } from './desk';
import type { ProbePlatform } from '@/probe/types';

/** 从 New API /api/channel 同步来的渠道。列表接口不返回密钥。 */
export interface PlatformChannel {
  id: string;
  name: string;
  type: number;
  status: number;
  group: string;
  models: string;
  base_url: string;
  balance: number | null;
  priority: number | null;
  weight: number | null;
  response_time: number | null;
  remark: string;
}

/** 从 New API /api/token 同步来的令牌。站点只返回打码后的密钥。 */
export interface PlatformKey {
  id: string;
  name: string;
  key_mask: string;
  status: number;
  group: string;
  remain_quota: number | null;
  used_quota: number | null;
  unlimited: boolean;
  expired_time: number;
  model_limits: string;
}

/** New API 分组定价：分组倍率、充值倍率和可选说明。 */
export interface PlatformGroupPrice {
  name: string;
  ratio: number | null;
  topup_ratio: number | null;
  description: string;
  selectable: boolean;
}

/** 用户分组使用某个计费分组时的特殊倍率。 */
export interface PlatformGroupRule {
  user_group: string;
  billing_group: string;
  ratio: number;
}

export interface PlatformSite {
  id: number;
  name: string;
  base_url: string;
  protocol: ProbePlatform;
  username: string;
  password: string;
  access_token: string;
  refresh_token: string;
  auth_user_id: string;
  use_proxy: boolean;
  channels: PlatformChannel[];
  keys: PlatformKey[];
  groups: PlatformGroupPrice[];
  group_rules: PlatformGroupRule[];
  /** 最近一次从站点同步渠道、密钥和分组的时间 */
  synced_at: string;
  updated_at: string;
}

export interface SavePlatformBody {
  name: string;
  base_url: string;
  protocol: ProbePlatform;
  username: string;
  /** 空字符串表示编辑时不修改 */
  password?: string;
  use_proxy: boolean;
  access_token?: string;
  refresh_token?: string;
}

function now() {
  return new Date().toISOString();
}

async function load(): Promise<PlatformSite[]> {
  return (await deskList<unknown>('platforms'))
    .map(normalize)
    .filter((item): item is PlatformSite => Boolean(item));
}

async function persist(platforms: PlatformSite[]) {
  await deskReplace('platforms', platforms);
}

function normalizeProtocol(value: unknown): ProbePlatform {
  if (value === 'su2api' || value === 'su2api-token' || value === 'newapi-yihong') return value;
  return 'newapi';
}

function normalize(raw: unknown): PlatformSite | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<PlatformSite>;
  if (typeof row.id !== 'number' || typeof row.name !== 'string') return null;
  return {
    id: row.id,
    name: row.name,
    base_url: row.base_url ?? '',
    protocol: normalizeProtocol(row.protocol),
    username: row.username ?? '',
    password: row.password ?? '',
    access_token: row.access_token ?? '',
    refresh_token: row.refresh_token ?? '',
    auth_user_id: row.auth_user_id ?? '',
    use_proxy: Boolean(row.use_proxy),
    channels: Array.isArray(row.channels) ? row.channels.flatMap(normalizeChannel) : [],
    keys: Array.isArray(row.keys) ? row.keys.flatMap(normalizeKey) : [],
    groups: Array.isArray(row.groups) ? row.groups.flatMap(normalizeGroup) : [],
    group_rules: Array.isArray(row.group_rules) ? row.group_rules.flatMap(normalizeRule) : [],
    synced_at: row.synced_at ?? '',
    updated_at: row.updated_at || now(),
  };
}

function normalizeChannel(raw: unknown): PlatformChannel[] {
  if (!raw || typeof raw !== 'object') return [];
  const row = raw as Partial<PlatformChannel>;
  if (typeof row.id !== 'string' || typeof row.name !== 'string') return [];
  return [{
    id: row.id,
    name: row.name,
    type: typeof row.type === 'number' ? row.type : 0,
    status: typeof row.status === 'number' ? row.status : 0,
    group: row.group ?? '',
    models: row.models ?? '',
    base_url: row.base_url ?? '',
    balance: typeof row.balance === 'number' ? row.balance : null,
    priority: typeof row.priority === 'number' ? row.priority : null,
    weight: typeof row.weight === 'number' ? row.weight : null,
    response_time: typeof row.response_time === 'number' ? row.response_time : null,
    remark: row.remark ?? '',
  }];
}

function normalizeKey(raw: unknown): PlatformKey[] {
  if (!raw || typeof raw !== 'object') return [];
  const row = raw as Partial<PlatformKey>;
  if (typeof row.id !== 'string' || typeof row.name !== 'string') return [];
  return [{
    id: row.id,
    name: row.name,
    key_mask: row.key_mask ?? '',
    status: typeof row.status === 'number' ? row.status : 0,
    group: row.group ?? '',
    remain_quota: typeof row.remain_quota === 'number' ? row.remain_quota : null,
    used_quota: typeof row.used_quota === 'number' ? row.used_quota : null,
    unlimited: Boolean(row.unlimited),
    expired_time: typeof row.expired_time === 'number' ? row.expired_time : -1,
    model_limits: row.model_limits ?? '',
  }];
}

function normalizeGroup(raw: unknown): PlatformGroupPrice[] {
  if (!raw || typeof raw !== 'object') return [];
  const row = raw as Partial<PlatformGroupPrice>;
  if (typeof row.name !== 'string' || !row.name) return [];
  return [{
    name: row.name,
    ratio: typeof row.ratio === 'number' ? row.ratio : null,
    topup_ratio: typeof row.topup_ratio === 'number' ? row.topup_ratio : null,
    description: row.description ?? '',
    selectable: Boolean(row.selectable),
  }];
}

function normalizeRule(raw: unknown): PlatformGroupRule[] {
  if (!raw || typeof raw !== 'object') return [];
  const row = raw as Partial<PlatformGroupRule>;
  if (typeof row.user_group !== 'string' || typeof row.billing_group !== 'string' || typeof row.ratio !== 'number') return [];
  return [{ user_group: row.user_group, billing_group: row.billing_group, ratio: row.ratio }];
}

function matches(item: PlatformSite, keyword?: string) {
  if (!keyword) return true;
  const blob = [item.name, item.base_url, item.username].join(' ').toLowerCase();
  return blob.includes(keyword);
}

async function touch(list: PlatformSite[], id: number, recipe: (site: PlatformSite) => void) {
  const site = list.find((item) => item.id === id);
  if (!site) throw new Error('平台不存在');
  recipe(site);
  site.updated_at = now();
  await persist(list);
  return site;
}

/** 平台存在服务器数据库里，同一账号换电脑也能看到。 */
export const platformApi = {
  async list(params: { page?: number; page_size?: number; keyword?: string }): Promise<Paged<PlatformSite>> {
    const page = params.page || 1;
    const pageSize = params.page_size || 20;
    const keyword = params.keyword?.trim().toLowerCase();
    const matched = (await load()).filter((item) => matches(item, keyword));
    const start = (page - 1) * pageSize;
    return { items: matched.slice(start, start + pageSize), total: matched.length, page, page_size: pageSize };
  },
  async get(id: number) {
    return (await load()).find((item) => item.id === id) ?? null;
  },
  async create(body: SavePlatformBody) {
    const list = await load();
    const site: PlatformSite = {
      id: Date.now(),
      name: body.name.trim(),
      base_url: body.base_url.trim().replace(/\/+$/, ''),
      protocol: body.protocol,
      username: body.username.trim(),
      password: body.password?.trim() || '',
      access_token: body.access_token?.trim() || '',
      refresh_token: body.refresh_token?.trim() || '',
      auth_user_id: '',
      use_proxy: Boolean(body.use_proxy),
      channels: [],
      keys: [],
      groups: [],
      group_rules: [],
      synced_at: '',
      updated_at: now(),
    };
    list.push(site);
    await persist(list);
    return site;
  },
  async update(id: number, body: SavePlatformBody) {
    const list = await load();
    return touch(list, id, (site) => {
      const nextUrl = body.base_url.trim().replace(/\/+$/, '');
      const nextPassword = body.password === undefined ? site.password : body.password.trim();
      if (body.username.trim() !== site.username || nextPassword !== site.password || nextUrl !== site.base_url || body.protocol !== site.protocol) {
        site.access_token = '';
        site.refresh_token = '';
        site.auth_user_id = '';
      }
      if (body.access_token !== undefined) site.access_token = body.access_token.trim();
      if (body.refresh_token !== undefined) site.refresh_token = body.refresh_token.trim();
      site.name = body.name.trim();
      site.base_url = nextUrl;
      site.protocol = body.protocol;
      site.username = body.username.trim();
      site.password = nextPassword;
      site.use_proxy = Boolean(body.use_proxy);
    });
  },
  async saveSync(id: number, desk: {
    channels: PlatformChannel[];
    keys: PlatformKey[];
    groups: PlatformGroupPrice[];
    group_rules: PlatformGroupRule[];
    access_token?: string | null;
    auth_user_id?: string | null;
  }) {
    const list = await load();
    return touch(list, id, (site) => {
      site.channels = desk.channels;
      site.keys = desk.keys;
      site.groups = desk.groups;
      site.group_rules = desk.group_rules;
      site.synced_at = now();
      if (desk.access_token) site.access_token = desk.access_token;
      if (desk.auth_user_id) site.auth_user_id = desk.auth_user_id;
    });
  },
  async rememberAuth(id: number, auth: { access_token?: string; refresh_token?: string; auth_user_id?: string }) {
    const list = await load();
    return touch(list, id, (site) => {
      if (auth.access_token) site.access_token = auth.access_token;
      if (auth.refresh_token) site.refresh_token = auth.refresh_token;
      if (auth.auth_user_id) site.auth_user_id = auth.auth_user_id;
    });
  },
  async order(id: number, kind: 'channels' | 'keys' | 'groups', rows: PlatformChannel[] | PlatformKey[] | PlatformGroupPrice[]) {
    const list = await load();
    return touch(list, id, (site) => {
      if (kind === 'channels') site.channels = rows as PlatformChannel[];
      if (kind === 'keys') site.keys = rows as PlatformKey[];
      if (kind === 'groups') site.groups = rows as PlatformGroupPrice[];
    });
  },
  async place(id: number, targetId: number, keyword?: string) {
    if (id === targetId) return false;
    const list = await load();
    const needle = keyword?.trim().toLowerCase();
    const order = list.filter((item) => matches(item, needle)).map((item) => item.id);
    const from = order.indexOf(id);
    const to = order.indexOf(targetId);
    if (from < 0 || to < 0) return false;
    const nextOrder = order.slice();
    const [moved] = nextOrder.splice(from, 1);
    nextOrder.splice(to, 0, moved);
    const byId = new Map(list.map((item) => [item.id, item]));
    let cursor = 0;
    const next = list.map((item) => {
      if (!matches(item, needle)) return item;
      const placed = byId.get(nextOrder[cursor]);
      cursor += 1;
      return placed ?? item;
    });
    await persist(next);
    return true;
  },
  async delete(id: number) {
    await persist((await load()).filter((item) => item.id !== id));
    return { deleted: 1 };
  },
};
