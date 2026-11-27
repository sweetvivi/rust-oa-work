// 复测第三轮：客户越权 / 部分更新（用列表数据，避免 422 误判）
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const OUT = 'D:/workproject/rust_oa/test/ui-verify';
const tok = (u) => fs.readFileSync(`${OUT}/.tok-${u}`, 'utf8').trim();

async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);
const B = (r) => `${r.s} ${(r.j?.msg || '').slice(0, 44)}`;
const ok = (c) => (c ? '✅' : '❌');

const A = tok('admin'), Z = tok('zhou_sales'), W = tok('wang_sales');

const list = L(await call('/customers?page=1&page_size=100', A));
const c = list[0];
console.log('=== 目标客户（来自列表）===');
console.log(`  #${c.id} ${c.name}  owner=${c.owner_user_id}(${c.owner_name})  dept=${c.dept_id}(${c.dept_name}) status=${c.status} industry=${c.industry} level=${c.level}`);
const full = { name: c.name, industry: c.industry, level: c.level, status: c.status, remark: c.remark };

// ---------- P1-1 跨人更新 ----------
console.log('\n=== P1-1 销售改管理员名下客户 ===');
const r1 = await call(`/customers/${c.id}`, Z, 'PUT', full);
console.log(`  周小 PUT → ${B(r1)}   ${ok(r1.s !== 200)}  ${r1.s !== 200 ? '已拦截' : '仍无校验'}`);

// 跨部门：陈支持（技术支持部）也试一次
const r1b = await call(`/customers/${c.id}`, tok('chen_support'), 'PUT', full);
console.log(`  陈支持 PUT → ${B(r1b)}   ${ok(r1b.s !== 200)}`);

// ---------- P1-2 部分更新 ----------
console.log('\n=== P1-2 只传 name（管理员操作，看归属是否保留）===');
const r2 = await call(`/customers/${c.id}`, A, 'PUT', { name: c.name });
console.log(`  PUT {name} → ${B(r2)}`);
const after = L(await call('/customers?page=1&page_size=100', A)).find((x) => x.id === c.id);
console.log(`  前: owner=${c.owner_user_id} dept=${c.dept_id}`);
console.log(`  后: owner=${after?.owner_user_id} dept=${after?.dept_id}`);
const cleared = after && (after.owner_user_id == null || after.dept_id == null);
console.log(`  ${ok(!cleared)} ${cleared ? '仍会清空归属' : '归属已保留'}`);
if (cleared) {
  const fix = await call(`/customers/${c.id}`, A, 'PUT', { ...full, owner_user_id: c.owner_user_id, dept_id: c.dept_id });
  const chk = L(await call('/customers?page=1&page_size=100', A)).find((x) => x.id === c.id);
  console.log(`  恢复 → ${B(fix)}  现在 owner=${chk?.owner_user_id} dept=${chk?.dept_id}`);
}

// ---------- 补充：销售能否按 id 读到别人的客户 ----------
console.log('\n=== 横向读取：销售按 id 读管理员客户 ===');
for (const u of ['zhou_sales', 'wang_sales', 'chen_support']) {
  const r = await call(`/customers/${c.id}`, tok(u));
  console.log(`  ${u.padEnd(13)} GET /customers/${c.id} → ${B(r)}`);
}

// ---------- 客户可见范围复核 ----------
console.log('\n=== 各角色客户可见条数 ===');
for (const u of ['admin', 'mgr_sales', 'wang_sales', 'zhou_sales', 'mgr_tech', 'hr_li']) {
  const r = await call('/customers?page=1&page_size=100', tok(u));
  console.log(`  ${u.padEnd(13)} ${r.s} ${L(r).length} 条`);
}
