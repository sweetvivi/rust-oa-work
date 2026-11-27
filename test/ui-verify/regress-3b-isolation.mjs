// Step3b：隔离验证（客户/订单/工单/项目/日报/调休 + 横向越权）
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
const seed = JSON.parse(fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.regress-seed2.json', 'utf8'));


async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);
const has = (r, key, kw) => L(r).filter((x) => String(x[key] || '').includes(kw)).length;
const mark = (got, want) => (got === want ? '✅' : '❌');

console.log('=== 1. 客户隔离（[回归] 两个字）===');
console.log('账号'.padEnd(20) + '看得到（应）');
for (const [u, exp] of [['wang_sales', 1], ['zhou_sales', 1], ['mgr_sales', 2], ['mgr_tech', 0], ['liu_pm', 0], ['admin', 2], ['hr_li', 0]]) {
  const r = await call('/customers?page=1&page_size=100', tok(u));
  const n = has(r, 'name', '[回归]');
  console.log(`  ${u.padEnd(18)} ${r.s === 200 ? n : r.s}（应 ${exp}）${mark(r.s === 200 ? n : 0, exp)}`);
}

console.log('\n=== 2. 销售订单隔离 ===');
for (const [u, exp] of [['wang_sales', 1], ['zhou_sales', 1], ['mgr_sales', 2], ['mgr_tech', 0], ['admin', 2]]) {
  const r = await call('/sales/orders', tok(u));
  const n = has(r, 'product_line', '[回归]');
  console.log(`  ${u.padEnd(18)} ${r.s === 200 ? n : r.s}（应 ${exp}）${mark(r.s === 200 ? n : 0, exp)}`);
}

console.log('\n=== 3. 工单隔离 ===');
for (const [u, exp] of [['regress_role_test', 3], ['chen_support', 2], ['liu_pm', 1], ['mgr_tech', 3], ['mgr_sales', 0], ['admin', 3]]) {
  const r = await call('/tickets?page=1&page_size=100', tok(u));
  const n = has(r, 'title', '[回归]');
  console.log(`  ${u.padEnd(18)} ${r.s === 200 ? n : r.s}（应 ${exp}）${mark(r.s === 200 ? n : 0, exp)}`);
}

console.log('\n=== 4. 项目隔离 ===');
for (const [u, exp] of [['liu_pm', 1], ['mgr_tech', 0], ['regress_role_test', 0], ['mgr_sales', 0], ['admin', 1]]) {
  const r = await call('/projects?page=1&page_size=100', tok(u));
  const n = has(r, 'name', '[回归]');
  console.log(`  ${u.padEnd(18)} ${r.s === 200 ? n : r.s}（应 ${exp}）${mark(r.s === 200 ? n : 0, exp)}`);
}

console.log('\n=== 5. 日报隔离（今天的 [回归] 日报）===');
for (const [u, exp] of [['wang_sales', 1], ['zhou_sales', 1], ['regress_role_test', 1], ['liu_pm', 1], ['mgr_sales', 2], ['mgr_tech', 1], ['hr_li', 0], ['admin', 4]]) {
  const r = await call('/daily?page=1&page_size=50', tok(u));
  const n = L(r).filter((x) => x.item_count >= 0 && x.report_date === new Date().toISOString().slice(0, 10)).length;
  console.log(`  ${u.padEnd(18)} ${r.s === 200 ? n : r.s}（应 ${exp}）${mark(r.s === 200 ? n : 0, exp)}`);
}

console.log('\n=== 6. 调休隔离 ===');
for (const [u, exp] of [['wang_sales', 2], ['mgr_sales', 2], ['mgr_tech', 0], ['hr_li', 2], ['admin', 2]]) {
  const r = await call('/leave?page=1&page_size=50', tok(u));
  const n = has(r, 'reason', '[回归]');
  console.log(`  ${u.padEnd(18)} ${r.s === 200 ? n : r.s}（应 ${exp}）${mark(r.s === 200 ? n : 0, exp)}`);
}

console.log('\n=== 7. 横向越权：按 id 读别人的工单 ===');
const t5 = seed.ticket_tech?.id, t7 = seed.ticket_pm?.id;
for (const [u, id, exp, desc] of [
  ['chen_support', t5, '200', '技术部→支持部（目标是支持部，应可见）'],
  ['chen_support', t7, '404', '项目办→技术部（与支持部无关）'],
  ['liu_pm', t5, '404', '技术部→支持部（与项目办无关）'],
  ['mgr_sales', t5, '404', '销售经理跨部门'],
  ['hr_li', t5, '403', '人事无 ticket.read'],
]) {
  const r = await call(`/tickets/${id}`, tok(u));
  console.log(`  ${u.padEnd(18)} #${id} → ${r.s}（应 ${exp}）${String(r.s) === exp ? '✅' : '❌'}  ${desc}`);
}

console.log('\n=== 8. 横向越权：改别人的客户 ===');
const wc = await call('/customers?page=1&page_size=100', tok('wang_sales'));
const cw = L(wc).find((x) => String(x.name || '').includes('[回归]'))?.id;
for (const [u, exp] of [['zhou_sales', '404/403'], ['regress_role_test', '403'], ['mgr_tech', '403']]) {
  const r = await call(`/customers/${cw}`, tok(u), 'PUT', { name: '[回归]被篡改', status: 'lost' });
  console.log(`  ${u.padEnd(18)} 改客户#${cw} → ${r.s}（应 ${exp}）${['403', '404'].includes(String(r.s)) ? '✅' : '❌'}`);
}
