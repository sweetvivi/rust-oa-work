// 复测第一轮：环境基线 + 4 个 P1
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:12323/api';
const OUT = 'D:/workproject/rust_oa/test/ui-verify';
const PWD = (process.env.OA_TEST_PASS || '');
const ADMIN = { u: 'admin', p: (process.env.OA_TEST_PASS || '') };

async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const ct = res.headers.get('content-type') || '';
  let j = null, t = '';
  try { t = await res.text(); if (ct.includes('json')) j = JSON.parse(t); } catch { }
  return { s: res.status, j, t, ct };
}
const tok = (u) => {
  try { return fs.readFileSync(`${OUT}/.tok-${u}`, 'utf8').trim(); } catch { return ''; }
};
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);
const B = (r) => `${r.s} ${(r.j?.msg || r.t.slice(0, 40) || '').slice(0, 50)}`;

// ---------- 登录全部账号 ----------
const ACCTS = ['admin', 'mgr_tech', 'mgr_sales', 'wang_sales', 'zhou_sales', 'liu_pm', 'chen_support', 'hr_li'];
const login = {};
console.log('=== 0. 登录 ===');
for (const u of ACCTS) {
  const p = u === ADMIN.u ? ADMIN.p : PWD;
  const r = await call('/auth/login', null, 'POST', { username: u, password: p });
  const t = r.j?.data?.access_token;
  if (t) { fs.writeFileSync(`${OUT}/.tok-${u}`, t); login[u] = t; console.log(`  ${u.padEnd(13)} OK`); }
  else console.log(`  ${u.padEnd(13)} 失败 ${B(r)}`);
}
// demo_user 是否恢复
for (const u of ['demo_user', 'regress_role_test']) {
  const r = await call('/auth/login', null, 'POST', { username: u, password: PWD });
  const t = r.j?.data?.access_token;
  if (t) { fs.writeFileSync(`${OUT}/.tok-${u}`, t); login[u] = t; }
  console.log(`  ${u.padEnd(18)} ${t ? '可登录' : '登录失败 ' + B(r)}`);
}

const A = login['admin'];

// ---------- 1. 基线：账号与数据 ----------
console.log('\n=== 1. 用户列表 ===');
const users = await call('/users?page=1&page_size=100', A);
const ul = L(users);
console.log(`  用户数 ${ul.length}: ${ul.map((x) => x.id + ':' + x.username).join('  ')}`);
console.log(`  demo_user: ${ul.some((x) => x.username === 'demo_user') ? '✅ 已恢复' : '❌ 仍不存在'}`);
console.log(`  probe_check_1126: ${ul.some((x) => x.username === 'probe_check_1126') ? '仍存在' : '已清理'}`);
console.log(`  regress_role_test: ${ul.some((x) => x.username === 'regress_role_test') ? '仍存在' : '已不存在'}`);

console.log('\n=== 2. 测试数据是否还在（判断库是否又重置）===');
for (const [name, path, key] of [
  ['客户', '/customers?page=1&page_size=100', 'name'],
  ['工单', '/tickets?page=1&page_size=100', 'title'],
  ['项目', '/projects?page=1&page_size=100', 'name'],
  ['调休', '/leave?page=1&page_size=100', 'reason'],
]) {
  const r = await call(path, A);
  const arr = L(r);
  const mine = arr.filter((x) => String(x[key] || '').includes('回归') || String(x[key] || '').includes('测试'));
  console.log(`  ${name.padEnd(4)} 共 ${arr.length} 条，带标记 ${mine.length} 条`);
}

// ---------- 3. P1-1 客户更新越权 ----------
console.log('\n=== 3. P1-1 客户「更新」是否有数据范围校验 ===');
const wc = await call('/customers?page=1&page_size=100', login['wang_sales']);
const wangCust = L(wc)[0];
const zc = await call('/customers?page=1&page_size=100', login['zhou_sales']);
const zhouCust = L(zc)[0];
console.log(`  王小客户: ${wangCust ? '#' + wangCust.id + ' ' + wangCust.name : '（无）'}`);
console.log(`  周小客户: ${zhouCust ? '#' + zhouCust.id + ' ' + zhouCust.name : '（无）'}`);

if (wangCust) {
  // 原值快照
  const before = await call(`/customers/${wangCust.id}`, A);
  const bd = before.j?.data || {};
  const snap = { name: bd.name, owner_user_id: bd.owner_user_id, dept_id: bd.dept_id, status: bd.status, industry: bd.industry, level: bd.level, remark: bd.remark };

  // 周小尝试改王小的客户（payload 与已存值一致，避免真改坏）
  const r = await call(`/customers/${wangCust.id}`, login['zhou_sales'], 'PUT', {
    name: snap.name, status: snap.status, industry: snap.industry, level: snap.level,
  });
  console.log(`  周小改王小客户 → ${B(r)}   判定: ${r.s === 200 ? '❌ 仍无校验' : '✅ 已拦截'}`);

  // 管理员改总公司客户（跨部门）
  const all = await call('/customers?page=1&page_size=100', A);
  const adminCust = L(all).find((x) => x.dept_id === 1 || x.dept_id == null);
  if (adminCust) {
    const r2 = await call(`/customers/${adminCust.id}`, login['zhou_sales'], 'PUT', {
      name: adminCust.name, status: adminCust.status || 'potential',
    });
    console.log(`  周小改总公司客户 #${adminCust.id} → ${B(r2)}   判定: ${r2.s === 200 ? '❌ 仍无校验' : '✅ 已拦截'}`);
  }

  // ---------- 4. P1-2 部分更新是否清空归属 ----------
  console.log('\n=== 4. P1-2 只传 name 更新，归属是否被清空 ===');
  const owner = wangCust;
  const r3 = await call(`/customers/${owner.id}`, login['wang_sales'], 'PUT', { name: snap.name });
  const after = await call(`/customers/${owner.id}`, A);
  const ad = after.j?.data || {};
  console.log(`  更新 → ${B(r3)}`);
  console.log(`  更新前 owner=${snap.owner_user_id} dept=${snap.dept_id}`);
  console.log(`  更新后 owner=${ad.owner_user_id} dept=${ad.dept_id}`);
  const cleared = ad.owner_user_id == null || ad.dept_id == null;
  console.log(`  判定: ${cleared ? '❌ 仍会清空归属' : '✅ 已保留归属'}`);
  if (cleared && snap.owner_user_id) {
    const fix = await call(`/customers/${owner.id}`, A, 'PUT', {
      name: snap.name, status: snap.status, industry: snap.industry, level: snap.level,
      remark: snap.remark, owner_user_id: snap.owner_user_id, dept_id: snap.dept_id,
    });
    console.log(`  已尝试恢复归属 → ${B(fix)}`);
  }
}

// ---------- 5. P1-3 部门汇总 ----------
console.log('\n=== 5. P1-3 部门汇总统计 ===');
for (const k of ['2026-11-26', '2026-11', '2026-W48', '2026']) {
  const r = await call(`/summaries/dept-overview?period_key=${k}`, A);
  if (!Array.isArray(r.j?.data)) { console.log(`  ${k}: ${B(r)}`); continue; }
  const rows = r.j.data.map((x) => `${x.dept_name || x.dept_id}:应${x.member_count}/已${x.submitted_count}/明${x.item_count}`);
  console.log(`  ${k.padEnd(12)} ${rows.join('  ') || '（空）'}`);
}
// 对照：当日实际提交
const daily = await call('/daily?page=1&page_size=100', A);
const todayRows = L(daily).filter((x) => x.report_date === '2026-11-26');
console.log(`  对照：2026-11-26 实际日报 ${todayRows.length} 条（${todayRows.map((x) => x.real_name).join(',')}）`);

// ---------- 6. P1-4 role.read ----------
console.log('\n=== 6. P1-4 用户管理依赖 role.read ===');
for (const u of ['hr_li', 'mgr_tech', 'mgr_sales']) {
  const me = await call('/auth/me', login[u]);
  const perms = me.j?.data?.permissions || [];
  const r = await call('/roles', login[u]);
  console.log(`  ${u.padEnd(11)} role.read=${perms.includes('role.read') ? '有' : '无'}  GET /roles → ${r.s} ${(r.j?.msg || '').slice(0, 30)}`);
}

// ---------- 7. 改密仍可用 ----------
console.log('\n=== 7. 改密接口仍在 ===');
const cp = await call('/auth/password', login['wang_sales'], 'PUT', {});
console.log(`  PUT /auth/password 空 body → ${cp.s}（422=存在）`);
