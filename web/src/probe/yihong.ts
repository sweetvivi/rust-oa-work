import { interpretNewapiBalance, newapiAdapter, newapiBalanceSteps } from './newapi';
import { ProbeAdapter } from './types';

/** New API 站点把额度展示成积分，而不是美元。 */
export const yihongAdapter: ProbeAdapter = {
  ...newapiAdapter,
  id: 'newapi-yihong',
  label: 'newapi-易红',
  balanceSteps: () => newapiBalanceSteps(true),
  parseBalance: (payloads) => interpretNewapiBalance(payloads, true),
};
