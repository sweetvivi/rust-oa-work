// Step4a：日报闭环 + 调休审批闭环
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);
const today = new Date().toISOString().slice(0, 10);
const mark = (c) => (c ? '✅' : '❌');

console.log('=== A. 日报：部门审查能否看到下属 ===');
for (const [u, exp] of [['mgr_sales', 2], ['mgr_tech', 1], ['liu_pm', 1], ['admin', 4]]) {
  const r = await call(`/daily/dept?report_date=${today}`, tok(u));
  const members = r.j?.data?.members || [];
  const submitted = members.filter((x) => x.status === 'submitted');
  const names = submitted.map((x) => x.real_name).join(',');
  console.log(`  ${u.padEnd(12)} ${r.s} 成员=${members.length} 已交=${submitted.length}（应 ${exp}）${mark(submitted.length === exp)}  ${names}`);
}

console.log('\n=== B. 日报明细与点评 ===');
const wangDaily = L(await call('/daily?page=1&page_size=50', tok('wang_sales'))).find((x) => x.report_date === today);
console.log('  王小今日日报 id =', wangDaily?.id);
if (wangDaily) {
  const items = await call(`/daily/${wangDaily.id}/items`, tok('mgr_sales'));
  console.log('  主管读明细 →', items.s, '条数=', L(items).length, JSON.stringify(L(items)[0] || {}).slice(0, 140));
  const c = await call(`/daily/${wangDaily.id}/comments`, tok('mgr_sales'), 'POST', { content: '[回归]主管点评' });
  console.log('  主管点评 →', c.s, c.j?.msg || '');
  const c2 = await call(`/daily/${wangDaily.id}/comments`, tok('mgr_sales'));
  console.log('  读点评 →', c2.s, '条数=', L(c2).length);
  const bad = await call(`/daily/${wangDaily.id}/comments`, tok('zhou_sales'), 'POST', { content: '[回归]越权点评' });
  console.log('  同部门同事点评（应拒绝）→', bad.s, bad.j?.msg || '');
}

console.log('\n=== C. 部门汇总计数是否与日报一致 ===');
for (const [u, dept] of [['mgr_sales', 3], ['mgr_tech', 2], ['liu_pm', 5]]) {
  const r = await call('/summaries/dept-overview?period_key=2026-11', tok(u));
  const row = L(r).find((x) => x.dept_id === dept);
  console.log(`  ${u.padEnd(12)} dept${dept} 应交=${row?.member_count} 已交=${row?.submitted_count} 明细=${row?.item_count}`);
}

console.log('\n=== D. 调休 → 审批 → 通知 ===');
const leaves = L(await call('/leave?page=1&page_size=50', tok('wang_sales'))).filter((x) => (x.reason || '').includes('[回归]'));
for (const l of leaves) console.log(`  调休 #${l.id} ${l.start_at} status=${l.status} approval=#${l.approval_id}`);
const tasks = L(await call('/approvals/tasks', tok('mgr_sales')));
console.log('  王销售经理待办:', tasks.map((t) => `task#${t.id}/inst#${t.instance_id}/${t.status}`).join(', ') || '（无）');
const t0 = tasks.find((t) => t.status === 'pending');
if (t0) {
  const act = await call(`/approvals/tasks/${t0.id}/act`, tok('mgr_sales'), 'POST', { action: 'approve', comment: '[回归]同意' });
  console.log('  同意 →', act.s, JSON.stringify(act.j?.data));
  const after = L(await call('/leave?page=1&page_size=50', tok('wang_sales'))).filter((x) => (x.reason || '').includes('[回归]'));
  console.log('  审批后调休状态:', after.map((x) => `#${x.id}=${x.status}`).join(', '));
  const nt = L(await call('/notifications?page=1&page_size=10', tok('wang_sales')));
  console.log('  申请人通知:', nt.slice(0, 3).map((n) => (n.title || n.kind || '') + '/' + (n.body || '').slice(0, 12)).join(' | '));
}
