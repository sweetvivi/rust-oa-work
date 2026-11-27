// 补造工单测试数据（优先级枚举为 P0/P1/P2/P3）。
const BASE = 'http://localhost:12323/api';

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (json.code !== 0 && json.code !== undefined) throw new Error(`${method} ${path} -> ${JSON.stringify(json).slice(0, 160)}`);
  return json.data;
}

const tickets = [
  { title: '客户管理列表筛选条件失效，选择「已签约」后仍返回全部数据', priority: 'P1', target_dept_id: 2, description: '在客户列表选择状态筛选无效果，刷新后恢复。\n复现步骤：进入客户管理 → 状态选「已签约」→ 列表未过滤。' },
  { title: '希望导出销售报表时支持自定义列顺序', priority: 'P2', target_dept_id: 2, description: '现在导出的 CSV 列顺序固定，财务希望把利润放在销售额后面。' },
  { title: '高峰期渠道探测超时，需要调整探测间隔', priority: 'P0', target_dept_id: 4, description: '晚 8 点后探测大量超时，怀疑并发过高，影响渠道可用率统计。' },
  { title: '用户头像上传后显示为空白', priority: 'P3', target_dept_id: 2 },
  { title: '日报页在手机上看日历格子过高，一屏只能看到两天', priority: 'P2', target_dept_id: 5, description: '移动端日历高度需要压缩。' },
];

async function main() {
  const login = await call('/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'please_change_me_before_first_login' },
  });
  const token = login.access_token;
  let ok = 0;
  for (const t of tickets) {
    try {
      await call('/tickets', { method: 'POST', token, body: t });
      ok += 1;
    } catch (e) {
      console.warn('失败:', t.title.slice(0, 14), String(e).slice(0, 120));
    }
  }
  console.log('工单创建:', ok, '/', tickets.length);
}

main().catch((e) => { console.error(e); process.exit(1); });
