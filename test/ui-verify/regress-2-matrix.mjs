// 全面回归 Step2：9 账号 × 32 接口权限矩阵（记录状态 + 条数）
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const ACCTS = ['admin', 'mgr_tech', 'mgr_sales', 'wang_sales', 'zhou_sales', 'liu_pm', 'chen_support', 'demo_user', 'hr_li'];
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();

async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const count = (r) => {
  if (r.s >= 400) return `${r.s}`;
  const d = r.j?.data;
  if (Array.isArray(d)) return String(d.length);
  if (d && typeof d === 'object') {
    if ('total' in d) return `T${d.total}`;
    if ('items' in d) return String(d.items?.length ?? 0);
    return 'obj';
  }
  return '-';
};

const EPS = [
  ['auth/me', 'GET', undefined],
  ['users?page=1&page_size=100', 'GET', undefined],
  ['users/7', 'GET', undefined],
  ['depts', 'GET', undefined],
  ['depts/options', 'GET', undefined],
  ['positions', 'GET', undefined],
  ['roles', 'GET', undefined],
  ['roles/permissions', 'GET', undefined],
  ['tickets?page=1&page_size=100', 'GET', undefined],
  ['tickets/counts', 'GET', undefined],
  ['tickets/categories', 'GET', undefined],
  ['customers?page=1&page_size=100', 'GET', undefined],
  ['projects?page=1&page_size=100', 'GET', undefined],
  ['projects/reports/mine?page=1&page_size=20', 'GET', undefined],
  ['sales/orders', 'GET', undefined],
  ['sales/reports', 'POST', { group_by: ['dept'] }],
  ['daily?page=1&page_size=50', 'GET', undefined],
  ['leave?page=1&page_size=50', 'GET', undefined],
  ['leave/balances', 'GET', undefined],
  ['approvals?page=1&page_size=50', 'GET', undefined],
  ['approvals/tasks', 'GET', undefined],
  ['summaries/dept-overview?period_key=2026-11', 'GET', undefined],
  ['settings/timezone', 'GET', undefined],
  ['settings/notify-sounds', 'GET', undefined],
  ['settings/system-agent', 'GET', undefined],
  ['summaries/ai-config', 'GET', undefined],
  ['announcements', 'GET', undefined],
  ['notifications?page=1&page_size=10', 'GET', undefined],
  ['notifications/summary', 'GET', undefined],
  ['profile', 'GET', undefined],
  ['ai/desk/platforms', 'GET', undefined],
  ['ai/desk/suppliers', 'GET', undefined],
];

const R = {};
for (const u of ACCTS) {
  R[u] = {};
  for (const [ep, m, body] of EPS) {
    const r = await call('/' + ep, tok(u), m, body);
    R[u][ep] = { s: r.s, c: count(r), msg: (r.j?.msg || '').slice(0, 30) };
  }
}

// 打印：只看状态码首位（2=通过 4=拒绝）
const head = EPS.map(([ep]) => ep.split('?')[0].split('/').slice(-1)[0].slice(0, 9).padStart(10)).join('');
console.log('账号'.padEnd(13) + head);
for (const u of ACCTS) {
  const row = EPS.map(([ep]) => {
    const { s } = R[u][ep];
    return (s < 300 ? '·' : s === 403 ? '✕' : s === 404 ? '?' : String(s).slice(0, 3)).padStart(10);
  }).join('');
  console.log(u.padEnd(13) + row);
}
console.log('\n图例：· = 200 通过　✕ = 403 无权限　? = 404 不存在/不可见　其它 = 具体状态码');
console.log('列顺序：' + EPS.map(([ep], i) => `${i}=${ep.split('?')[0]}`).join('  '));

fs.writeFileSync('D:/workproject/rust_oa/test/ui-verify/.regress-matrix.json', JSON.stringify({ eps: EPS.map(e => e[0]), R }, null, 1));

// 重点：条数对照
console.log('\n=== 数据可见条数（关键几列）===');
const KEY = ['users?page=1&page_size=100', 'tickets?page=1&page_size=100', 'customers?page=1&page_size=100', 'projects?page=1&page_size=100', 'sales/orders', 'daily?page=1&page_size=50', 'leave?page=1&page_size=50', 'approvals/tasks'];
console.log('账号'.padEnd(13) + KEY.map((k) => k.split('?')[0].split('/')[0].slice(0, 10).padStart(11)).join(''));
for (const u of ACCTS) {
  console.log(u.padEnd(13) + KEY.map((k) => R[u][k].c.padStart(11)).join(''));
}
