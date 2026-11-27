import { enabledProxies } from '@/api/proxies';
import { type Supplier, supplierApi } from '@/api/suppliers';
import { ProbeError, probeBalance } from '@/probe';
import { ensureNewapi, ensureSub2 } from '@/probe/upstreamAuth';
import { utc8Today } from '@/utils/utc8';

export async function proxyContext(supplier: Supplier) {
  if (!supplier.use_proxy) return {};
  const proxies = (await enabledProxies()).map((item) => ({
    enabled: true,
    host: item.host,
    port: item.port,
    username: item.username,
    password: item.password,
  }));
  if (!proxies.length) throw new ProbeError('已开启代理，请先在供应商列表的「代理设置」里添加并启用代理');
  return { proxies, socks5: proxies[0] };
}

/**
 * 同步供应商余额。批量任务仅复用或刷新既有会话；密码登录只允许明确的单项操作。
 */
export async function syncSupplierBalance(supplier: Supplier, allowPassword = true) {
  try {
    const ctx = {
      baseUrl: supplier.base_url,
      username: supplier.username,
      password: allowPassword ? supplier.password : undefined,
      accessToken: supplier.access_token || undefined,
      refreshToken: supplier.refresh_token || undefined,
      authUserId: supplier.auth_user_id || undefined,
      ...(await proxyContext(supplier)),
    };
    const session = supplier.platform === 'newapi' || supplier.platform === 'newapi-yihong'
      ? await ensureNewapi(ctx, allowPassword)
      : supplier.platform === 'su2api'
        ? await ensureSub2(ctx, allowPassword)
        : null;
    const quote = await probeBalance(supplier.platform, {
      ...ctx,
      accessToken: session?.access_token || ctx.accessToken,
      refreshToken: session?.refresh_token || ctx.refreshToken,
      authUserId: session?.auth_user_id || ctx.authUserId,
    });
    const today = utc8Today();
    await supplierApi.setBalance(
      supplier.id, quote.amount, quote.text, quote.token || session?.access_token || null,
      quote.userId || session?.auth_user_id || null, quote.todayUsed, today.date,
      quote.refreshToken || session?.refresh_token || null,
    );
    return quote;
  } catch (err) {
    const reason = err instanceof Error ? err.message : '同步失败';
    await supplierApi.setBalanceError(supplier.id, reason).catch(() => undefined);
    throw err;
  }
}
