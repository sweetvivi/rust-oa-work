import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j = null; try { j = await res.json(); } catch {}
  return { s: res.status, j };
}
const b = (r) => `HTTP ${r.s} ${r.j?.code ?? ''} ${(r.j?.message || r.j?.msg || '').slice(0, 34)}`;

console.log('=== A. 匿名注册：用已存在用户名（409=接口开放且能走到查重，不会建号）===');
const reg = await call('/auth/register', null, 'POST', { username: 'demo_user', password: (process.env.OA_TEST_PASS || ''), real_name: '探测' });
console.log('  ', b(reg));

console.log('\n=== B. 建部门权限（重名，不写库）===');
const depts = await call('/depts', tok('admin'));
const dname = depts.j?.data?.[0]?.name;
console.log('  已存在部门名 =', dname);
for (const u of ['demo_user', 'mgr_tech', 'hr_li']) {
  console.log(`  ${u.padEnd(12)}`, b(await call('/depts', tok(u), 'POST', { name: dname, parent_id: null })));
}

console.log('\n=== C. 建用户权限（重名，不写库）===');
for (const u of ['demo_user', 'mgr_tech', 'hr_li', 'mgr_sales']) {
  console.log(`  ${u.padEnd(12)}`, b(await call('/users', tok(u), 'POST', { username: 'demo_user', real_name: '探测', password: (process.env.OA_TEST_PASS || '') })));
}

console.log('\n=== D. 公告发布权限（缺标题，不写库）===');
for (const u of ['demo_user', 'mgr_tech', 'hr_li']) {
  console.log(`  ${u.padEnd(12)}`, b(await call('/announcements', tok(u), 'POST', { content: 'x' })));
}
