import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const PWD = (process.env.OA_TEST_PASS || '');
const accts = ['admin','mgr_tech','mgr_sales','wang_sales','zhou_sales','liu_pm','chen_support','demo_user','hr_li'];
const pwdFor = (u) => u === 'admin' ? 'please_change_me_before_first_login' : PWD;

async function api(path, token, opts = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { }
  return { status: res.status, json };
}

const out = {};
for (const u of accts) {
  const r = await api('/auth/login', null, { method: 'POST', body: { username: u, password: pwdFor(u) } });
  if (r.json?.code !== 0 && !r.json?.data?.access_token) {
    console.log(`${u.padEnd(12)} 登录失败  HTTP ${r.status}  ${JSON.stringify(r.json)?.slice(0,160)}`);
    continue;
  }
  const tok = r.json.data.access_token;
  fs.writeFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, tok);
  if (u === 'admin') console.log('登录响应 user 字段:', JSON.stringify(r.json.data.user));
  const me = await api('/auth/me', tok);
  console.log(`${u.padEnd(12)} 登录OK  /auth/me = ${JSON.stringify(me.json?.data)}`);
}
