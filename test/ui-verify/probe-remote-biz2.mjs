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
const b = (r) => `HTTP ${r.s} ${(r.j?.msg || '').slice(0, 26)}`;

console.log('=== 销售报表（owner / dept 分组）===');
for (const u of ['mgr_sales','wang_sales','zhou_sales','mgr_tech']) {
  const r = await call('/sales/reports', tok(u), 'POST', { group_by: ['owner'] });
  const rows = (r.j?.data || []).map((x) => `${x.groups?.[0]?.value}=${x.amount}`).join(' ');
  console.log(`  ${u.padEnd(12)} ${b(r).padEnd(22)} ${rows || '（空）'}`);
}

console.log('\n=== 公告：谁能发（标题超长 → 有权限应为 400）===');
for (const u of ['admin','mgr_tech','hr_li','demo_user']) {
  const r = await call('/announcements', tok(u), 'POST', { title: 'x'.repeat(400), content: 'x' });
  console.log(`  ${u.padEnd(12)} ${b(r)}`);
}

console.log('\n=== AI 渠道模块 ===');
for (const p of ['/ai/desk/platforms', '/ai/desk/suppliers']) {
  const r = await call(p, tok('admin'));
  const v = r.j?.data?.value;
  console.log(`  ${p.padEnd(22)} ${b(r)} 条目=${Array.isArray(v) ? v.length : typeof v}`);
}
for (const u of ['demo_user','mgr_sales','liu_pm']) {
  const r = await call('/ai/desk/platforms', tok(u));
  console.log(`  ${u.padEnd(12)} /ai/desk/platforms → ${b(r)}`);
}

console.log('\n=== 通知 / 个人资料 ===');
for (const u of ['demo_user','hr_li','liu_pm']) {
  const n = await call('/notifications?page=1&page_size=10', tok(u));
  const p = await call('/profile', tok(u));
  console.log(`  ${u.padEnd(12)} 通知 ${b(n).padEnd(18)} 资料 ${p.s} ${p.j?.data?.real_name ?? ''}`);
}
