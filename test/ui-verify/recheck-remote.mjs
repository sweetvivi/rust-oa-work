import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const NEW = (process.env.OA_TEST_PASS || '');
const OLD = 'please_change_me_before_first_login';
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = res.headers.get('content-type') || '';
  let j = null, t = '';
  try { t = await res.text(); if (ct.includes('json')) j = JSON.parse(t); } catch { }
  return { s: res.status, ct, j, t };
}
const b = (r) => `HTTP ${r.s} ${(r.j?.msg || r.t.slice(0, 40) || '').slice(0, 44)}`;

console.log('=== 1. 新密码登录 ===');
const n = await call('/auth/login', null, 'POST', { username: 'admin', password: NEW });
console.log('  新密码 →', b(n), '拿到token=', !!n.j?.data?.access_token);
const T = n.j?.data?.access_token;
if (T) fs.writeFileSync('D:/workproject/rust_oa/test/ui-verify/.tok-admin', T);

console.log('\n=== 2. 旧默认密码是否已失效 ===');
const o = await call('/auth/login', null, 'POST', { username: 'admin', password: OLD });
console.log('  旧密码 →', b(o), '（期望失败）');

console.log('\n=== 3. 是否新增了改密接口 ===');
for (const p of ['auth/password', 'auth/change-password', 'auth/reset-password', 'users/me/password']) {
  const r = await call('/' + p, T, 'PUT', { old_password: OLD, new_password: 'x' });
  console.log(`  PUT /${p.padEnd(24)} ${r.s}`);
}

console.log('\n=== 4. 匿名注册是否已关闭 ===');
const reg = await call('/auth/register', null, 'POST', { username: 'demo_user', password: (process.env.OA_TEST_PASS || ''), real_name: '探测' });
console.log('  POST /auth/register（用已存在用户名）→', b(reg), '（409=仍开放；403/404=已关）');

console.log('\n=== 5. 服务与身份 ===');
const me = await call('/auth/me', T);
console.log('  /auth/me →', b(me), JSON.stringify(me.j?.data?.role_codes), 'is_super=', me.j?.data?.is_super);
