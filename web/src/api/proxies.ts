import client, { req } from './client';
import { deskList, deskReplace } from './desk';

export interface ProxyNode {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  password: string;
  enabled: boolean;
  last_ok: boolean | null;
  last_ms: number | null;
  last_error: string | null;
  last_at: string | null;
}

export interface ProxyTestResult {
  ok: boolean;
  latency_ms: number;
  message: string;
}

function uid() {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

async function load(): Promise<ProxyNode[]> {
  return (await deskList<unknown>('proxies'))
    .map(normalize)
    .filter((item): item is ProxyNode => Boolean(item));
}

async function persist(items: ProxyNode[]) {
  await deskReplace('proxies', items);
}

function normalize(raw: unknown): ProxyNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<ProxyNode>;
  if (typeof row.id !== 'string' || typeof row.host !== 'string' || typeof row.port !== 'number') return null;
  return {
    id: row.id,
    name: row.name || `${row.host}:${row.port}`,
    host: row.host,
    port: row.port,
    username: row.username || '',
    password: row.password || '',
    enabled: row.enabled !== false,
    last_ok: typeof row.last_ok === 'boolean' ? row.last_ok : null,
    last_ms: typeof row.last_ms === 'number' ? row.last_ms : null,
    last_error: row.last_error ?? null,
    last_at: row.last_at ?? null,
  };
}

/** 识别 socks5://用户名:密码@主机:端口 */
export function parseSocksUrl(raw: string): Pick<ProxyNode, 'host' | 'port' | 'username' | 'password'> | null {
  const text = raw.trim();
  if (!/^socks5h?:\/\//i.test(text)) return null;
  try {
    const url = new URL(text.replace(/^socks5h?:/i, 'http:'));
    const port = Number(url.port);
    if (!url.hostname || !port) return null;
    return {
      host: url.hostname,
      port,
      username: decodeURIComponent(url.username || ''),
      password: decodeURIComponent(url.password || ''),
    };
  } catch {
    return null;
  }
}

export async function enabledProxies() {
  return (await load()).filter((item) => item.enabled && item.host && item.port);
}

export const proxyApi = {
  async list() {
    return await load();
  },
  async save(node: Omit<ProxyNode, 'id' | 'last_ok' | 'last_ms' | 'last_error' | 'last_at'> & { id?: string }) {
    const items = await load();
    const host = node.host.trim();
    const port = node.port;
    if (!host || !port) throw new Error('请填写代理主机和端口');
    const next: ProxyNode = {
      id: node.id || uid(),
      name: node.name.trim() || `${host}:${port}`,
      host, port,
      username: node.username.trim(),
      password: node.password,
      enabled: node.enabled,
      last_ok: null, last_ms: null, last_error: null, last_at: null,
    };
    if (node.id) {
      const prev = items.find((item) => item.id === node.id);
      if (prev && !next.password) next.password = prev.password;
      next.last_ok = prev?.last_ok ?? null;
      next.last_ms = prev?.last_ms ?? null;
      next.last_error = prev?.last_error ?? null;
      next.last_at = prev?.last_at ?? null;
    }
    const index = items.findIndex((item) => item.id === next.id);
    if (index >= 0) items[index] = next;
    else items.push(next);
    await persist(items);
    return next;
  },
  async remove(id: string) {
    await persist((await load()).filter((item) => item.id !== id));
  },
  async setEnabled(id: string, enabled: boolean) {
    const items = await load();
    const item = items.find((row) => row.id === id);
    if (!item) return;
    item.enabled = enabled;
    await persist(items);
  },
  async test(node: Pick<ProxyNode, 'id' | 'host' | 'port' | 'username' | 'password'>) {
    const result = await req<ProxyTestResult>(() => client.post('/ai/upstream/proxy-test', {
      host: node.host, port: node.port, username: node.username, password: node.password,
    }));
    const items = await load();
    const item = items.find((row) => row.id === node.id);
    if (item) {
      item.last_ok = result.ok;
      item.last_ms = result.latency_ms;
      item.last_error = result.ok ? null : result.message;
      item.last_at = new Date().toISOString();
      await persist(items);
    }
    return result;
  },
};
