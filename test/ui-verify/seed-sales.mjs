// 造销售订单（含正负利润），用于观察暗色下利润列配色
const BASE = 'http://localhost:12323/api';

async function main() {
  const login = await (await fetch(BASE + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'please_change_me_before_first_login' }),
  })).json();
  if (login.code !== 0) throw new Error('登录失败: ' + JSON.stringify(login).slice(0, 200));
  const token = login.data.access_token;
  const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };

  // 取客户与部门
  const customers = await (await fetch(BASE + '/customers?page=1&page_size=5', { headers: H })).json();
  const custId = customers.data?.items?.[0]?.id ?? null;
  const me = login.data.user;
  const deptId = me.primary_dept_id ?? null;
  console.log('客户:', custId, '部门:', deptId, '用户:', me.user_id);

  const orders = [
    { amount: 180000, cost: 120000, product_line: 'AI 通道年框', pay_status: 'paid', sign_date: '2026-11-03' },
    { amount: 50000, cost: 68000, product_line: '企业定制', pay_status: 'partial', sign_date: '2026-11-08' },
    { amount: 320000, cost: 240000, product_line: 'AI 通道年框', pay_status: 'paid', sign_date: '2026-11-12' },
    { amount: 96000, cost: 112000, product_line: '运维托管', pay_status: 'unpaid', sign_date: '2026-11-18' },
    { amount: 45000, cost: 30000, product_line: '企业定制', pay_status: 'paid', sign_date: '2026-11-22' },
  ];

  for (const o of orders) {
    const body = {
      ...o,
      customer_id: custId ?? undefined,
      owner_user_id: me.user_id,
      dept_id: deptId ?? undefined,
    };
    const res = await (await fetch(BASE + '/sales/orders', { method: 'POST', headers: H, body: JSON.stringify(body) })).json();
    console.log(`${o.product_line} 利润 ${o.amount - o.cost}:`, res.code === 0 ? 'OK' : JSON.stringify(res).slice(0, 120));
  }

  const list = await (await fetch(BASE + '/sales/orders', { headers: H })).json();
  console.log('当前订单数:', list.data?.length ?? 'n/a');
}

main().catch((e) => { console.error(e); process.exit(1); });
