// 造平台/供应商测试数据，用于检查平台消耗页有数据时的表格表现
const BASE = 'http://localhost:12323/api';

async function main() {
  const login = await (await fetch(BASE + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'please_change_me_before_first_login' }),
  })).json();
  if (login.code !== 0) throw new Error('登录失败');
  const token = login.data.access_token;
  const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };

  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);

  // 平台：查看现有
  const cur = await (await fetch(BASE + '/ai/desk/platforms', { headers: H })).json();
  const existing = cur.data?.items || [];
  console.log('现有平台数:', existing.length, '协议样本:', [...new Set(existing.map(x => x.protocol))]);

  const platforms = [
    {
      id: 9001, name: '一泓聚合网关', base_url: 'https://api.yihong-demo.com', protocol: 'newapi-yihong',
      username: 'ops', password: '', access_token: '', refresh_token: '', auth_user_id: '1',
      use_proxy: false, channels: [], keys: [], groups: [], group_rules: [],
      synced_at: now, updated_at: now,
    },
    {
      id: 9002, name: 'New API 主站', base_url: 'https://api.newapi-demo.com', protocol: 'newapi',
      username: 'admin', password: '', access_token: '', refresh_token: '', auth_user_id: '1',
      use_proxy: false, channels: [], keys: [], groups: [], group_rules: [],
      synced_at: now, updated_at: now,
    },
    {
      id: 9003, name: 'Sub2API 备用线路', base_url: 'https://sub2api-demo.com', protocol: 'su2api',
      username: 'root', password: '', access_token: '', refresh_token: '', auth_user_id: '1',
      use_proxy: true, channels: [], keys: [], groups: [], group_rules: [],
      synced_at: now, updated_at: now,
    },
  ];

  const merged = [...existing.filter(x => ![9001, 9002, 9003].includes(x.id)), ...platforms];
  const putP = await (await fetch(BASE + '/ai/desk/platforms', {
    method: 'PUT', headers: H, body: JSON.stringify({ items: merged }),
  })).json();
  console.log('平台写入:', putP.code === 0 ? 'OK, 共 ' + merged.length : JSON.stringify(putP).slice(0, 150));

  // 供应商
  const curS = await (await fetch(BASE + '/ai/desk/suppliers', { headers: H })).json();
  const existingS = curS.data?.items || [];
  console.log('现有供应商数:', existingS.length);

  const mkSupplier = (id, name, protocol, balance, used) => ({
    id, name, balance, balance_text: null, today_used: used, today_used_on: now.slice(0, 10),
    base_url: `https://${name.toLowerCase().replace(/[^a-z0-9]/g, '')}-demo.com`,
    platform: protocol, username: 'acc', password: '', access_token: '', refresh_token: '', auth_user_id: '1',
    contacts: [], contacts_remark: '', rebate_username: '', rebate_password: '',
    channels: [], updated_at: now,
  });

  const suppliers = [
    mkSupplier(9101, 'CloudRiver 直连', 'newapi', 1280.5, 42.8),
    mkSupplier(9102, 'TokenHub 分销', 'newapi-yihong', 860, 15.2),
    mkSupplier(9103, 'RelayLine 中转', 'su2api', 320.75, 8.6),
  ];

  const mergedS = [...existingS.filter(x => ![9101, 9102, 9103].includes(x.id)), ...suppliers];
  const putS = await (await fetch(BASE + '/ai/desk/suppliers', {
    method: 'PUT', headers: H, body: JSON.stringify({ items: mergedS }),
  })).json();
  console.log('供应商写入:', putS.code === 0 ? 'OK, 共 ' + mergedS.length : JSON.stringify(putS).slice(0, 150));
}

main().catch((e) => { console.error(e); process.exit(1); });
