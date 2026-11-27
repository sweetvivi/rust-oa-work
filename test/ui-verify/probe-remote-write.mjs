import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch {}
  return { s: res.status, j };
}
const b = (r) => `${r.s} ${(r.j?.msg || '')}`.slice(0, 90);
console.log('=== 探测必填字段（空 body）===');
for (const p of ['/daily', '/leave', '/opportunities']) {
  console.log(`  POST ${p.padEnd(15)} → ${b(await call(p, tok('s4' === 1 ? '' : 'demo_user'), 'POST', {}))}`);
}
console.log('\n=== 探测 404/405 的写接口 ===');
for (const p of ['/daily/3/items', '/daily/3/comments', '/leave/1/approve', '/approvals/tasks/1/act']) {
  console.log(`  POST ${p.padEnd(24)} → ${b(await call(p, tok('demo_user'), 'POST', {}))}`);
}
