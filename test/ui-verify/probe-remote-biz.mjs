import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch {}
  return { s: res.status, j };
}
const b = (r) => `HTTP ${r.s} ${(r.j?.msg || '').slice(0, 30)}`;
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);

console.log('=== 销售订单：王小、周小各建一单（同部门，本人范围）===');
const today = new Date().toISOString().slice(0, 10);
const o1 = await call('/sales/orders', tok('wang_sales'), 'POST', { amount: 10000, cost: 8000, sign_date: today, product_line: '[测试]A线', pay_status: 'paid', remark: '范围测试' });
const o2 = await call('/sales/orders', tok('zhou_sales'), 'POST', { amount: 5000, cost: 6000, sign_date: today, product_line: '[测试]B线', pay_status: 'unpaid', remark: '范围测试' });
console.log('  wang_sales', b(o1), '| zhou_sales', b(o2));

console.log('\n=== 订单可见性 ===');
for (const u of ['admin','mgr_sales','wang_sales','zhou_sales','mgr_tech','liu_pm']) {
  const r = await call('/sales/orders', tok(u));
  const rows = L(r).filter((x) => (x.product_line || '').includes('[测试]'));
  console.log(`  ${u.padEnd(12)} ${b(r).padEnd(24)} 测试单: ${rows.map((x) => `${x.owner_name ?? '?'}/${x.product_line}`).join(', ') || '（无）'}`);
}

console.log('\n=== 销售报表（按人/按部门汇总，检查是否越界）===');
for (const u of ['mgr_sales','wang_sales','zhou_sales']) {
  const r = await call('/sales/reports', tok(u), 'POST', { group_by: ['owner_name'] });
  console.log(`  ${u.padEnd(12)} ${b(r)} 行数=${Array.isArray(r.j?.data) ? r.j.data.length : '-'}`);
}

console.log('\n=== 项目：刘经理建一个项目 ===');
const p = await call('/projects', tok('liu_pm'), 'POST', { name: '[测试]项目-刘经理', status: 'active', progress: 10, budget: 100000 });
console.log('  liu_pm', b(p), p.j?.data?.id ?? '');
const pid = p.j?.data?.id;
if (pid) fs.writeFileSync('D:/workproject/rust_oa/test/ui-verify/.pid', String(pid));

console.log('\n=== 项目可见性 ===');
for (const u of ['admin','liu_pm','mgr_tech','demo_user','mgr_sales']) {
  const r = await call('/projects?page=1&page_size=100', tok(u));
  const rows = L(r).filter((x) => (x.name || '').includes('[测试]'));
  console.log(`  ${u.padEnd(12)} ${b(r).padEnd(24)} 测试项目: ${rows.map((x) => x.name).join(',') || '（无）'}`);
}

console.log('\n=== 项目日报 ===');
if (pid) {
  for (const u of ['liu_pm', 'demo_user', 'wang_sales']) {
    const r = await call('/projects/reports', tok(u), 'POST', { project_ids: [pid], content: '[测试]今日进度验证', status: 'in_progress' });
    console.log(`  ${u.padEnd(12)} 发日报 ${b(r)}`);
  }
  const cal = await call(`/projects/reports?month=${today.slice(0,7)}`, tok('liu_pm'));
  console.log('  liu_pm 日历:', cal.s, JSON.stringify(cal.j?.data)?.slice(0, 160));
  const mine = await call('/projects/reports/mine?page=1&page_size=20', tok('liu_pm'));
  console.log('  liu_pm 我的日报:', mine.s, '条数=', L(mine).length);
}
