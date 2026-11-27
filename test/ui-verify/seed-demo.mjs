// 造少量测试数据，用于观察表格在有内容时的真实 UI（客户 / 项目 / 工单）。
// 仅用于本地 UI 检查，数据写到本地 SQLite。
const BASE = 'http://localhost:12323/api';

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (json.code !== 0 && json.code !== undefined) {
    throw new Error(`${method} ${path} -> ${JSON.stringify(json).slice(0, 200)}`);
  }
  return json.data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const login = await call('/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'please_change_me_before_first_login' },
  });
  const token = login.access_token;
  console.log('登录成功, 用户:', login.user?.real_name || login.user?.username);

  const depts = await call('/depts', { token });
  console.log('部门:', depts.map((d) => `${d.id}:${d.name}`).join(', '));
  const target = depts.find((d) => d.name.includes('技术')) || depts[0];

  // 客户：覆盖不同级别与状态，检验标签配色
  const customers = [
    { name: '杭州云栈科技有限公司', industry: '软件服务', level: 'A', region: '杭州', status: 'signed', remark: '年度框架客户，主要采购 AI 通道' },
    { name: '上海潮汐数字营销', industry: '广告营销', level: 'B', region: '上海', status: 'following', remark: '正在比价中，关注倍率与稳定性' },
    { name: '深圳前海智算中心', industry: '算力服务', level: 'A', region: '深圳', status: 'signed', remark: '大额预充值客户' },
    { name: '北京长风文化传媒', industry: '内容制作', level: 'C', region: '北京', status: 'potential', remark: '展会线索，尚未接触' },
    { name: '成都星河网络工作室', industry: '游戏', level: 'D', region: '成都', status: 'lost', remark: '价格不匹配，已流失' },
  ];
  for (const c of customers) {
    await call('/customers', { method: 'POST', token, body: c });
  }
  console.log('客户已创建:', customers.length);

  // 项目：覆盖不同状态与进度
  const projects = [
    { name: '官网改版与内容中台对接', status: 'in_progress', progress: 65, budget: 180000, remark: '含 SEO 与多语言' },
    { name: 'AI 渠道结算系统二期', status: 'in_progress', progress: 30, budget: 240000, remark: '对接财务对账' },
    { name: '客户数据治理专项', status: 'planning', progress: 0, budget: 95000 },
    { name: '旧工单系统迁移', status: 'done', progress: 100, budget: 60000, remark: '已完成验收' },
  ];
  for (const p of projects) {
    await call('/projects', { method: 'POST', token, body: p });
  }
  console.log('项目已创建:', projects.length);

  // 工单：覆盖优先级与状态
  const tickets = [
    { title: '客户管理列表筛选条件失效，选择「已签约」后仍返回全部数据', priority: 'high', target_dept_id: target.id, description: '在客户列表选择状态筛选无效果，刷新后恢复。' },
    { title: '希望导出销售报表时支持自定义列顺序', priority: 'normal', target_dept_id: target.id, description: '现在导出的 CSV 列顺序固定。' },
    { title: '高峰期渠道探测超时，需要调整探测间隔', priority: 'urgent', target_dept_id: target.id, description: '晚 8 点后探测大量超时，怀疑并发过高。' },
    { title: '用户头像上传后显示为空白', priority: 'low', target_dept_id: target.id },
  ];
  let created = 0;
  for (const t of tickets) {
    try {
      await call('/tickets', { method: 'POST', token, body: t });
      created += 1;
    } catch (e) {
      console.warn('工单创建失败:', t.title.slice(0, 12), String(e).slice(0, 120));
    }
  }
  console.log('工单已创建:', created);
  await sleep(300);
}

main().catch((e) => { console.error('造数失败:', e); process.exit(1); });
