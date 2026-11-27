// Step4b：工单生命周期 / 商机 / 公告定向 / 报表一致性
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
const seed = JSON.parse(fs.readFileSync('D:/workproject/rust_oa/test/ui-verify/.regress-seed2.json', 'utf8'));
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);
const mark = (c) => (c ? '✅' : '❌');

console.log('=== A. 工单生命周期（#5 技术部→支持部，陈支持处理）===');
const tid = seed.ticket_tech?.id;
const d0 = await call(`/tickets/${tid}`, tok('chen_support'));
console.log('  初始:', d0.s, '状态=', d0.j?.data?.status, '参与人数=', (d0.j?.data?.participants || []).length);
const jn = await call(`/tickets/${tid}/join`, tok('chen_support'), 'POST', {});
console.log('  参与 →', jn.s, jn.j?.msg || '');
const pr = await call(`/tickets/${tid}/progress`, tok('chen_support'), 'POST', { label: '处理中', content: '[回归]已排查', icon: 'sync', color: '#1677ff' });
console.log('  更新进度 →', pr.s, pr.j?.msg || '');
const py = await call(`/tickets/${tid}/progress`, tok('chen_support'));
console.log('  进度条数 =', L(py).length);
const inv = await call(`/tickets/${tid}/invite`, tok('chen_support'), 'POST', { user_ids: [5], note: '[回归]请协助' });
console.log('  邀请协助 →', inv.s, inv.j?.msg || JSON.stringify(inv.j?.data));
const done = await call(`/tickets/${tid}/complete`, tok('chen_support'), 'POST', { note: '[回归]已完成' });
console.log('  标记完成 →', done.s, done.j?.msg || JSON.stringify(done.j?.data));
const d1 = await call(`/tickets/${tid}`, tok('chen_support'));
console.log('  完成后状态 =', d1.j?.data?.status, '进度条数 =', (d1.j?.data?.progress || []).length);

console.log('\n=== B. 商机 ===');
const o = await call('/opportunities', tok('wang_sales'), 'POST', { customer_id: 5, title: '[回归]商机-王小', stage: 'contact', amount: 66000 });
console.log('  新建 →', o.s, o.j?.msg || '', 'id=', o.j?.data?.id);
const ol = L(await call('/opportunities?page=1&page_size=50', tok('wang_sales')));
console.log('  王小可见商机 =', ol.length, ol.map((x) => x.title).join(','));
const oz = L(await call('/opportunities?page=1&page_size=50', tok('zhou_sales')));
console.log('  周小可见商机 =', oz.length, oz.map((x) => x.title).join(',') || '（无）');
const om = L(await call('/opportunities?page=1&page_size=50', tok('mgr_sales')));
console.log('  销售经理可见 =', om.length);
const funnel = await call('/opportunities/funnel', tok('mgr_sales'));
console.log('  漏斗:', funnel.s, JSON.stringify(funnel.j?.data));
const del = await call(`/opportunities/${o.j?.data?.id}`, tok('admin'), 'DELETE');
console.log('  清理商机 →', del.s);

console.log('\n=== C. 公告定向 ===');
for (const u of ['admin', 'mgr_tech', 'wang_sales', 'hr_li', 'chen_support']) {
  const r = await call('/announcements', tok(u));
  const items = L(r);
  console.log(`  ${u.padEnd(12)} ${items.length} 条  ${items.map((x) => (x.scope_label || '全员') + ':' + x.title.slice(0, 8)).join(' | ')}`);
}

console.log('\n=== D. 销售报表与订单一致性 ===');
const orders = L(await call('/sales/orders', tok('admin'))).filter((x) => (x.product_line || '').includes('[回归]'));
const sum = orders.reduce((a, x) => a + x.amount, 0);
console.log('  订单:', orders.length, '条，金额合计', sum);
for (const g of [['dept'], ['owner'], ['product_line']]) {
  const r = await call('/sales/reports', tok('admin'), 'POST', { group_by: g });
  const rows = L(r);
  const total = rows.reduce((a, x) => a + x.amount, 0);
  const cnt = rows.reduce((a, x) => a + x.order_count, 0);
  console.log(`  分组 ${g.join('+')}: 行数=${rows.length} 销售额合计=${total} 订单数=${cnt} ${mark(total >= sum && cnt === orders.length)}`);
}
