// 暴力破解防护 + token 有效期 + 管理员重置密码
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const A = fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.tok-admin', 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = res.headers.get('content-type') || '';
  let j = null, t = '';
  try { t = await res.text(); if (ct.includes('json')) j = JSON.parse(t); } catch { }
  return { s: res.status, j, t };
}

console.log('=== token 有效期 ===');
const l = await call('/auth/login', null, 'POST', { username: 'demo_user', password: (process.env.OA_TEST_PASS || '') });
console.log('  access_expires_in =', l.j?.data?.access_expires_in, '秒 =', Math.round((l.j?.data?.access_expires_in || 0) / 60), '分钟');
console.log('  refresh_expires_in =', l.j?.data?.refresh_expires_in, '秒 =', Math.round((l.j?.data?.refresh_expires_in || 0) / 3600), '小时');

console.log('\n=== 建一个临时账号测暴力破解防护 ===');
const U = 'regress_lock_01';
const created = await call('/users', A, 'POST', { username: U, real_name: '锁定测试', password: (process.env.OA_TEST_PASS || ''), primary_dept_id: 1, dept_ids: [1] });
console.log('  建号 →', created.s, created.j?.msg || '', 'id=', created.j?.data?.id);
const uid = created.j?.data?.id;

if (uid) {
  const codes = [];
  for (let i = 1; i <= 12; i += 1) {
    const r = await call('/auth/login', null, 'POST', { username: U, password: 'bad' + i });
    codes.push(`${i}:${r.s}${r.j?.msg ? '(' + r.j.msg.slice(0, 10) + ')' : ''}`);
  }
  console.log('  连续 12 次错误密码 →', codes.join(' '));
  const correct = await call('/auth/login', null, 'POST', { username: U, password: (process.env.OA_TEST_PASS || '') });
  console.log('  之后用正确密码登录 →', correct.s, correct.j?.msg || '');

  console.log('\n=== 管理员重置该账号密码（同值），再登录 ===');
  const reset = await call(`/users/${uid}`, A, 'PUT', { real_name: '锁定测试', primary_dept_id: 1, dept_ids: [1], password: (process.env.OA_TEST_PASS || '') });
  console.log('  PUT /users/' + uid + ' →', reset.s, reset.j?.msg || '');
  const after = await call('/auth/login', null, 'POST', { username: U, password: (process.env.OA_TEST_PASS || '') });
  console.log('  重置后登录 →', after.s, after.j?.msg || '');
  const del = await call(`/users/${uid}`, A, 'DELETE');
  console.log('  删除测试号 →', del.s, del.j?.data ? JSON.stringify(del.j.data) : '');
}
