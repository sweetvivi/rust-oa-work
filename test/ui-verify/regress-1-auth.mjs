// 全面回归 Step1：鉴权与身份
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const PWD = (process.env.OA_TEST_PASS || '');
const ADMIN = (process.env.OA_TEST_PASS || '');
const ACCTS = ['admin', 'mgr_tech', 'mgr_sales', 'wang_sales', 'zhou_sales', 'liu_pm', 'chen_support', 'demo_user', 'hr_li'];
const pwdFor = (u) => (u === 'admin' ? ADMIN : PWD);

async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const ct = res.headers.get('content-type') || '';
  let j = null, t = '';
  try { t = await res.text(); if (ct.includes('json')) j = JSON.parse(t); } catch { }
  return { s: res.status, j, ct };
}
const ok = (r) => r.j?.code === 0;

const out = { auth: {}, identity: [], probes: {} };

console.log('=== 1. 九个账号登录 ===');
for (const u of ACCTS) {
  const r = await call('/auth/login', null, 'POST', { username: u, password: pwdFor(u) });
  const d = r.j?.data;
  if (!d?.access_token) { console.log(`  ${u.padEnd(13)} ✗ ${r.s} ${r.j?.msg || ''}`); continue; }
  fs.writeFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, d.access_token);
  fs.writeFileSync(`D:/workproject/rust_oa/test/ui-verify/.ref-${u}`, d.refresh_token || '');
  const me = await call('/auth/me', d.access_token);
  const m = me.j?.data || {};
  out.identity.push({
    username: u, user_id: m.user_id, real_name: m.real_name,
    dept: m.primary_dept_id, dept_ids: m.dept_ids, roles: m.role_codes,
    scope: m.data_scope, scope_depts: m.scope_dept_ids, is_super: m.is_super,
    perm_count: (m.permissions || []).length, perms: (m.permissions || []).sort(),
  });
  console.log(`  ${u.padEnd(13)} ✓ ${m.real_name}  角色=${(m.role_codes || []).join('/')}  范围=${m.data_scope}  权限${(m.permissions || []).length}项`);
}

console.log('\n=== 2. 密码类探测 ===');
const oldPwd = await call('/auth/login', null, 'POST', { username: 'admin', password: 'please_change_me_before_first_login' });
console.log('  旧超管密码       →', oldPwd.s, oldPwd.j?.msg || '');
const wrongPwd = await call('/auth/login', null, 'POST', { username: 'admin', password: 'wrong-password' });
console.log('  错误密码         →', wrongPwd.s, wrongPwd.j?.msg || '');
for (const p of ['auth/password', 'auth/change-password', 'users/me/password']) {
  const r = await call('/' + p, out.identity.length ? fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.tok-demo_user', 'utf8') : null, 'PUT', { old_password: PWD, new_password: 'Whatever@123' });
  out.probes[p] = r.s;
  console.log(`  PUT /${p.padEnd(22)} → ${r.s}`);
}

console.log('\n=== 3. 注册 ===');
const reg = await call('/auth/register', null, 'POST', { username: 'regress_should_fail', password: PWD, real_name: '不应创建' });
console.log('  POST /auth/register →', reg.s, reg.j?.msg || '');

console.log('\n=== 4. Token 健壮性 ===');
const T = fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.tok-demo_user', 'utf8');
console.log('  无 token          →', (await call('/auth/me', null)).s);
console.log('  乱码 token        →', (await call('/auth/me', 'abc.def.ghi')).s);
const tampered = T.slice(0, -6) + 'AAAAAA';
console.log('  篡改签名          →', (await call('/auth/me', tampered)).s);
const noBearer = await fetch(BASE + '/auth/me', { headers: { Authorization: T } });
console.log('  缺 Bearer 前缀    →', noBearer.status);

console.log('\n=== 5. Refresh Token ===');
const ref = fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.ref-demo_user', 'utf8').trim();
const rr = await call('/auth/refresh', null, 'POST', { refresh_token: ref });
console.log('  POST /auth/refresh →', rr.s, 'new access=', !!rr.j?.data?.access_token);
if (rr.j?.data?.access_token) {
  const me2 = await call('/auth/me', rr.j.data.access_token);
  console.log('  新 token 可用      →', me2.s, me2.j?.data?.username);
}

console.log('\n=== 6. 登出后 token 是否失效 ===');
const T2 = fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.tok-hr_li', 'utf8');
console.log('  POST /auth/logout  →', (await call('/auth/logout', T2, 'POST')).s);
console.log('  登出后复用旧 token →', (await call('/auth/me', T2)).s, '（无状态 JWT，200 属预期）');

fs.writeFileSync('D:/workproject/rust_oa/test/ui-verify/.regress-auth.json', JSON.stringify(out, null, 1));
console.log('\n完成，身份明细已存 .regress-auth.json');
