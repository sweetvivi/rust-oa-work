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
const b = (r) => `HTTP ${r.s} ${r.j?.code ?? ''} ${(r.j?.message || '').slice(0, 34)}`;

const depts = await call('/depts', tok('admin'));
const d0 = depts.j?.data?.[0];
console.log('现有部门示例:', JSON.stringify(d0));

console.log('\n=== B2. 建部门：用已存在的 code（不写库）===');
const body = { code: d0.code, name: '探测部门', parent_id: d0.parent_id ?? null, sort: 99, status: 1 };
for (const u of ['demo_user', 'mgr_tech', 'hr_li', 'mgr_sales', 'liu_pm']) {
  console.log(`  ${u.padEnd(12)}`, b(await call('/depts', tok(u), 'POST', body)));
}

console.log('\n=== D2. 公告：标题超长（无权限者应 403，有权限者 400 不落库）===');
for (const u of ['demo_user', 'mgr_tech', 'hr_li', 'mgr_sales']) {
  console.log(`  ${u.padEnd(12)}`, b(await call('/announcements', tok(u), 'POST', { title: 'x'.repeat(400), content: 'x' })));
}
