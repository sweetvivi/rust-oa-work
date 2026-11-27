import type { Paged } from './channels';
import { deskList, deskReplace } from './desk';
import type { ProbePlatform, Socks5Config } from '@/probe/types';

export type { ProbePlatform };

/** 联系方式。名称可自定义，例如微信、QQ。 */
export interface GroupContact {
  id: string;
  label: string;
  value: string;
  note: string;
}

export interface ChannelKey {
  id: string;
  name: string;
  secret: string;
  enabled: boolean;
}

export interface ChannelModel {
  name: string;
  model_ratio: number | null;
  completion_ratio: number | null;
  price: number | null;
}

export interface SupplierChannel {
  id: string;
  name: string;
  keys: ChannelKey[];
  group_name: string | null;
  group_ratio: number | null;
  models: ChannelModel[];
  models_at: string | null;
  ratios_at: string | null;
  remark: string;
}

export interface Supplier {
  id: number;
  name: string;
  balance: number | null;
  balance_text: string | null;
  /** 东八区当天消耗，美元 */
  today_used: number | null;
  /** 消耗对应的东八区日期，YYYY-MM-DD */
  today_used_on: string;
  base_url: string;
  platform: ProbePlatform;
  username: string;
  password: string;
  /** 上游登录后的访问令牌，下次同步余额优先用它 */
  access_token: string;
  /** su2api 刷新令牌，访问令牌过期后用来续期 */
  refresh_token: string;
  auth_user_id: string;
  contacts: GroupContact[];
  /** 联系方式上的说明，例如谁的号加上的 */
  contacts_remark: string;
  rebate_username: string;
  rebate_password: string;
  remark: string;
  /** 勾选后走全局代理设置里已启用的代理 */
  use_proxy: boolean;
  /** 最近一次刷新额度失败的原因。成功后清空。 */
  balance_error: string;
  channels: SupplierChannel[];
  updated_at: string;
}

export interface SaveSupplierBody {
  name: string;
  balance: number | null;
  base_url: string;
  platform: ProbePlatform;
  username: string;
  /** 空字符串表示编辑时不修改 */
  password?: string;
  contacts: GroupContact[];
  contacts_remark: string;
  rebate_username: string;
  rebate_password?: string;
  remark: string;
  use_proxy: boolean;
  /** 手动导入的访问令牌。不传表示不修改。 */
  access_token?: string;
  refresh_token?: string;
}


export function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function formatMoney(amount: number | null) {
  if (amount == null) return null;
  return `$${Number(amount.toFixed(4))}`;
}

/** newapi-易红按积分展示，其他协议按美元。 */
export function formatAmount(platform: string, amount: number | null) {
  if (amount == null) return null;
  if (platform === 'newapi-yihong') return `积分 ${Number(amount.toFixed(2))}`;
  return formatMoney(amount);
}

export function formatRatio(value: number | null | undefined) {
  if (value == null) return '—';
  return `${Number(value.toFixed(4))}×`;
}

function now() {
  return new Date().toISOString();
}

async function load(): Promise<Supplier[]> {
  return (await deskList<unknown>('suppliers'))
    .map(normalize)
    .filter((item): item is Supplier => Boolean(item));
}

async function persist(suppliers: Supplier[]) {
  await deskReplace('suppliers', suppliers);
}

function normalize(raw: unknown): Supplier | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<Supplier>;
  if (typeof row.id !== 'number' || typeof row.name !== 'string') return null;
  const legacy = (row as { socks5?: Socks5Config }).socks5;
  const useProxy = typeof (row as { use_proxy?: unknown }).use_proxy === 'boolean'
    ? Boolean((row as { use_proxy?: boolean }).use_proxy)
    : Boolean(legacy?.enabled);
  return {
    id: row.id,
    name: row.name,
    balance: typeof row.balance === 'number' ? row.balance : null,
    balance_text: row.balance_text ?? null,
    today_used: typeof row.today_used === 'number' ? row.today_used : null,
    today_used_on: row.today_used_on ?? '',
    base_url: row.base_url ?? '',
    platform: row.platform === 'su2api' || row.platform === 'su2api-token' || row.platform === 'newapi-yihong' || row.platform === 'custom' ? row.platform : 'newapi',
    username: row.username ?? '',
    password: row.password ?? '',
    access_token: row.access_token ?? '',
    refresh_token: row.refresh_token ?? '',
    auth_user_id: row.auth_user_id ?? '',
    contacts: normalizeContacts(row.contacts),
    contacts_remark: row.contacts_remark ?? '',
    rebate_username: row.rebate_username ?? '',
    rebate_password: row.rebate_password ?? '',
    remark: row.remark ?? '',
    use_proxy: useProxy,
    balance_error: typeof row.balance_error === 'string' ? row.balance_error : '',
    channels: Array.isArray(row.channels) ? row.channels.map(normalizeChannel).filter((item): item is SupplierChannel => Boolean(item)) : [],
    updated_at: row.updated_at || now(),
  };
}

function normalizeChannel(raw: unknown): SupplierChannel | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<SupplierChannel>;
  if (typeof row.id !== 'string' || typeof row.name !== 'string') return null;
  return {
    id: row.id,
    name: row.name,
    keys: Array.isArray(row.keys)
      ? row.keys.flatMap((key) => (key && typeof key.secret === 'string'
        ? [{ ...key, enabled: key.enabled !== false }]
        : []))
      : [],
    group_name: row.group_name ?? null,
    group_ratio: typeof row.group_ratio === 'number' ? row.group_ratio : null,
    models: Array.isArray(row.models) ? row.models : [],
    models_at: row.models_at ?? null,
    ratios_at: row.ratios_at ?? null,
    remark: row.remark ?? '',
  };
}

function normalizeContacts(raw: unknown): GroupContact[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object' || typeof (item as GroupContact).value !== 'string') return [];
    const row = item as Partial<GroupContact>;
    const value = row.value?.trim() || '';
    if (!value) return [];
    return [{
      id: row.id || uid('g'),
      label: row.label?.trim() || '联系方式',
      value,
      note: row.note?.trim() || '',
    }];
  });
}

function cleanContacts(contacts: GroupContact[]) {
  return normalizeContacts(contacts);
}

function matches(item: Supplier, keyword?: string) {
  if (!keyword) return true;
  const blob = [item.name, item.base_url, item.username, item.rebate_username, item.contacts_remark, ...item.contacts.map((contact) => `${contact.label} ${contact.value} ${contact.note}`)]
    .join(' ').toLowerCase();
  return blob.includes(keyword);
}

async function touch(list: Supplier[], id: number, recipe: (supplier: Supplier) => void) {
  const supplier = list.find((item) => item.id === id);
  if (!supplier) throw new Error('供应商不存在');
  recipe(supplier);
  supplier.updated_at = now();
  await persist(list);
  return supplier;
}

/** 供应商存在服务器数据库里，同一账号换电脑也能看到。 */
export const supplierApi = {
  async list(params: { page?: number; page_size?: number; keyword?: string }): Promise<Paged<Supplier>> {
    const page = params.page || 1;
    const pageSize = params.page_size || 20;
    const keyword = params.keyword?.trim().toLowerCase();
    const matched = (await load()).filter((item) => matches(item, keyword));
    const start = (page - 1) * pageSize;
    return { items: matched.slice(start, start + pageSize), total: matched.length, page, page_size: pageSize };
  },
  async options() {
    return (await load())
      .sort((a, b) => a.name.localeCompare(b.name, 'zh'))
      .map((item) => ({ id: item.id, name: item.name }));
  },
  async get(id: number) {
    return (await load()).find((item) => item.id === id) ?? null;
  },
  async create(body: SaveSupplierBody) {
    const list = await load();
    const supplier: Supplier = {
      id: Date.now(),
      name: body.name.trim(),
      balance: body.balance,
      balance_text: null,
      today_used: null,
      today_used_on: '',
      base_url: body.base_url.trim().replace(/\/+$/, ''),
      platform: body.platform,
      username: body.username.trim(),
      password: body.password?.trim() || '',
      access_token: body.access_token?.trim() || '',
      refresh_token: body.refresh_token?.trim() || '',
      auth_user_id: '',
      contacts: cleanContacts(body.contacts || []),
      contacts_remark: body.contacts_remark.trim(),
      rebate_username: body.rebate_username.trim(),
      rebate_password: body.rebate_password?.trim() || '',
      remark: body.remark.trim(),
      use_proxy: Boolean(body.use_proxy),
      balance_error: '',
      channels: [],
      updated_at: now(),
    };
    list.push(supplier);
    await persist(list);
    return supplier;
  },
  async update(id: number, body: SaveSupplierBody) {
    const list = await load();
    return touch(list, id, (supplier) => {
      const nextUrl = body.base_url.trim().replace(/\/+$/, '');
      const nextPassword = body.password === undefined ? supplier.password : body.password.trim();
      if (body.username.trim() !== supplier.username || nextPassword !== supplier.password || nextUrl !== supplier.base_url || body.platform !== supplier.platform) {
        supplier.access_token = '';
        supplier.refresh_token = '';
        supplier.auth_user_id = '';
      }
      if (body.access_token !== undefined) supplier.access_token = body.access_token.trim();
      if (body.refresh_token !== undefined) supplier.refresh_token = body.refresh_token.trim();
      supplier.name = body.name.trim();
      supplier.balance = body.balance;
      supplier.base_url = nextUrl;
      supplier.platform = body.platform;
      supplier.username = body.username.trim();
      supplier.password = nextPassword;
      supplier.contacts = cleanContacts(body.contacts || []);
      supplier.contacts_remark = body.contacts_remark.trim();
      supplier.rebate_username = body.rebate_username.trim();
      supplier.rebate_password = body.rebate_password === undefined ? supplier.rebate_password : body.rebate_password.trim();
      supplier.remark = body.remark.trim();
      supplier.use_proxy = Boolean(body.use_proxy);
    });
  },
  async rememberAuth(id: number, auth: { access_token?: string; refresh_token?: string; auth_user_id?: string }) {
    const list = await load();
    return touch(list, id, (supplier) => {
      if (auth.access_token) supplier.access_token = auth.access_token;
      if (auth.refresh_token) supplier.refresh_token = auth.refresh_token;
      if (auth.auth_user_id) supplier.auth_user_id = auth.auth_user_id;
    });
  },
  async setBalance(
    id: number,
    balance: number | null,
    balanceText: string | null,
    accessToken?: string | null,
    authUserId?: string | null,
    todayUsed?: number | null,
    todayOn?: string | null,
    refreshToken?: string | null,
  ) {
    const list = await load();
    return touch(list, id, (supplier) => {
      supplier.balance = balance;
      supplier.balance_text = balanceText;
      if (accessToken) supplier.access_token = accessToken;
      if (refreshToken) supplier.refresh_token = refreshToken;
      if (authUserId) supplier.auth_user_id = authUserId;
      if (typeof todayUsed === 'number' && todayOn) {
        supplier.today_used = todayUsed;
        supplier.today_used_on = todayOn;
      }
      supplier.balance_error = '';
    });
  },
  async setBalanceError(id: number, message: string) {
    const list = await load();
    return touch(list, id, (supplier) => {
      supplier.balance_error = message;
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
  async saveChannel(supplierId: number, channel: SupplierChannel) {
    const list = await load();
    const saved: SupplierChannel = {
      ...channel,
      name: channel.name.trim(),
      remark: channel.remark.trim(),
      keys: channel.keys
        .filter((key) => key.secret.trim())
        .map((key) => ({ ...key, id: key.id || uid('k'), name: key.name.trim() || '密钥', secret: key.secret.trim() })),
    };
    touch(list, supplierId, (supplier) => {
      const index = supplier.channels.findIndex((item) => item.id === saved.id);
      if (index >= 0) supplier.channels[index] = saved;
      else supplier.channels.push(saved);
    });
    return saved;
  },
  async removeChannel(supplierId: number, channelId: string) {
    const list = await load();
    touch(list, supplierId, (supplier) => {
      supplier.channels = supplier.channels.filter((item) => item.id !== channelId);
    });
  },
};
