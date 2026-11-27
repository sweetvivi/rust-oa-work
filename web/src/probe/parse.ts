import { ProbeError } from './types';

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function unique(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  names.forEach((name) => {
    const text = name.trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    out.push(text);
  });
  return out;
}

export function bearer(token: string | undefined): Record<string, string> {
  const value = token?.trim();
  if (!value) return {};
  return { Authorization: value.startsWith('Bearer ') ? value : `Bearer ${value}` };
}

export function payloadError(body: unknown): string | null {
  const record = asRecord(body);
  return record && typeof record.__error === 'string' ? record.__error : null;
}

/** new-api 用 success，su2api 用数字 code。布尔 code 不视为失败。 */
export function assertUpstreamOk(body: unknown, fallback: string) {
  const record = asRecord(body);
  if (!record) return;
  if (record.success === false) {
    throw new ProbeError(str(record.message) || str(record.msg) || fallback);
  }
  if (typeof record.code === 'number' && record.code !== 0 && record.code !== 200) {
    throw new ProbeError(str(record.message) || str(record.msg) || str(record.error) || fallback);
  }
}

export function joinUrl(base: string, path: string) {
  const root = base.trim().replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  if (suffix.startsWith('/v1/') && /\/v1$/i.test(root)) return `${root.slice(0, -3)}${suffix}`;
  return `${root}${suffix}`;
}

export function errorMessage(body: unknown): string {
  const record = asRecord(body);
  if (!record) return '';
  const nested = asRecord(record.error);
  return str(record.message) || str(record.msg) || str(nested?.message) || str(record.error);
}

/** OpenAI 风格 /v1/models，也兼容 data 为字符串数组、以及 id → 名称列表。 */
export function openaiModelNames(body: unknown): string[] {
  if (payloadError(body)) return [];
  const root = asRecord(body);
  if (!root) return [];
  const data = root.data ?? root.models;
  const list = Array.isArray(data) ? data : Array.isArray(asRecord(data)?.data) ? asRecord(data)!.data as unknown[] : [];
  const names = list.map((item) => {
    if (typeof item === 'string') return item;
    const record = asRecord(item);
    return str(record?.id) || str(record?.name) || str(record?.model_name);
  });
  if (!Array.isArray(data) && data && typeof data === 'object') {
    Object.values(data as Record<string, unknown>).forEach((value) => {
      if (Array.isArray(value)) names.push(...value.map((item) => (typeof item === 'string' ? item : str(asRecord(item)?.id))));
    });
  }
  return unique(names);
}

export function pickNumber(body: unknown, keys: string[]): number | null {
  const record = asRecord(body);
  if (!record) return null;
  const shallow = (source: Record<string, unknown>) => {
    for (const key of keys) {
      const value = num(source[key]);
      if (value != null) return value;
    }
    return null;
  };
  const direct = shallow(record);
  if (direct != null) return direct;
  const data = asRecord(record.data);
  if (!data) return null;
  const inData = shallow(data);
  if (inData != null) return inData;
  const user = asRecord(data.user) ?? asRecord(data.profile);
  return user ? shallow(user) : null;
}

export function findToken(body: unknown): string {
  const record = asRecord(body);
  if (!record) return '';
  const data = asRecord(record.data) ?? record;
  return str(data.access_token) || str(data.token) || str(record.access_token) || str(record.token);
}
