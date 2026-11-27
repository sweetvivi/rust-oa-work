import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j = null; try { j = await res.json(); } catch {}
  return { s: res.status, j };
}
const brief = (r) => `HTTP ${r.s} code=${r.j?.code} msg=${(r.j?.message || '').slice(0, 40)}`;

console.log('=== 1. 匿名访问受保护接口 ===');
for (const p of ['/users?page=1&page_size=5', '/tickets?page=1&page_size=5', '/auth/me']) {
  console.log(`  ${p.padEnd(30)} ${brief(await call(p, null))}`);
}

console.log('\n=== 2. 匿名注册接口（空 body，只为看是否开放，不会建号）===');
console.log('  POST /auth/register  ', brief(await call('/auth/register', null, 'POST', {})));

console.log('\n=== 3. 全局设置写权限：普通账号把时区改为「同值」 ===');
const tz = await call('/settings/timezone', tok('admin'));
const cur = tz.j?.data?.timezone;
console.log('  当前时区 =', cur);
for (const u of ['demo_user', 'wang_sales', 'mgr_tech', 'hr_li', 'chen_support']) {
  const r = await call('/settings/timezone', tok(u), 'PUT', { timezone: cur });
  console.log(`  ${u.padEnd(12)} ${brief(r)}`);
}

console.log('\n=== 4. 组织/角色写权限（空 body，看是 403 还是 400）===');
for (const u of ['mgr_tech', 'hr_li', 'demo_user']) {
  console.log(`  ${u.padEnd(12)} POST /depts        ${brief(await call('/depts', tok(u), 'POST', {}))}`);
  console.log(`  ${u.padEnd(12)} POST /users        ${brief(await call('/users', tok(u), 'POST', {}))}`);
  console.log(`  ${u.padEnd(12)} PUT  /roles/1/perm  ${brief(await call('/roles/1/permissions', tok(u), 'POST', { permission_ids: [] }))}`);
}

console.log('\n=== 5. 公告发布权限（空 body）===');
for (const u of ['mgr_tech', 'demo_user', 'hr_li']) {
  console.log(`  ${u.padEnd(12)} POST /announcements ${brief(await call('/announcements', tok(u), 'POST', {}))}`);
}
