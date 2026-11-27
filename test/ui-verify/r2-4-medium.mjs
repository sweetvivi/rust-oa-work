// 复测第四轮：中低优先级问题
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
const B = (r) => `${r.s} ${(r.j?.msg || '').slice(0, 50)}`;
const L = (r) => (r.j?.data?.items ?? r.j?.data ?? []);
const A = tok('admin');

// ---------- P2-1 软删除后同名重建 ----------
console.log('=== P2-1 软删除用户能否用同名重建 ===');
const TMP = 'r2_tmp_' + Math.floor(Math.random() * 9000 + 1000);
const mk = await call('/users', A, 'POST', {
  username: TMP, real_name: '复测临时', password: (process.env.OA_TEST_PASS || ''), primary_dept_id: 2, dept_ids: [2],
});
console.log(`  建 ${TMP} → ${B(mk)} id=${mk.j?.data?.id ?? '-'}`);
const uid = mk.j?.data?.id;
if (uid) {
  const del = await call(`/users/${uid}`, A, 'DELETE');
  console.log(`  删除 → ${B(del)}`);
  const again = await call('/users', A, 'POST', {
    username: TMP, real_name: '复测临时2', password: (process.env.OA_TEST_PASS || ''), primary_dept_id: 2, dept_ids: [2],
  });
  console.log(`  同名重建 → ${B(again)}   ${again.s === 200 ? '✅ 已支持' : again.s >= 500 ? '❌ 仍是 5xx' : '⚠ 返回 ' + again.s}`);
  // 若重建成功，清理
  const nid = again.j?.data?.id;
  if (nid) await call(`/users/${nid}`, A, 'DELETE');
}

// ---------- P2-3 日报重复提交是否覆盖 ----------
console.log('\n=== P2-3 同日重复提交日报 ===');
const liu = tok('liu_pm');
const list = L(await call('/daily?page=1&page_size=100', liu));
const mine = list.find((x) => x.report_date === '2026-11-26');
console.log(`  当前 11-26 日报 id=${mine?.id} 明细数=${mine?.item_count ?? '?'}`);
const before = mine ? L(await call(`/daily/${mine.id}/items`, liu)) : [];
console.log(`  提交前明细: ${before.map((x) => x.content).join(' | ') || '（空）'}`);
const r = await call('/daily', liu, 'POST', {
  report_date: '2026-11-26',
  items: [{ item_type: 'general', content: '[复测]第二次提交A' }, { item_type: 'general', content: '[复测]第二次提交B' }],
});
console.log(`  再次提交 → ${B(r)} report_id=${r.j?.data?.id}`);
const afterList = L(await call('/daily?page=1&page_size=100', liu));
const afterMine = afterList.find((x) => x.report_date === '2026-11-26');
const afterItems = afterMine ? L(await call(`/daily/${afterMine.id}/items`, liu)) : [];
console.log(`  提交后明细: ${afterItems.map((x) => x.content).join(' | ')}`);
const replaced = before.length > 0 && !afterItems.some((x) => before.some((b) => b.content === x.content));
console.log(`  ${replaced ? '❌ 仍是整条覆盖（原内容丢失）' : '✅ 已改为追加或保留历史'}`);

// ---------- P2-4 重置密码是否解除锁定 ----------
console.log('\n=== P2-4 账号锁定后重置密码能否立即登录 ===');
const T2 = 'r2_lock_' + Math.floor(Math.random() * 9000 + 1000);
const mk2 = await call('/users', A, 'POST', {
  username: T2, real_name: '锁定测试', password: (process.env.OA_TEST_PASS || ''), primary_dept_id: 2, dept_ids: [2],
});
const uid2 = mk2.j?.data?.id;
if (uid2) {
  for (let i = 0; i < 6; i++) {
    const r2 = await call('/auth/login', null, 'POST', { username: T2, password: 'wrong_pass' });
    if (i === 5) console.log(`  第 6 次错误密码 → ${B(r2)}`);
  }
  const chk = await call('/auth/login', null, 'POST', { username: T2, password: (process.env.OA_TEST_PASS || '') });
  console.log(`  锁定后用正确密码 → ${B(chk)}  ${chk.s === 200 ? '（未锁定）' : '（已锁定）'}`);
  // 管理员重置密码
  const reset = await call(`/users/${uid2}`, A, 'PUT', {
    real_name: '锁定测试', primary_dept_id: 2, dept_ids: [2], password: 'NewPass@123',
  });
  console.log(`  管理员重置密码 → ${B(reset)}`);
  const chk2 = await call('/auth/login', null, 'POST', { username: T2, password: 'NewPass@123' });
  console.log(`  重置后登录 → ${B(chk2)}  ${chk2.s === 200 ? '✅ 已解除锁定' : '❌ 仍被锁定'}`);
  await call(`/users/${uid2}`, A, 'DELETE');
}

// ---------- P3-4 opportunities in_public_pool ----------
console.log('\n=== P3-4 商机 PUT 传 in_public_pool 是否生效 ===');
const W = tok('wang_sales');
const opps = L(await call('/opportunities?page=1&page_size=50', W));
console.log(`  王小可见商机 ${opps.length} 条`);
if (opps.length) {
  const o = opps[0];
  const r = await call(`/opportunities/${o.id}`, W, 'PUT', {
    title: o.title, customer_id: o.customer_id, stage: o.stage, amount: o.amount, in_public_pool: true,
  });
  console.log(`  PUT {in_public_pool:true} → ${B(r)}`);
  const pool = L(await call('/opportunities/pool', W));
  console.log(`  ${pool.some((x) => x.id === o.id) ? '✅ 已进公海（字段生效）' : '⚠ 仍未进公海（字段被忽略，需走 release）'}`);
  if (!pool.some((x) => x.id === o.id)) {
    const rel = await call(`/opportunities/${o.id}/release`, W, 'POST', {});
    console.log(`  改用 release → ${B(rel)}`);
    const pool2 = L(await call('/opportunities/pool', W));
    console.log(`  公海现在 ${pool2.length} 条`);
  }
} else {
  console.log('  无商机可测');
}

// ---------- P3-5 调休能否删除 ----------
console.log('\n=== P3-5 DELETE /leave/{id} ===');
const leaves = L(await call('/leave?page=1&page_size=20', A));
console.log(`  调休记录 ${leaves.length} 条: ${leaves.map((x) => '#' + x.id + ':' + x.status).join(' ')}`);
if (leaves.length) {
  const d = await call(`/leave/${leaves[0].id}`, A, 'DELETE');
  console.log(`  DELETE → ${B(d)}  ${d.s === 405 ? '❌ 仍不支持' : '✅ 已支持'}`);
}
