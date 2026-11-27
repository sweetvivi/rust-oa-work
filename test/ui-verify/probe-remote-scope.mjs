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
const b = (r) => `HTTP ${r.s} ${r.j?.code ?? ''} ${(r.j?.message || '').slice(0, 30)}`;

// 1) 造带 [测试] 标记的数据
console.log('=== 造测试数据 ===');
const c1 = await call('/customers', tok('wang_sales'), 'POST', { name: '[测试]销售部客户-王小', industry: '测试', level: 'C', status: 'potential' });
console.log('  wang_sales 建客户      ', b(c1));
const t1 = await call('/tickets', tok('demo_user'), 'POST', { title: '[测试]技术部工单-赵普通', description: '范围验证', priority: 'low' });
console.log('  demo_user  建工单      ', b(t1));
const t2 = await call('/tickets', tok('chen_support'), 'POST', { title: '[测试]支持部工单-陈支持', description: '范围验证', priority: 'low' });
console.log('  chen_support 建工单    ', b(t2));
const t3 = await call('/tickets', tok('liu_pm'), 'POST', { title: '[测试]项目办工单-刘经理', description: '范围验证', priority: 'low' });
console.log('  liu_pm     建工单      ', b(t3));

const ids = { c: c1.j?.data?.id, t1: t1.j?.data?.id, t2: t2.j?.data?.id, t3: t3.j?.data?.id };
fs.writeFileSync('D:/workproject/rust_oa/test/ui-verify/.testids.json', JSON.stringify(ids));
console.log('  ids =', JSON.stringify(ids));

// 2) 客户可见性
console.log('\n=== 客户可见性（王小在销售部，本人范围）===');
for (const u of ['admin','mgr_sales','wang_sales','zhou_sales','mgr_tech','hr_li']) {
  const r = await call('/customers?page=1&page_size=100', tok(u));
  const n = list(r).map((x) => x.name).filter((x) => x.includes('测试'));
  console.log(`  ${u.padEnd(12)} ${b(r).padEnd(18)} 测试客户: ${n.join(',') || '（看不到）'}`);
}

// 3) 工单可见性
console.log('\n=== 工单可见性 ===');
for (const u of ['admin','mgr_tech','mgr_sales','demo_user','chen_support','liu_pm','hr_li']) {
  const r = await call('/tickets?page=1&page_size=100', tok(u));
  const n = list(r).map((x) => x.title).filter((x) => x.includes('测试'));
  console.log(`  ${u.padEnd(12)} ${b(r).padEnd(18)} 测试工单: ${n.map(x=>x.replace('[测试]','').replace(/-(.*)$/,'')).join(',') || '（看不到）'}`);
}

// 4) 横向越权：直接按 id 访问别人的工单详情
console.log('\n=== 横向越权（按 id 直接读别人工单）===');
const pairs = [['chen_support', ids.t1, '赵普通的技术部工单'], ['demo_user', ids.t2, '陈支持的支持部工单'], ['mgr_sales', ids.t1, '技术部工单'], ['hr_li', ids.t2, '支持部工单']];
for (const [u, id, desc] of pairs) {
  if (!id) { console.log(`  ${u.padEnd(12)} ${desc} 跳过（id 缺失）`); continue; }
  const r = await call(`/tickets/${id}`, tok(u));
  console.log(`  ${u.padEnd(12)} ${desc} → ${b(r)}`);
}
