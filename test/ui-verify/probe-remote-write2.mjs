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
const b = (r) => `${r.s} ${(r.j?.msg || '').slice(0, 70)}`;

console.log('=== 调休：尝试候选字段 ===');
const leaveTries = [
  { reason: '[测试]' },
  { leave_type: 'annual', start_date: '2026-12-01', end_date: '2026-12-01', reason: '[测试]' },
  { type: 'annual', start_at: '2026-12-01', end_at: '2026-12-01', reason: '[测试]' },
];
for (const body of leaveTries) console.log(' ', JSON.stringify(body).slice(0, 70), '→', b(await call('/leave', tok('wang_sales'), 'POST', body)));

console.log('\n=== 日报：尝试候选字段 ===');
const dailyTries = [
  { report_date: '2026-11-25', items: [{ content: '[测试]内容', type: 'other' }] },
  { content: '[测试]内容' },
  { report_date: '2026-11-25', content: '[测试]内容', type: 'other' },
];
for (const body of dailyTries) console.log(' ', JSON.stringify(body).slice(0, 70), '→', b(await call('/daily', tok('demo_user'), 'POST', body)));

console.log('\n=== 商机：尝试候选字段 ===');
const oppTries = [
  { customer_id: 4, name: '[测试]商机', stage: 'lead', amount: 10000 },
  { customer_id: 4, title: '[测试]商机', amount: 10000 },
];
for (const body of oppTries) console.log(' ', JSON.stringify(body).slice(0, 70), '→', b(await call('/opportunities', tok('wang_sales'), 'POST', body)));
