// 全面回归 Step5a：写接口越权探测（全部用「同值/无效值」，不实际改变线上数据）
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();
async function call(path, token, method = 'GET', body) {
  const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await res.json(); } catch { }
  return { s: res.status, j };
}
const brief = (r) => `${r.s} ${(r.j?.msg || '').slice(0, 26)}`;

const tz = (await call('/settings/timezone', tok('admin'))).j?.data?.timezone;
const sounds = (await call('/settings/notify-sounds', tok('admin'))).j?.data;
const agent = (await call('/settings/system-agent', tok('admin'))).j?.data;

console.log('=== A. 全局设置：非管理员写 ===');
const NONADMIN = ['mgr_tech', 'wang_sales', 'hr_li', 'liu_pm'];
for (const u of NONADMIN) {
  const a = await call('/settings/timezone', tok(u), 'PUT', { timezone: tz });
  const b = await call('/settings/notify-sounds', tok(u), 'PUT', sounds || {});
  const c = await call('/settings/system-agent', tok(u), 'PUT', agent?.current || { username: agent?.current?.username });
  console.log(`  ${u.padEnd(12)} timezone ${brief(a).padEnd(28)} sounds ${brief(b).padEnd(28)} agent ${brief(c)}`);
}

console.log('\n=== B. 组织 / 角色 / 用户写 ===');
const deptCode = (await call('/depts', tok('admin'))).j?.data?.[0]?.code;
const role0 = (await call('/roles', tok('admin'))).j?.data?.[0];
for (const u of ['mgr_tech', 'hr_li', 'demo_user']) {
  const d = await call('/depts', tok(u), 'POST', { code: deptCode, name: '探测', parent_id: 0, status: 1 });
  const p = await call('/positions', tok(u), 'POST', { code: deptCode, name: '探测职位', status: 1 });
  const rp = await call(`/roles/${role0?.id || 1}/permissions`, tok(u), 'POST', { permission_ids: [] });
  const rs = await call(`/roles/${role0?.id || 1}/data-scope`, tok(u), 'PUT', { data_scope: 'all', dept_ids: [] });
  const uu = await call('/users/7', tok(u), 'PUT', { real_name: '赵普通', primary_dept_id: 2, dept_ids: [2] });
  const ud = await call('/users/7', tok(u), 'DELETE');
  console.log(`  ${u.padEnd(12)} 建部门 ${brief(d).padEnd(24)} 建职位 ${brief(p).padEnd(24)} 改角色权限 ${brief(rp)}`);
  console.log(`  ${''.padEnd(12)} 改数据范围 ${brief(rs).padEnd(22)} 改用户 ${brief(uu).padEnd(24)} 删用户 ${brief(ud)}`);
}

console.log('\n=== C. 公告写 ===');
for (const u of ['mgr_tech', 'hr_li', 'demo_user']) {
  const r = await call('/announcements', tok(u), 'POST', { title: 'x'.repeat(400), content: 'x' });
  const ed = await call('/announcements/16', tok(u), 'PUT', { title: 'x'.repeat(400), content: 'x' });
  const del = await call('/announcements/16', tok(u), 'DELETE');
  console.log(`  ${u.padEnd(12)} 发 ${brief(r).padEnd(26)} 改 ${brief(ed).padEnd(26)} 删 ${brief(del)}`);
}

console.log('\n=== D. 审批：非受理人操作别人的任务 ===');
const adminTasks = await call('/approvals/tasks?status=all', tok('mgr_sales'));
const anyTask = Array.isArray(adminTasks.j?.data) ? adminTasks.j.data[0] : null;
console.log('  mgr_sales 待办数 =', Array.isArray(adminTasks.j?.data) ? adminTasks.j.data.length : '?');
for (const u of ['mgr_tech', 'demo_user']) {
  const r = await call(`/approvals/tasks/${anyTask?.id || 13}/act`, tok(u), 'POST', { action: 'approve', comment: 'x' });
  console.log(`  ${u.padEnd(12)} 操作 task#${anyTask?.id || 13} → ${brief(r)}`);
}

console.log('\n=== E. 工单：非目标部门参与 ===');
for (const u of ['liu_pm', 'demo_user']) {
  const r = await call('/tickets/1/join', tok(u), 'POST', {});
  const pr = await call('/tickets/1/progress', tok(u), 'POST', { label: '探测', content: 'x' });
  console.log(`  ${u.padEnd(12)} join → ${brief(r).padEnd(30)} progress → ${brief(pr)}`);
}
