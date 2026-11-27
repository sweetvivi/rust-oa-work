import { executePlan } from './execute';
import { newapiAdapter } from './newapi';
import { su2apiAdapter, su2apiTokenAdapter } from './su2api';
import { yihongAdapter } from './yihong';
import { ProbeContext, ProbeError, ProbePlatform, type ProbeAdapter } from './types';

export type { BalanceQuote, GroupQuote, ModelQuote, ProbePlatform, RatioQuote, Socks5Config } from './types';
export { ProbeError } from './types';

const adapters: Partial<Record<ProbePlatform, ProbeAdapter>> = {
  newapi: newapiAdapter,
  'newapi-yihong': yihongAdapter,
  su2api: su2apiAdapter,
  'su2api-token': su2apiTokenAdapter,
};

export const platformOptions: Array<{ value: ProbePlatform; label: string }> = [
  { value: 'newapi', label: 'New API' },
  { value: 'newapi-yihong', label: 'newapi-易红' },
  { value: 'su2api', label: 'su2api（Sub2API）' },
  { value: 'su2api-token', label: 'sub2api-token' },
];

const platformColors: Record<ProbePlatform, string> = {
  newapi: 'blue',
  'newapi-yihong': 'orange',
  su2api: 'green',
  'su2api-token': 'purple',
  custom: 'default',
};

export function platformLabel(id: ProbePlatform) {
  if (id === 'custom') return '自定义';
  return adapters[id]?.label || id;
}

export function platformColor(id: ProbePlatform) {
  return platformColors[id];
}

export function probeContext(input: ProbeContext): ProbeContext {
  return input;
}

function adapterOf(platform: ProbePlatform) {
  const adapter = adapters[platform];
  if (!adapter) throw new ProbeError('自定义协议只记录资料，不连接上游');
  return adapter;
}

export async function pullModels(platform: ProbePlatform, ctx: ProbeContext) {
  const adapter = adapterOf(platform);
  const payloads = await executePlan(ctx, adapter.modelSteps());
  return adapter.parseModels(payloads);
}

export async function probeRatios(platform: ProbePlatform, ctx: ProbeContext) {
  const adapter = adapterOf(platform);
  const payloads = await executePlan(ctx, adapter.ratioSteps());
  return adapter.parseRatios(payloads);
}

export async function probeBalance(platform: ProbePlatform, ctx: ProbeContext) {
  const adapter = adapterOf(platform);
  const payloads = await executePlan(ctx, adapter.balanceSteps());
  return adapter.parseBalance(payloads);
}
