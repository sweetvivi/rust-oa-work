// 全面回归 Step3a：造隔离验证数据（全部带 [回归] 前缀）
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const out = {};
const log = (k, r, extra = '') => { out[k] = r.j?.data; console.log(`  ${k.padEnd(26)} ${r.s} ${r.j?.msg || ''} ${extra}`); };

const today = new Date().toISOString().slice(0, 10);

console.log('=== 客户（销售部两人各一个）===');
log('customer_wang', await call('/customers', tok('wang_sales'), 'POST', { name: '[回归]客户-王小', industry: 'SaaS', level: 'B', status: 'potential', remark: '隔离验证' }));
log('customer_zhou', await call('/customers', tok('zhou_sales'), 'POST', { name: '[回归]客户-周小', industry: '教育', level: 'C', status: 'potential', remark: '隔离验证' }));

console.log('\n=== 销售订单（用各自的客户）===');
const cw = out.customer_wang?.id, cz = out.customer_zhou?.id;
log('order_wang', await call('/sales/orders', tok('wang_sales'), 'POST', { customer_id: cw, amount: 10000, cost: 8000, sign_date: today, product_line: '[回归]A线', pay_status: 'paid' }));
log('order_zhou', await call('/sales/orders', tok('zhou_sales'), 'POST', { customer_id: cz, amount: 5000, cost: 6200, sign_date: today, product_line: '[回归]B线', pay_status: 'unpaid' }));

console.log('\n=== 工单（技术部 / 支持部 / 项目办 各一张）===');
log('ticket_tech', await call('/tickets', tok('regress_role_test'), 'POST', { title: '[回归]技术部→支持部', description: '隔离验证', priority: 'P2', target_dept_id: 4 }));
log('ticket_support', await call('/tickets', tok('chen_support'), 'POST', { title: '[回归]支持部→技术部', description: '隔离验证', priority: 'P2', target_dept_id: 2 }));
log('ticket_pm', await call('/tickets', tok('liu_pm'), 'POST', { title: '[回归]项目办→技术部', description: '隔离验证', priority: 'P2', target_dept_id: 2 }));

console.log('\n=== 项目（刘经理）===');
log('project_pm', await call('/projects', tok('liu_pm'), 'POST', { name: '[回归]项目-刘', status: 'active', progress: 10, budget: 100000 }));

console.log('\n=== 日报（四人各一条，今天）===');
for (const u of ['wang_sales', 'zhou_sales', 'regress_role_test', 'liu_pm']) {
  const r = await call('/daily', tok(u), 'POST', { report_date: today, items: [{ item_type: 'general', content: `[回归]${u} 今日工作` }] });
  console.log(`  daily ${u.padEnd(20)} ${r.s} ${r.j?.msg || ''} id=${r.j?.data?.id}`);
  out['daily_' + u] = r.j?.data;
}

console.log('\n=== 调休（王小报两次，验证额度与转审批）===');
const l1 = await call('/leave', tok('wang_sales'), 'POST', { type: 'rest', start_at: '2026-12-08', end_at: '2026-12-08', reason: '[回归]第一次' });
console.log('  第一次 →', l1.s, l1.j?.msg || '', JSON.stringify(l1.j?.data));
const l2 = await call('/leave', tok('wang_sales'), 'POST', { type: 'rest', start_at: '2026-12-09', end_at: '2026-12-09', reason: '[回归]第二次' });
console.log('  第二次 →', l2.s, l2.j?.msg || '', JSON.stringify(l2.j?.data));
out.leave1 = l1.j?.data; out.leave2 = l2.j?.data;

fs.writeFileSync('D:/workproject/rust_oa/test/ui-verify/.regress-seed.json', JSON.stringify(out, null, 1));
console.log('\n已保存 .regress-seed.json');
