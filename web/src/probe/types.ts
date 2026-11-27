/** 上游站点协议。决定拉取模型和倍率时走哪套接口。 */
export type ProbePlatform = 'newapi' | 'newapi-yihong' | 'su2api' | 'su2api-token' | 'custom';

export interface Socks5Config {
  enabled: boolean;
  host: string;
  port: number | null;
  username: string;
  password: string;
}

export interface ProbeContext {
  baseUrl: string;
  apiKey?: string;
  username?: string;
  password?: string;
  /** 上次登录拿到的访问令牌。失效时优先刷新或校验；仅显式连接操作允许密码登录。 */
  accessToken?: string;
  /** su2api 的 refresh_token。访问令牌失效时用它换新令牌，不用再过人机验证。 */
  refreshToken?: string;
  /** new-api 部分站点要求带上用户 id */
  authUserId?: string;
  socks5?: Socks5Config | null;
  /** 勾选开启代理时，按顺序尝试这些全局代理 */
  proxies?: Socks5Config[];
}

export interface ProbeCall {
  method: 'GET' | 'POST' | 'PUT';
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
}

/** 有顺序的探测步骤。上一步可以用 capture 把 token 放进 bag，供下一步读取。 */
export interface ProbeStep {
  id: string;
  optional?: boolean;
  /** build 返回 null 时跳过；非 optional 步骤跳过会报 missing */
  missing?: string;
  /** 服务器上的登录 key 还没过期时直接视为已登录，不再请求上游。 */
  admit?: (bag: Record<string, unknown>, ctx: ProbeContext) => boolean;
  build: (bag: Record<string, unknown>, ctx: ProbeContext) => ProbeCall | null;
  capture?: (body: unknown, bag: Record<string, unknown>) => void;
}

export interface GroupQuote {
  name: string;
  label: string;
  /** 分组倍率，写回渠道时作为渠道倍率 */
  ratio: number;
}

export interface ModelQuote {
  name: string;
  modelRatio: number | null;
  completionRatio: number | null;
  /** 每百万 token 输入价，美元。su2api 用价格而不是倍率。 */
  price: number | null;
}

export interface RatioQuote {
  groups: GroupQuote[];
  models: ModelQuote[];
}

export interface BalanceQuote {
  /** 美元。newapi-易红 为积分：额度 / 500000 × 站点汇率。 */
  amount: number | null;
  text: string | null;
  /** 本次登录拿到的新令牌。为空表示沿用原来的。 */
  token: string | null;
  /** su2api 轮换后的刷新令牌。 */
  refreshToken?: string | null;
  userId: string | null;
  /** 东八区今天的消耗，美元。没取到时为 null。 */
  todayUsed: number | null;
}

export interface ProbeAdapter {
  id: ProbePlatform;
  label: string;
  modelSteps: () => ProbeStep[];
  parseModels: (payloads: Record<string, unknown>) => string[];
  ratioSteps: () => ProbeStep[];
  parseRatios: (payloads: Record<string, unknown>) => RatioQuote;
  balanceSteps: () => ProbeStep[];
  parseBalance: (payloads: Record<string, unknown>) => BalanceQuote;
}

export class ProbeError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ProbeError';
    this.status = status;
  }
}
