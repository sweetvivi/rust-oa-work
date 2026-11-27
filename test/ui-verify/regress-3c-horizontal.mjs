// Step3c：客户/项目的横向越权细查
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}

console.log('=== 1. 按 id 读别人的客户（王小读 #6 周小的）===');
for (const [u, id] of [['wang_sales', 6], ['regress_role_test', 6], ['mgr_tech', 6]]) {
  const r = await call(`/customers/${id}`, tok(u));
  console.log(`  ${u.padEnd(18)} GET /customers/${id} → ${r.s} ${r.j?.data?.name || ''}`);
}

console.log('\n=== 2. 只传 name 更新自己的客户，看归属是否被清空 ===');
const before = (await call('/customers/6', tok('zhou_sales'))).j?.data;
console.log('  改前:', JSON.stringify({ name: before?.name, owner: before?.owner_user_id, dept: before?.dept_id }));
const r = await call('/customers/6', tok('zhou_sales'), 'PUT', { name: '[回归]客户-周小' });
console.log('  PUT {name} →', r.s);
const after = (await call('/customers/6', tok('admin'))).j?.data;
console.log('  改后:', JSON.stringify({ name: after?.name, owner: after?.owner_user_id, dept: after?.dept_id }));
if (!after?.owner_user_id) {
  console.log('  ⚠ 归属被清空，恢复中…');
  await call('/customers/6', tok('admin'), 'PUT', { name: '[回归]客户-周小', industry: '教育', level: 'C', status: 'potential', remark: '隔离验证', owner_user_id: 8, dept_id: 3 });
  const fix = (await call('/customers/6', tok('admin'))).j?.data;
  console.log('  恢复后:', JSON.stringify({ owner: fix?.owner_user_id, dept: fix?.dept_id }));
}

console.log('\n=== 3. 项目：非负责人改别人项目 ===');
const pid = JSON.parse(fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.regress-seed2.json', 'utf8')).project_pm?.id || 7;
for (const u of ['mgr_tech', 'mgr_sales', 'regress_role_test', 'wang_sales']) {
  const r = await call(`/projects/${pid}`, tok(u), 'PUT', { name: '[回归]被篡改', status: 'active', progress: 1 });
  const pr = await call(`/projects/${pid}/progress`, tok(u), 'POST', { progress: 1, content: '[回归]探测' });
  console.log(`  ${u.padEnd(18)} 改项目 → ${r.s} ${(r.j?.msg || '').slice(0, 20).padEnd(22)} 改进度 → ${pr.s} ${(pr.j?.msg || '').slice(0, 20)}`);
}

console.log('\n=== 4. 工单：非相关人参与/改进度 ===');
const tid = JSON.parse(fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.regress-seed2.json', 'utf8')).ticket_pm?.id || 7;
for (const u of ['regress_role_test', 'chen_support', 'mgr_sales']) {
  const j = await call(`/tickets/${tid}/join`, tok(u), 'POST', {});
  const p = await call(`/tickets/${tid}/progress`, tok(u), 'POST', { label: '探测', content: '[回归]探测' });
  console.log(`  ${u.padEnd(18)} join → ${j.s} ${(j.j?.msg || '').slice(0, 18).padEnd(20)} progress → ${p.s} ${(p.j?.msg || '').slice(0, 18)}`);
}
