const BASE = 'http://127.0.0.1:12323/api';
const ACCTS = { admin: (process.env.OA_TEST_PASS || ''), mgr_tech: (process.env.OA_TEST_PASS || ''), mgr_sales: (process.env.OA_TEST_PASS || ''), wang_sales: (process.env.OA_TEST_PASS || ''), zhou_sales: (process.env.OA_TEST_PASS || ''), liu_pm: (process.env.OA_TEST_PASS || ''), chen_support: (process.env.OA_TEST_PASS || ''), demo_user: (process.env.OA_TEST_PASS || ''), hr_li: (process.env.OA_TEST_PASS || '') };
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const EPS = ['/users?page=1&page_size=50', '/depts', '/tickets', '/customers', '/projects', '/sales/orders', '/daily', '/leave', '/approvals/tasks', '/summaries', '/announcements'];
console.log('账号'.padEnd(13) + EPS.map(e => e.split('?')[0].replace('/','')).map(x=>x.padStart(9)).join(''));
for (const [u, p] of Object.entries(ACCTS)) {
  const l = await call('/auth/login', null, 'POST', { username: u, password: p });
  const T = l.j?.data?.access_token;
  if (!T) { console.log(u.padEnd(13) + ' 登录失败: ' + (l.j?.msg || l.s)); continue; }
  const cells = [];
  for (const ep of EPS) { const r = await call(ep, T); cells.push(String(r.s).padStart(9)); }
  console.log(u.padEnd(13) + cells.join(''));
}
