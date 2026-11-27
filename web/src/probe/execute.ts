import { useUserStore } from '@/store/user';
import { asRecord, errorMessage, joinUrl, num, str } from './parse';
import { ProbeCall, ProbeContext, ProbeError, ProbeStep, Socks5Config } from './types';

/**
 * 依次执行探测步骤。
 * 优先 POST /api/ai/upstream/probe，把请求和 SOCKS5 交给后端转发。
 * 接口尚未实现（404/405/501）且没挂代理时，退回浏览器直连。
 */
export async function executePlan(ctx: ProbeContext, steps: ProbeStep[]) {
  const candidates = ctx.proxies?.length ? ctx.proxies : [ctx.socks5 ?? null];
  let last: unknown;
  for (let index = 0; index < candidates.length; index += 1) {
    try {
      return await runSteps({ ...ctx, socks5: candidates[index] }, steps);
    } catch (err) {
      last = err;
      const message = err instanceof Error ? err.message : '';
      const canFailOver = index < candidates.length - 1 && /SOCKS5|代理|连接失败|超时/.test(message);
      if (!canFailOver) throw err;
    }
  }
  throw last instanceof Error ? last : new ProbeError('探测失败');
}

async function runSteps(ctx: ProbeContext, steps: ProbeStep[]) {
  const bag: Record<string, unknown> = {};
  const payloads: Record<string, unknown> = {};
  for (const step of steps) {
    if (step.admit?.(bag, ctx)) {
      bag.authed = true;
      continue;
    }
    const call = step.build(bag, ctx);
    if (!call) {
      if (step.optional) continue;
      throw new ProbeError(step.missing || '缺少探测参数');
    }
    try {
      const body = await transport(ctx, call);
      payloads[step.id] = body;
      step.capture?.(body, bag);
    } catch (err) {
      const message = err instanceof Error ? err.message : '探测失败';
      const wrapped = message.startsWith(call.path) ? message : `${call.path}：${message}`;
      // 代理连不上要抛出去，让外层换下一条代理。登录失效这类业务错误才留给下一步重登。
      if (/SOCKS5|代理连接|连接失败|超时/.test(message)) {
        throw new ProbeError(wrapped, err instanceof ProbeError ? err.status : undefined);
      }
      if (step.optional) {
        payloads[step.id] = { __error: wrapped };
        continue;
      }
      throw new ProbeError(wrapped, err instanceof ProbeError ? err.status : undefined);
    }
  }
  return payloads;
}

function activeSocks(socks: Socks5Config | null | undefined) {
  if (!socks?.enabled || !socks.host.trim() || !socks.port) return null;
  return {
    host: socks.host.trim(),
    port: socks.port,
    username: socks.username.trim(),
    password: socks.password,
  };
}

/** 单次上游请求。有多条代理时按顺序换。 */
export async function probeCall(ctx: ProbeContext, call: ProbeCall) {
  const candidates = ctx.proxies?.length ? ctx.proxies : [ctx.socks5 ?? null];
  let last: unknown;
  for (let index = 0; index < candidates.length; index += 1) {
    try {
      return await transport({ ...ctx, socks5: candidates[index] }, call);
    } catch (err) {
      last = err;
      const message = err instanceof Error ? err.message : '';
      const canFailOver = index < candidates.length - 1 && /SOCKS5|代理|连接失败|超时/.test(message);
      if (!canFailOver) throw err;
    }
  }
  throw last instanceof Error ? last : new ProbeError('探测失败');
}

async function transport(ctx: ProbeContext, call: ProbeCall): Promise<unknown> {
  const viaBackend = await tryBackend(ctx, call);
  if (viaBackend !== undefined) return viaBackend;
  if (activeSocks(ctx.socks5)) {
    throw new ProbeError('已挂 SOCKS5。浏览器不能直接连代理，后端接入 /api/ai/upstream/probe 后会按该代理转发。');
  }
  return browserFetch(ctx, call);
}

/** 返回 undefined 表示后端还没有这个接口。 */
async function tryBackend(ctx: ProbeContext, call: ProbeCall): Promise<unknown | undefined> {
  const token = useUserStore.getState().token;
  let response: Response;
  try {
    response = await fetch('/api/ai/upstream/probe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        base_url: ctx.baseUrl,
        socks5: activeSocks(ctx.socks5),
        method: call.method,
        path: call.path,
        headers: call.headers ?? {},
        body: call.body ?? null,
      }),
    });
  } catch {
    return undefined;
  }
  if (response.status === 404 || response.status === 405 || response.status === 501) return undefined;
  if (response.status === 401) throw new ProbeError('登录已失效，请重新登录', 401);
  const json = await response.json().catch(() => null);
  const record = asRecord(json);
  if (!record) throw new ProbeError('探测代理返回了无法解析的响应');
  if (typeof record.code === 'number' && record.code !== 0) {
    throw new ProbeError(str(record.msg) || '探测代理失败');
  }
  const data = asRecord(record.data);
  if (!data) throw new ProbeError('探测代理没有返回结果');
  const status = num(data.status) ?? 200;
  const body = 'body' in data ? data.body : data;
  if (status >= 400) throw new ProbeError(errorMessage(body) || `上游返回 HTTP ${status}`, status);
  const cookies = Array.isArray(data.cookies) ? data.cookies : [];
  if (body && typeof body === 'object' && cookies.length) {
    Object.assign(body, { __cookies: cookies });
  }
  return body ?? {};
}

async function browserFetch(ctx: ProbeContext, call: ProbeCall): Promise<unknown> {
  const url = joinUrl(ctx.baseUrl, call.path);
  let response: Response;
  try {
    response = await fetch(url, {
      method: call.method,
      headers: {
        Accept: 'application/json',
        ...(call.body != null ? { 'Content-Type': 'application/json' } : {}),
        ...(call.headers ?? {}),
      },
      body: call.body != null ? JSON.stringify(call.body) : undefined,
    });
  } catch {
    throw new ProbeError('浏览器无法直接请求上游，通常是跨域限制。后端代理接入后即可探测。');
  }
  const text = await response.text();
  let body: unknown = {};
  if (text) {
    try { body = JSON.parse(text); } catch { body = { message: text.slice(0, 300) }; }
  }
  if (!response.ok) throw new ProbeError(errorMessage(body) || `上游返回 HTTP ${response.status}`, response.status);
  return body;
}
