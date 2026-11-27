import client, { req } from './client';

export interface Channel {
  id: number;
  name: string;
  type: string;
  category: string;
  status: number;         // 1 启用 / 0 禁用 / 2 自动禁用 / 3 测试中
  base_url: string;
  group_tag: string;
  priority: number;
  weight: number;
  rate_multiplier: number;
  test_model: string | null;
  test_time: string | null;
  response_time_ms: number;
  balance: number;
  balance_updated_at: string | null;
  fail_count: number;
  owner_user_id: number | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  contact_wechat: string | null;
  remark: string | null;
  created_at: string;
  updated_at: string;
  /** JSON 数组字符串 */
  models: string | null;
  owner_name: string | null;
  ops_status: OpsStatus;
  ops_note: string | null;
  ops_updated_at: string | null;
  online_at: string | null;
  tests_24h: number;
  success_24h: number;
  supplier_id: number | null;
  supplier_name: string | null;
  /** 启用模型数 / 全部模型数 */
  model_count: number;
  model_total: number;
}

/** 渠道内模型 */
export interface ChannelModel {
  id: number;
  channel_id: number;
  model_name: string;
  upstream_model: string | null;
  model_ratio: number;
  completion_ratio: number;
  status: number;
  sort: number;
  remark: string | null;
  test_time: string | null;
  test_success: number | null;
  latency_ms: number | null;
  test_error: string | null;
}

/** 保存模型时提交的行 */
export interface ModelInput {
  model_name: string;
  upstream_model?: string | null;
  model_ratio: number;
  completion_ratio: number;
  status: number;
  remark?: string | null;
}

export type OpsStatus = 'draft' | 'trial' | 'online' | 'paused' | 'offline';

export const opsStatusMap: Record<OpsStatus, { label: string; color: string }> = {
  draft: { label: '待上线', color: 'default' },
  trial: { label: '试运行', color: 'processing' },
  online: { label: '上线', color: 'success' },
  paused: { label: '暂停', color: 'warning' },
  offline: { label: '下线', color: 'error' },
};

export function parseModels(models: string | null | undefined): string[] {
  if (!models) return [];
  try {
    const value = JSON.parse(models);
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

export interface TestLog {
  id: number;
  channel_id: number;
  test_model: string | null;
  endpoint: string | null;
  success: number;
  http_status: number | null;
  latency_ms: number;
  error: string | null;
  response_snippet: string | null;
  tester_id: number | null;
  tester_name: string | null;
  trigger_type: 'manual' | 'batch' | 'auto' | string;
  created_at: string;
}

export interface MaintLog {
  id: number;
  channel_id: number;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  summary: string;
  detail: string | null;
  created_at: string;
}

export interface OpsChannel {
  id: number;
  name: string;
  supplier_name: string | null;
  type: string;
  category: string;
  status: number;
  group_tag: string;
  rate_multiplier: number;
  models: string[];
  response_time_ms: number;
  test_time: string | null;
  fail_count: number;
  owner_name: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  contact_wechat: string | null;
  ops_note: string | null;
  online_at: string | null;
  tests_24h: number;
  success_24h: number;
}

export interface OpsAccess { dept_ids: number[]; position_ids: number[]; }

export interface Paged<T> {
  items: T[]; total: number; page: number; page_size: number;
}

export interface TestResult {
  success: boolean;
  http_status: number | null;
  latency_ms: number;
  message: string;
  response_snippet: string | null;
}

export interface CreateChannelBody {
  name: string;
  type: string;
  category: string;
  base_url: string;
  api_key: string;
  group_tag?: string;
  priority?: number;
  weight?: number;
  rate_multiplier?: number;
  test_model?: string;
  models?: string[];
  model_mapping?: Record<string, string>;
  extra_headers?: Record<string, string>;
  settings?: Record<string, unknown>;
  owner_user_id?: number;
  contact_name?: string;
  contact_phone?: string;
  contact_email?: string;
  contact_wechat?: string;
  remark?: string;
  supplier_id?: number;
  model_rows?: ModelInput[];
}

export const channelApi = {
  models: (id: number) =>
    req<ChannelModel[]>(() => client.get(`/ai/channels/${id}/models`)),
  saveModels: (id: number, rows: ModelInput[]) =>
    req<ChannelModel[]>(() => client.put(`/ai/channels/${id}/models`, rows)),
  testModels: (id: number) =>
    req<{ total: number; success: number; failed: number }>(() => client.post(`/ai/channels/${id}/models/test`)),
  fetchModels: (body: { channel_id?: number; type?: string; base_url?: string; api_key?: string }) =>
    req<string[]>(() => client.post('/ai/channels/fetch-models', body)),
  list: (params: { page?: number; page_size?: number; keyword?: string; ops_status?: string; supplier_id?: number }) =>
    req<Paged<Channel>>(() => client.get('/ai/channels', { params })),
  get: (id: number) =>
    req<Channel>(() => client.get(`/ai/channels/${id}`)),
  create: (body: CreateChannelBody) =>
    req<{ id: number }>(() => client.post('/ai/channels', body)),
  update: (id: number, body: Partial<CreateChannelBody> & { status?: number }) =>
    req<{ ok: boolean }>(() => client.put(`/ai/channels/${id}`, body)),
  delete: (id: number) =>
    req<{ deleted: number }>(() => client.delete(`/ai/channels/${id}`)),

  testOne: (id: number, body: { model?: string; endpoint?: string; stream?: boolean } = {}) =>
    req<TestResult>(() => client.post(`/ai/channels/${id}/test`, body)),
  testAll: () =>
    req<{ enqueued: number }>(() => client.post('/ai/channels/test-all')),
  testStatus: () =>
    req<{ running: boolean }>(() => client.get('/ai/channels/test-status')),
  testLogs: (id: number, params: { page?: number; page_size?: number; success?: number } = {}) =>
    req<Paged<TestLog>>(() => client.get(`/ai/channels/${id}/test-logs`, { params })),
  maintLogs: (id: number, params: { page?: number; page_size?: number } = {}) =>
    req<Paged<MaintLog>>(() => client.get(`/ai/channels/${id}/maint-logs`, { params })),
  addMaintLog: (id: number, body: { summary: string; detail?: string }) =>
    req<{ id: number }>(() => client.post(`/ai/channels/${id}/maint-logs`, body)),
  setOpsStatus: (id: number, ops_status: OpsStatus, note?: string) =>
    req<{ ok: boolean }>(() => client.post(`/ai/channels/${id}/ops-status`, { ops_status, note })),
};

export const opsApi = {
  me: () => req<{ can_view: boolean; can_manage: boolean }>(() => client.get('/ai/ops/me')),
  channels: () => req<OpsChannel[]>(() => client.get('/ai/ops/channels')),
  access: () => req<OpsAccess>(() => client.get('/ai/ops/access')),
  saveAccess: (body: OpsAccess) => req<OpsAccess>(() => client.put('/ai/ops/access', body)),
};
