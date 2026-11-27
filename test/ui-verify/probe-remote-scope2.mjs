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
const list = (r) => (r.j?.data?.items ?? r.j?.data ?? []);
const b = (r) => `HTTP ${r.s} ${(r.j?.msg || '').slice(0, 26)}`;
const D = { 技术: 2, 销售: 3, 支持: 4, 项目: 5 };

console.log('=== 建工单（技术部 / 支持部 / 项目办 各一张）===');
const mk = async (u, title, target) => {
  const r = await call('/tickets', tok(u), 'POST', { title, description: '数据范围测试，请忽略', priority: 'P2', target_dept_id: target });
  console.log(`  ${u.padEnd(12)} → ${b(r)}`, r.j?.data?.id ?? '');
  return r.j?.data?.id;
};
const t1 = await mk('demo_user', '[测试]技术部发起→支持部', D.支持);
const t2 = await mk('chen_support', '[测试]支持部发起→技术部', D.技术);
const t3 = await mk('liu_pm', '[测试]项目办发起→技术部', D.技术);
fs.writeFileSync('D:/workproject/rust_oa/test/ui-verify/.testids.json', JSON.stringify({ t1, t2, t3 }));

console.log('\n=== 工单列表可见性 ===');
for (const u of ['admin','mgr_tech','mgr_sales','demo_user','chen_support','liu_pm','hr_li']) {
  const r = await call('/tickets?page=1&page_size=100', tok(u));
  const names = list(r).map((x) => x.title).filter((x) => x.includes('测试')).map((x) => x.replace('[测试]', ''));
  console.log(`  ${u.padEnd(12)} ${b(r).padEnd(22)} 可见: ${names.join(' | ') || '（无）'}`);
}

console.log('\n=== 横向越权：按 id 直接读他人工单详情 ===');
for (const [u, id, desc] of [['chen_support', t1, '技术部发起单'], ['demo_user', t2, '支持部发起单'], ['mgr_sales', t3, '项目办发起单'], ['hr_li', t1, '技术部发起单']]) {
  const r = await call(`/tickets/${id}`, tok(u));
  console.log(`  ${u.padEnd(12)} 读 #${id}（${desc}） → ${b(r)}`);
}

console.log('\n=== 工单计数接口 ===');
for (const u of ['mgr_tech', 'mgr_sales', 'demo_user', 'chen_support']) {
  const r = await call('/tickets/counts', tok(u));
  console.log(`  ${u.padEnd(12)} ${b(r)} ${JSON.stringify(r.j?.data)}`);
}
