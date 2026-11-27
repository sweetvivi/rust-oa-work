// 复测第二轮：P1-1 越权、P1-2 清空归属、P1-3 汇总周期（因果验证）
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:12323/api';
const OUT = 'D:/workproject/rust_oa/test/ui-verify';
const tok = (u) => fs.readFileSync(`${OUT}/.tok-${u}`, 'utf8').trim();

async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const B = (r) => `${r.s} ${(r.j?.msg || '').slice(0, 40)}`;
const D = (r) => r.j?.data || {};
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);
const ok = (c) => (c ? '✅' : '❌');

const A = tok('admin');
const Z = tok('zhou_sales');
const W = tok('wang_sales');

// ---------- P1-1 跨人更新 ----------
console.log('=== P1-1 客户更新是否做数据范围校验 ===');
const admin = await call('/customers/1', A);
const ad = D(admin);
console.log(`  目标客户 #1 owner_user_id=${ad.owner_user_id} dept_id=${ad.dept_id} name=${ad.name}`);

const r1 = await call('/customers/1', Z, 'PUT', { name: ad.name, status: ad.status, industry: ad.industry, level: ad.level });
console.log(`  周小（销售）改管理员客户 → ${B(r1)}   ${ok(r1.s !== 200)}`);
const after1 = D(await call('/customers/1', A));
console.log(`  数据是否被改动: name=${after1.name} owner=${after1.owner_user_id} dept=${after1.dept_id}`);

// ---------- P1-2 部分更新清空归属 ----------
console.log('\n=== P1-2 只传 name 更新，归属是否保留 ===');
const before = D(await call('/customers/1', A));
const r2 = await call('/customers/1', A, 'PUT', { name: before.name });
const after = D(await call('/customers/1', A));
console.log(`  更新 → ${B(r2)}`);
console.log(`  前: owner=${before.owner_user_id} dept=${before.dept_id}`);
console.log(`  后: owner=${after.owner_user_id} dept=${after.dept_id}`);
const cleared = after.owner_user_id == null || after.dept_id == null;
console.log(`  ${ok(!cleared)} ${cleared ? '仍会清空归属' : '归属已保留'}`);
if (cleared) {
  const fix = await call('/customers/1', A, 'PUT', {
    name: before.name, status: before.status, industry: before.industry, level: before.level,
    remark: before.remark, owner_user_id: before.owner_user_id, dept_id: before.dept_id,
  });
  const chk = D(await call('/customers/1', A));
  console.log(`  恢复 → ${B(fix)}  现在 owner=${chk.owner_user_id} dept=${chk.dept_id}`);
}

// ---------- P1-3 汇总周期因果验证 ----------
console.log('\n=== P1-3 部门汇总：用「新增一条日报」验证周期是否生效 ===');
const beforeRows = {};
for (const k of ['2026-11-26', '2026-11-25']) {
  const r = await call(`/summaries/dept-overview?period_key=${k}`, A);
  beforeRows[k] = (r.j?.data || []).map((x) => `${x.dept_name}:${x.submitted_count}/${x.item_count}`).join(' ');
  console.log(`  变更前 ${k} → ${beforeRows[k]}`);
}

// 让刘经理提交今天（11-26）的日报
const liu = tok('liu_pm');
const submit = await call('/daily', liu, 'POST', {
  report_date: '2026-11-26',
  items: [{ item_type: 'general', content: '[复测]验证汇总周期是否生效' }],
});
console.log(`  刘经理提交 11-26 日报 → ${B(submit)}  report_id=${D(submit).id ?? '-'}`);

for (const k of ['2026-11-26', '2026-11-25']) {
  const r = await call(`/summaries/dept-overview?period_key=${k}`, A);
  const now = (r.j?.data || []).map((x) => `${x.dept_name}:${x.submitted_count}/${x.item_count}`).join(' ');
  const changed = now !== beforeRows[k];
  console.log(`  变更后 ${k} → ${now}   ${changed ? '（有变化）' : '（无变化）'}`);
  if (k === '2026-11-26') console.log(`    ${ok(changed)} ${changed ? '周期过滤生效' : '周期过滤未生效（新增日报后数字不变）'}`);
  if (k === '2026-11-25') console.log(`    历史日不应变化: ${ok(!changed)}`);
}

// 明细对照
const dr = await call('/summaries/detail-rows?period_type=daily&period_key=2026-11-26&dept_id=5', A);
const drRows = dr.j?.data || [];
console.log(`  明细接口 detail-rows(11-26, 项目办) → ${drRows.length} 行: ${drRows.map((x) => x.real_name + '/' + (x.label || '')).slice(0, 5).join(',')}`);

// ---------- P3-3 /daily/dept 是否支持 dept_id ----------
console.log('\n=== P3-3 /daily/dept 是否按 dept_id 过滤 ===');
for (const d of [1, 2, 5]) {
  const r = await call(`/daily/dept?report_date=2026-11-26&dept_id=${d}`, A);
  const data = D(r);
  const names = (data.members || []).map((m) => m.real_name).join(',');
  console.log(`  dept_id=${d} → scope=${data.scope_dept_name || data.scope_dept_id} 成员: ${names}`);
}

// ---------- 清理：删掉刚提交的日报明细（接口可能不支持） ----------
console.log('\n=== 清理 ===');
if (D(submit).id) {
  const del = await call(`/daily/${D(submit).id}`, A, 'DELETE');
  console.log(`  DELETE /daily/${D(submit).id} → ${B(del)}（405=不支持，需手工清）`);
}
