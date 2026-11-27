import fs from 'node:fs';
const BASE = 'http://127.0.0.1:12323/api';
const accts = ['admin','mgr_tech','mgr_sales','wang_sales','zhou_sales','liu_pm','chen_support','demo_user','hr_li'];
const tok = (u) => fs.readFileSync(`D:/workproject/rust_oa/test/ui-verify/.tok-${u}`, 'utf8').trim();

async function get(path, token) {
  const res = await fetch(BASE + path, { headers: { Authorization: 'Bearer ' + token } });
  let j = null; try { j = await res.json(); } catch {}
  return { s: res.status, j };
}
const cnt = (j) => {
  if (!j) return '-';
  if (j.code !== 0) return 'ERR:' + (j.message || '').slice(0, 18);
  const d = j.data;
  if (Array.isArray(d)) return String(d.length);
  if (d && typeof d === 'object') {
    if ('total' in d) return String(d.total);
    if ('items' in d) return String(d.items?.length);
    return Object.keys(d).length + 'k';
  }
  return '-';
};
const names = (j, key = 'name') => {
  if (j?.code !== 0) return '';
  const d = j.data;
  const arr = Array.isArray(d) ? d : (d?.items || []);
  return arr.slice(0, 8).map((x) => x[key] ?? x.real_name ?? x.title ?? x.id).join(',');
};

const EPs = ['/users?page=1&page_size=200','/depts','/tickets?page=1&page_size=200','/customers?page=1&page_size=200',
  '/projects?page=1&page_size=200','/sales/orders','/roles','/roles/permissions','/settings/timezone',
  '/settings/notify-sounds','/announcements','/notifications?page=1&page_size=20'];

const R = {};
for (const u of accts) {
  R[u] = {};
  for (const ep of EPs) {
    const r = await get(ep, tok(u));
    R[u][ep] = { s: r.s, c: cnt(r.j), n: names(r.j) };
  }
}
// 打印矩阵
const hdr = ['账号', ...EPs.map((e) => e.split('?')[0])];
console.log(hdr.join('\t'));
for (const u of accts) {
  console.log([u, ...EPs.map((e) => R[u][e].s + '/' + R[u][e].c)].join('\t'));
}
fs.writeFileSync('D:/workproject/rust_oa/test/ui-verify/.perm.json', JSON.stringify(R, null, 1));
console.log('\n=== 各账号看到的用户名单 ===');
for (const u of accts) console.log(u.padEnd(12), '|', R[u]['/users?page=1&page_size=200'].n || '(无权/空)');
console.log('\n=== 各账号看到的客户名单 ===');
for (const u of accts) console.log(u.padEnd(12), '|', R[u]['/customers?page=1&page_size=200'].n || '(无权/空)');
