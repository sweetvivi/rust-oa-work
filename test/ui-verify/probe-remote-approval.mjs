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
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);

console.log('=== 1. 请假记录（wang_sales 刚提交的）===');
for (const u of ['wang_sales','mgr_sales','mgr_tech','hr_li','admin']) {
  const r = await call('/leave?page=1&page_size=20', tok(u));
  const mine = L(r).filter((x) => (x.reason || '').includes('[测试]'));
  console.log(`  ${u.padEnd(12)} ${r.s} 共${L(r).length}条 我的测试单: ${mine.map(x=>`#${x.id}/${x.status}`).join(',') || '无'}`);
}

console.log('\n=== 2. 审批任务（谁收到了）===');
for (const u of ['mgr_sales','mgr_tech','hr_li','wang_sales','admin','liu_pm']) {
  const r = await call('/approvals/tasks', tok(u));
  const arr = L(r);
  console.log(`  ${u.padEnd(12)} ${r.s} 任务数=${arr.length} ${JSON.stringify(arr.slice(0,2).map(x=>({id:x.id,t:x.template_code,s:x.status}))) }`);
}

console.log('\n=== 3. 审批动作字段探测 ===');
const t = await call('/approvals/tasks', tok('mgr_sales'));
const task = L(t)[0];
if (task) {
  console.log('  任务样本:', JSON.stringify(task).slice(0, 260));
  for (const body of [{ decision: 'approve' }, { action: 'approve' }, { result: 'approved' }, { approve: true }]) {
    const r = await call(`/approvals/tasks/${task.id}/act`, tok('mgr_sales'), 'POST', body);
    console.log('  ', JSON.stringify(body), '→', r.s, (r.j?.msg || '').slice(0, 40));
    if (r.s === 200) break;
  }
} else console.log('  无待办任务');
