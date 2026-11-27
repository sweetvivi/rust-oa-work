const BASE = 'http://127.0.0.1:12323/api';
const U = 'probe_zz_01';
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; let t = ''; try { t = await res.text(); j = JSON.parse(t); } catch { }
  return { s: res.status, j, t };
}
console.log('=== 1. 匿名注册新账号 ===');
const reg = await call('/auth/register', null, 'POST', { username: U, password: (process.env.OA_TEST_PASS || ''), real_name: '探测账号' });
console.log('  HTTP', reg.s, (reg.j?.msg || '').slice(0, 40), '拿到token=', !!reg.j?.data?.access_token);
const token = reg.j?.data?.access_token;
if (!token) process.exit(0);

console.log('\n=== 2. 新账号身份 ===');
const me = await call('/auth/me', token);
const u = me.j?.data || {};
console.log('  ', JSON.stringify({ user_id: u.user_id, username: u.username, dept_ids: u.dept_ids, roles: u.role_codes, perms: u.permissions, scope: u.data_scope }));

console.log('\n=== 3. 新账号可访问的内容 ===');
for (const p of ['/announcements', '/daily', '/leave', '/tickets', '/customers', '/projects', '/users', '/approvals', '/notifications']) {
  const r = await call(p, token);
  const n = r.j?.data?.items?.length ?? (Array.isArray(r.j?.data) ? r.j.data.length : '-');
  console.log(`  ${p.padEnd(16)} ${r.s} ${(r.j?.msg || '').slice(0, 30)} 条数=${n}`);
}

console.log('\n=== 4. 删除该账号 ===');
const admin = (await (await fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'please_change_me_before_first_login' }) })).json()).data.access_token;
const del = await call(`/users/${u.user_id}`, admin, 'DELETE');
console.log('  DELETE /users/' + u.user_id, '→', del.s, (del.j?.msg || '').slice(0, 40));
const relogin = await call('/auth/login', null, 'POST', { username: U, password: (process.env.OA_TEST_PASS || '') });
console.log('  删除后再登录 →', relogin.s, (relogin.j?.msg || '').slice(0, 30));
