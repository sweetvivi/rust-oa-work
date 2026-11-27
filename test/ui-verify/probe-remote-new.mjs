import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = res.headers.get('content-type');
  let j = null; try { j = await res.json(); } catch {}
  return { s: res.status, ct, j };
}
const b = (r) => `HTTP ${r.s} ${(r.j?.msg || '').slice(0, 24)}`;

console.log('=== 1. 中文编码检查 ===');
for (const p of ['/customers?page=1&page_size=5', '/opportunities?page=1&page_size=5', '/daily?page=1&page_size=5', '/leave?page=1&page_size=5']) {
  const r = await call(p, tok('admin'));
  const first = (r.j?.data?.items || [])[0] || {};
  const key = Object.keys(first).find((k) => /name|customer|content|reason|title/.test(k) && typeof first[k] === 'string');
  console.log(`  ${p.split('?')[0].padEnd(16)} ct=${String(r.ct).slice(0,24)} ${key}=${JSON.stringify(first[key])}`);
}

console.log('\n=== 2. 各角色访问新增模块 ===');
const EPs = ['/daily', '/leave', '/approvals', '/opportunities', '/summaries'];
for (const u of ['admin','mgr_tech','mgr_sales','wang_sales','liu_pm','chen_support','demo_user','hr_li']) {
  const cells = [];
  for (const ep of EPs) {
    const r = await call(`${ep}?page=1&page_size=5`, tok(u));
    cells.push(`${ep.slice(1)}=${r.s}`);
  }
  console.log(`  ${u.padEnd(12)} ${cells.join('  ')}`);
}
