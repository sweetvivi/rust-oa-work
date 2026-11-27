/**
 * 前端预览用 mock 数据 —— 仅供 test/ui-mock 预览环境使用
 * 不参与业务构建，不修改任何业务代码。
 */

const NOW = '2026-11-24 10:20:00';
const today = '2026-11-24';

const ALL_PERMS = [
  'user.read', 'user.write', 'user.delete',
  'dept.read', 'dept.write', 'position.read', 'position.write',
  'role.read', 'role.write',
  'customer.read', 'customer.write', 'customer.delete',
  'ticket.read', 'ticket.write', 'ticket.assign',
  'project.read', 'project.write', 'project.update_progress',
  'project.report.read', 'project.report.write',
  'sales.order.read', 'sales.order.write', 'sales.report.view',
  'ai_channel.read', 'ai_channel.test', 'ai_channel.sensitive_write',
];

const AUTH_USER = {
  user_id: 1,
  username: 'admin',
  real_name: '张明远',
  primary_dept_id: 1,
  dept_ids: [1, 2, 3, 4, 5],
  position_ids: [5],
  role_codes: ['admin'],
  permissions: ALL_PERMS,
  data_scope: 'all',
  custom_scope_dept_ids: [],
  scope_dept_ids: [1, 2, 3, 4, 5],
  is_super: true,
};

const tokenPair = () => ({
  access_token: 'mock-access-token',
  refresh_token: 'mock-refresh-token',
  access_expires_in: 7200,
  refresh_expires_in: 2592000,
  user: AUTH_USER,
});

const paged = (items, page = 1, page_size = 20) => ({
  items, total: items.length, page, page_size,
});

/* ---------------- 渠道 ---------------- */
const CHANNEL_NAMES = [
  ['OpenAI 官方直连', 'openai', 'official', 1, 'online'],
  ['Claude 代理一号', 'anthropic', 'proxy', 1, 'online'],
  ['Gemini 中转池', 'gemini', 'proxy', 1, 'trial'],
  ['Azure OpenAI 华东', 'azure', 'official', 0, 'paused'],
  ['自研自建网关', 'custom', 'self_built', 2, 'online'],
  ['测试备用线路', 'custom', 'test', 3, 'draft'],
];
const CHANNELS = CHANNEL_NAMES.map((c, i) => ({
  id: i + 1,
  name: c[0], type: c[1], category: c[2], status: c[3],
  ops_status: c[4],
  base_url: i === 0 ? 'https://api.openai.com' : `https://ch${i + 1}.example-proxy.com/v1`,
  group_tag: ['主力', '备用', '测试'][i % 3],
  priority: 10 - i, weight: 100 - i * 10,
  rate_multiplier: [1, 0.97, 0.95, 1.02, 0.9, 1][i],
  test_model: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro', '', 'custom-v1', ''][i] || null,
  test_time: i < 4 ? NOW : null,
  response_time_ms: [820, 1240, 1560, 0, 980, 0][i],
  balance: [12580.5, 8340.0, 2100.75, 0, 5670, 500][i],
  balance_updated_at: i < 5 ? NOW : null,
  fail_count: [0, 1, 3, 12, 0, 0][i],
  owner_user_id: 1,
  owner_name: '张明远',
  contact_name: '王经理',
  contact_phone: '138****6621',
  contact_email: `ops${i + 1}@example.com`,
  contact_wechat: `channel_ops_${i + 1}`,
  remark: i === 3 ? '上游 instability，已暂停自动探测' : null,
  created_at: '2026-09-12 09:30:00',
  updated_at: NOW,
  models: JSON.stringify(['gpt-4o', 'gpt-4o-mini']),
  ops_note: null, ops_updated_at: null, online_at: i < 3 ? '2026-10-08 10:00:00' : null,
  tests_24h: [128, 64, 32, 0, 45, 0][i],
  success_24h: [127, 62, 28, 0, 45, 0][i],
  supplier_id: (i % 2) + 1,
  supplier_name: i % 2 === 0 ? '云启科技' : '星辰数据',
  model_count: 2, model_total: 3,
}));

const OPS_CHANNELS = CHANNELS.map((c) => ({
  id: c.id, name: c.name, supplier_name: c.supplier_name, type: c.type,
  category: c.category, status: c.status, group_tag: c.group_tag,
  rate_multiplier: c.rate_multiplier, models: JSON.parse(c.models),
  response_time_ms: c.response_time_ms, test_time: c.test_time,
  fail_count: c.fail_count, owner_name: c.owner_name,
  contact_name: c.contact_name, contact_phone: c.contact_phone,
  contact_email: c.contact_email, contact_wechat: c.contact_wechat,
  ops_note: c.ops_note, online_at: c.online_at,
  tests_24h: c.tests_24h, success_24h: c.success_24h,
}));

const CHANNEL_MODELS = [
  { id: 1, channel_id: 1, model_name: 'gpt-4o', upstream_model: 'gpt-4o-2024-11-20', model_ratio: 2.5, completion_ratio: 2.5, status: 1, sort: 1, remark: '主力模型', test_time: NOW, test_success: 1, latency_ms: 820, test_error: null },
  { id: 2, channel_id: 1, model_name: 'gpt-4o-mini', upstream_model: 'gpt-4o-mini', model_ratio: 0.5, completion_ratio: 0.5, status: 1, sort: 2, remark: null, test_time: NOW, test_success: 1, latency_ms: 410, test_error: null },
  { id: 3, channel_id: 1, model_name: 'o1-preview', upstream_model: 'o1-preview', model_ratio: 8, completion_ratio: 8, status: 0, sort: 3, remark: '待启用', test_time: null, test_success: null, latency_ms: null, test_error: null },
];

const TEST_LOGS = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1, channel_id: 1, test_model: ['gpt-4o', 'gpt-4o-mini'][i % 2],
  endpoint: '/v1/chat/completions', success: i === 5 ? 0 : 1,
  http_status: i === 5 ? 429 : 200, latency_ms: 600 + i * 73,
  error: i === 5 ? 'rate_limit_exceeded' : null,
  response_snippet: i === 5 ? '{"error":{"message":"Rate limit reached"}}' : '{"choices":[{"message":{"content":"ok"}}]}',
  tester_id: 1, tester_name: '张明远',
  trigger_type: ['manual', 'auto', 'batch'][i % 3], created_at: NOW,
}));

/* ---------------- 客户 ---------------- */
const CUSTOMER_DATA = [
  ['星云科技', '互联网', 'A', 'signed', '张明远', '技术部'],
  ['蓝海数据', '数据服务', 'B', 'following', '李欣', '销售部'],
  ['云启网络', '云计算', 'A', 'signed', '王磊', '销售部'],
  ['锐思传媒', '传媒', 'C', 'potential', '李欣', '销售部'],
  ['恒信集团', '综合', 'B', 'following', '王磊', '销售部'],
  ['博远教育', '教育', 'D', 'lost', '张明远', '技术部'],
];
const CUSTOMERS = CUSTOMER_DATA.map((c, i) => ({
  id: i + 1, code: `CUS-2026-${String(i + 1).padStart(3, '0')}`,
  name: c[0], industry: c[1], level: c[2], status: c[3],
  source: ['官网', '转介绍', '展会', '陌拜'][i % 4], region: ['华东', '华南', '华北'][i % 3],
  owner_user_id: i + 1, owner_name: c[4], dept_id: (i % 2) + 2, dept_name: c[5],
  next_follow_at: i < 4 ? '2026-11-26' : null,
  remark: i === 2 ? '重点客户，季度续约' : null,
  created_at: '2026-10-15 14:20:00',
}));

/* ---------------- 项目 ---------------- */
const PROJECT_DATA = [
  ['星云智能客服平台', '星云科技', '进行中', 65, '张明远', '技术部'],
  ['蓝海数据中台', '蓝海数据', '进行中', 40, '陈静', '技术部'],
  ['云启渠道管理系统', '云启网络', '已完成', 100, '刘洋', '项目管理部'],
  ['锐思内容分发', '锐思传媒', '暂缓', 20, '陈静', '项目管理部'],
  ['恒信 AI 助手', '恒信集团', '进行中', 80, '刘洋', '技术部'],
];
const PROJECTS = PROJECT_DATA.map((p, i) => ({
  id: i + 1, project_no: `PRJ-2026-${String(i + 1).padStart(3, '0')}`,
  name: p[0], customer_id: i + 1, customer_name: p[1], status: p[2], progress: p[3],
  dept_id: (i % 2) + 2, dept_name: p[5],
  submitter_id: 1, submitter_name: '张明远',
  manager_id: i + 1, manager_name: p[4],
  plan_start_at: '2026-09-01', plan_end_at: '2026-12-31',
  budget: [280000, 150000, 320000, 90000, 200000][i],
  remark: null, created_at: '2026-09-01 10:00:00',
}));

/* ---------------- 工单 ---------------- */
const TICKET_DATA = [
  ['渠道 gpt-4o 响应超时', 'P0', 'processing', '技术支持部', '王磊', '进行中', 1],
  ['客户星云开通 API 权限', 'P1', 'processing', '技术部', '陈静', '进行中', 2],
  ['账单核对：11月用量差异', 'P1', 'resolved', '销售部', '李欣', '待客户确认', 3],
  ['兑换码批量导入失败', 'P2', 'processing', '技术支持部', '王磊', '处理中', 4],
  ['新增供应商资料归档', 'P3', 'closed', '销售部', '李欣', '已完成', 5],
  ['模型倍率调整申请', 'P2', 'resolved', '技术部', '陈静', '待确认', 6],
  ['内部账号权限变更', 'P2', 'closed', '技术部', '刘洋', '已完成', 7],
  ['收银台支付回调异常', 'P0', 'processing', '技术支持部', '张明远', '紧急处理中', 8],
];
const TICKETS = TICKET_DATA.map((t, i) => ({
  id: i + 1, ticket_no: `TK-20261124-${String(i + 1).padStart(3, '0')}`,
  title: t[0], priority: t[1], status: t[2],
  description: `问题描述：${t[0]}。需要相关同事尽快跟进处理。`,
  category_id: (i % 5) + 1, category_name: ['IT 支持', '人事', '行政', '财务', '业务'][i % 5],
  submitter_id: 1, submitter_name: '张明远',
  submit_dept_id: 1, submit_dept_name: '总公司',
  target_dept_id: (i % 3) + 2, target_dept_name: t[3],
  assist_dept_ids: i % 2 ? '[1]' : null, assist_dept_names: i % 2 ? '技术部' : null,
  progress_label: t[5], progress_icon: 'CheckCircleOutlined', progress_color: 'blue',
  progress_at: NOW, participant_count: (i % 3) + 1, participant_names: t[4],
  sla_deadline: '2026-11-24 18:00:00',
  resolved_at: t[2] !== 'processing' ? NOW : null,
  closed_at: t[2] === 'closed' ? NOW : null,
  created_at: '2026-11-23 09:20:00', updated_at: NOW,
  can_join: t[2] === 'processing', my_actions: i % 3,
}));

const TICKET_DETAIL = (id) => ({
  ...(TICKETS.find((t) => t.id === id) || TICKETS[0]),
  participants: [
    { user_id: 2, name: '王磊', dept_id: 4, dept_name: '技术支持部', action_count: 2, first_at: '2026-11-23 10:00:00', last_at: NOW },
    { user_id: 3, name: '陈静', dept_id: 2, dept_name: '技术部', action_count: 1, first_at: '2026-11-23 11:00:00', last_at: '2026-11-23 15:30:00' },
  ],
  perms: { is_submitter: true, is_participant: false, can_handle: true, can_confirm: false, can_reopen: false, can_urge: true },
});

const TICKET_EVENTS = [
  { id: 1, action: 'create', actor_id: 1, actor_name: '张明远', actor_dept_name: '总公司', from_value: null, to_value: '待处理', remark: '提交工单', title: '创建工单', icon: 'PlusOutlined', color: 'blue', created_at: '2026-11-23 09:20:00' },
  { id: 2, action: 'assign', actor_id: 1, actor_name: '张明远', actor_dept_name: '总公司', from_value: '待处理', to_value: '已分派', remark: '分派给技术支持部', title: '分派处理', icon: 'UserOutlined', color: 'orange', created_at: '2026-11-23 09:35:00' },
  { id: 3, action: 'progress', actor_id: 2, actor_name: '王磊', actor_dept_name: '技术支持部', from_value: null, to_value: '排查中', remark: '已联系上游确认情况', title: '更新进展', icon: 'SyncOutlined', color: 'blue', created_at: '2026-11-23 14:10:00' },
  { id: 4, action: 'progress', actor_id: 2, actor_name: '王磊', actor_dept_name: '技术支持部', from_value: '排查中', to_value: '处理中', remark: '已切换备用线路', title: '更新进展', icon: 'CheckOutlined', color: 'green', created_at: NOW },
];

/* ---------------- 组织/用户/角色 ---------------- */
const DEPTS = [
  { id: 1, code: 'ROOT', name: '总公司', parent_id: 0, sort: 0, leader_user_id: 1, leader_name: '张明远', status: 1, children: [
    { id: 2, code: 'TECH', name: '技术部', parent_id: 1, sort: 10, leader_user_id: 3, leader_name: '陈静', status: 1 },
    { id: 3, code: 'SALES', name: '销售部', parent_id: 1, sort: 20, leader_user_id: 4, leader_name: '李欣', status: 1 },
    { id: 4, code: 'SUPPORT', name: '技术支持部', parent_id: 1, sort: 30, leader_user_id: 2, leader_name: '王磊', status: 1 },
    { id: 5, code: 'PM', name: '项目管理部', parent_id: 1, sort: 40, leader_user_id: 5, leader_name: '刘洋', status: 1 },
  ] },
];
const DEPT_OPTIONS = [{ id: 1, name: '总公司', parent_id: 0 }, ...DEPTS[0].children.map((d) => ({ id: d.id, name: d.name, parent_id: 1 }))];

const POSITIONS = [
  { id: 1, code: 'DEV', name: '开发工程师', dept_id: 2, dept_name: '技术部', sort: 10, status: 1, remark: null, role_ids: [6] },
  { id: 2, code: 'SALES', name: '销售', dept_id: 3, dept_name: '销售部', sort: 20, status: 1, remark: null, role_ids: [3] },
  { id: 3, code: 'SUPPORT', name: '技术支持', dept_id: 4, dept_name: '技术支持部', sort: 30, status: 1, remark: null, role_ids: [5] },
  { id: 4, code: 'PM', name: '项目经理', dept_id: 5, dept_name: '项目管理部', sort: 40, status: 1, remark: null, role_ids: [4] },
  { id: 5, code: 'MANAGER', name: '部门经理', dept_id: 1, dept_name: '总公司', sort: 50, status: 1, remark: null, role_ids: [2] },
];

const USER_DATA = [
  ['admin', '张明远', '总公司', '超级管理员', 1],
  ['wang.lei', '王磊', '技术支持部', '技术支持', 1],
  ['chen.jing', '陈静', '技术部', '开发工程师', 1],
  ['li.xin', '李欣', '销售部', '销售', 1],
  ['liu.yang', '刘洋', '项目管理部', '项目经理', 1],
  ['zhao.min', '赵敏', '销售部', '销售', 0],
  ['sun.hao', '孙浩', '技术部', '开发工程师', 1],
  ['zhou.li', '周丽', '技术支持部', '技术支持', 1],
];
const USERS = USER_DATA.map((u, i) => ({
  id: i + 1, username: u[0], real_name: u[1],
  email: `${u[0]}@example.com`, phone: `138****66${String(21 + i).padStart(2, '0')}`,
  primary_dept_id: i === 0 ? 1 : i === 4 ? 5 : (i % 4) + 2,
  primary_dept_name: u[2], role_names: u[3], status: u[4], created_at: '2026-08-20 10:00:00',
}));

const ROLES = [
  { id: 1, code: 'admin', name: '超级管理员', data_scope: 'all', sort: 1, remark: '系统最高权限', permission_count: 25 },
  { id: 2, code: 'dept_manager', name: '部门经理', data_scope: 'dept', sort: 10, remark: null, permission_count: 12 },
  { id: 3, code: 'sales', name: '销售', data_scope: 'self', sort: 20, remark: null, permission_count: 5 },
  { id: 4, code: 'project_manager', name: '项目经理', data_scope: 'dept_own', sort: 30, remark: null, permission_count: 5 },
  { id: 5, code: 'support', name: '技术支持', data_scope: 'self', sort: 40, remark: null, permission_count: 4 },
  { id: 6, code: 'user', name: '普通用户', data_scope: 'self', sort: 99, remark: null, permission_count: 4 },
];
const PERMISSIONS = ALL_PERMS.map((code, i) => ({
  id: i + 1, code,
  name: ({ 'user.read': '用户查询', 'user.write': '用户维护', 'ticket.read': '工单查询', 'ticket.write': '工单提交', 'ai_channel.read': 'AI渠道查询', 'ai_channel.sensitive_write': 'AI渠道敏感写入', 'project.report.read': '项目日报查看', 'project.report.write': '项目日报发布' })[code] || code,
  group_name: code.split('.')[0], kind: 'api', remark: null,
}));

/* ---------------- 通知/公告 ---------------- */
const NOTIFICATIONS = [
  { id: 1, kind: 'ticket_arrived', title: '新工单待处理', content: '工单「渠道 gpt-4o 响应超时」已分派给你', link: '/tickets/1', ref_id: 1, is_read: 0, created_at: NOW },
  { id: 2, kind: 'ticket_assist', title: '被邀请协助处理', content: '你被邀请协助处理工单「账单核对」', link: '/tickets/3', ref_id: 3, is_read: 0, created_at: '2026-11-24 09:10:00' },
  { id: 3, kind: 'ticket_status', title: '工单状态变更', content: '工单「新增供应商资料归档」已完成', link: '/tickets/5', ref_id: 5, is_read: 1, created_at: '2026-11-23 17:30:00' },
  { id: 4, kind: 'system', title: '系统通知', content: '每日 02:00 自动探测任务已完成，成功率 98.6%', link: null, ref_id: null, is_read: 1, created_at: '2026-11-23 02:05:00' },
  { id: 5, kind: 'ticket_arrived', title: '新工单待处理', content: '工单「收银台支付回调异常」需要紧急处理', link: '/tickets/8', ref_id: 8, is_read: 0, created_at: '2026-11-23 22:14:00' },
];
const NOTIFY_SUMMARY = { unread: 3, latest_id: 1, latest: NOTIFICATIONS[0] };

const ANNOUNCEMENTS = [
  { id: 1, title: '关于 11 月渠道结算周期调整的通知', content: '为配合财务月度结算，11 月渠道结算周期调整为每月 28 日 18:00 截止。请各渠道负责人及时核对余额与用量。', author_name: '张明远', created_at: '2026-11-22 09:00:00', updated_at: '2026-11-22 09:00:00' },
  { id: 2, title: 'AI 渠道运营规范（试行）', content: '一、所有新渠道须先经试运行满 7 天方可上线；二、连续 24 小时成功率低于 95% 自动暂停；三、敏感操作须双人复核。', author_name: '张明远', created_at: '2026-11-15 14:30:00', updated_at: '2026-11-15 14:30:00' },
  { id: 3, title: '系统升级公告：项目日报功能上线', content: '本次更新新增项目日报功能，支持日历查看与项目标签发布。有问题请提交工单反馈。', author_name: '张明远', created_at: '2026-11-10 10:00:00', updated_at: '2026-11-10 10:00:00' },
];

/* ---------------- 销售 ---------------- */
const SALES_ORDERS = [
  { id: 1, order_no: 'SO-2026-1101', customer_name: '星云科技', owner_name: '张明远', dept_name: '技术部', product_line: '智能客服平台', amount: 280000, cost: 168000, profit: 112000, pay_status: 'paid', sign_date: '2026-11-02' },
  { id: 2, order_no: 'SO-2026-1102', customer_name: '云启网络', owner_name: '王磊', dept_name: '技术支持部', product_line: '渠道管理系统', amount: 320000, cost: 192000, profit: 128000, pay_status: 'paid', sign_date: '2026-11-08' },
  { id: 3, order_no: 'SO-2026-1103', customer_name: '蓝海数据', owner_name: '李欣', dept_name: '销售部', product_line: '数据中台', amount: 150000, cost: 105000, profit: 45000, pay_status: 'partial', sign_date: '2026-11-15' },
  { id: 4, order_no: 'SO-2026-1104', customer_name: '恒信集团', owner_name: '刘洋', dept_name: '项目管理部', product_line: 'AI 助手', amount: 200000, cost: 130000, profit: 70000, pay_status: 'unpaid', sign_date: '2026-11-20' },
];
const SALES_REPORT = [
  { id: 'g0', groups: [{ key: 'dept', value: '技术部' }], order_count: 2, amount: 430000, cost: 273000, profit: 157000 },
  { id: 'g1', groups: [{ key: 'dept', value: '技术支持部' }], order_count: 1, amount: 320000, cost: 192000, profit: 128000 },
  { id: 'g2', groups: [{ key: 'dept', value: '销售部' }], order_count: 1, amount: 150000, cost: 105000, profit: 45000 },
];

/* ---------------- 项目日报 ---------------- */
const REPORT_META = { today, user_name: '张明远' };
const REPORT_PROJECTS = PROJECTS.map((p) => ({ id: p.id, name: p.name, project_no: p.project_no }));
const REPORTS = [
  { id: 1, user_id: 1, user_name: '张明远', report_date: '2026-11-24', status: 'done', content: '完成星云智能客服平台 v2.3 上线准备，联调渠道鉴权与限流；跟进 gpt-4o 响应超时问题，已切换备用线路。', created_at: '2026-11-24 09:40:00', tags: [{ id: 1, name: '星云智能客服平台', project_no: 'PRJ-2026-001' }, { id: 3, name: '云启渠道管理系统', project_no: 'PRJ-2026-003' }] },
  { id: 2, user_id: 2, user_name: '王磊', report_date: '2026-11-24', status: 'in_progress', content: '处理收银台支付回调异常，定位到上游签名校验失败；补充兑换码批量导入的异常日志。', created_at: '2026-11-24 10:05:00', tags: [{ id: 1, name: '星云智能客服平台', project_no: 'PRJ-2026-001' }] },
  { id: 3, user_id: 3, user_name: '陈静', report_date: '2026-11-24', status: 'done', content: '蓝海数据中台完成数据同步模块重构，压测通过。', created_at: '2026-11-24 08:50:00', tags: [{ id: 2, name: '蓝海数据中台', project_no: 'PRJ-2026-002' }] },
  { id: 4, user_id: 4, user_name: '李欣', report_date: '2026-11-21', status: 'following', content: '跟进恒信集团合同回款，客户承诺本周五付款。', created_at: '2026-11-21 17:20:00', tags: [{ id: 5, name: '恒信 AI 助手', project_no: 'PRJ-2026-005' }] },
  { id: 5, user_id: 5, user_name: '刘洋', report_date: '2026-11-20', status: 'done', content: '云启渠道管理系统完成验收，交付文档已归档。', created_at: '2026-11-20 16:00:00', tags: [{ id: 3, name: '云启渠道管理系统', project_no: 'PRJ-2026-003' }] },
];

const REPORT_CALENDAR = {
  month: '2026-11',
  total: REPORTS.length,
  days: [
    { date: '2026-11-20', count: 1, items: [REPORTS[4]] },
    { date: '2026-11-21', count: 1, items: [REPORTS[3]] },
    { date: '2026-11-24', count: 3, items: [REPORTS[0], REPORTS[1], REPORTS[2]] },
  ],
};

/* ---------------- 设置 ---------------- */
const SOUND_CONFIG = {
  volume: 70, mode: 'tone', rate: 1,
  items: [
    { kind: 'ticket_arrived', enabled: true, frequency: 880, repeat: 2, text: '有新工单到达' },
    { kind: 'ticket_status', enabled: true, frequency: 660, repeat: 1, text: '工单状态已更新' },
    { kind: 'system', enabled: false, frequency: 520, repeat: 1, text: '系统通知' },
  ],
};
const VOICES = { voices: [
  { name: 'Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)', culture: 'zh-CN', gender: 'Female', label: '晓晓（女）' },
  { name: 'Microsoft Yunxi Online (Natural) - Chinese (Mainland)', culture: 'zh-CN', gender: 'Male', label: '云希（男）' },
] };

/* ---------------- 路由分发 ---------------- */
export function mockApi(method, path, query = {}) {
  const m = method.toUpperCase();
  const p = path.split('?')[0];

  // 鉴权 —— 任意账号密码都放行
  if (p === '/auth/login' || p === '/auth/register' || p === '/auth/refresh') return tokenPair();
  if (p === '/auth/me') return AUTH_USER;
  if (p === '/auth/profile') return {
    id: 1, username: 'admin', real_name: '张明远', email: 'admin@example.com', phone: '138****6621',
    primary_dept_name: '总公司', role_names: '超级管理员', created_at: '2026-08-20 10:00:00',
    dept_names: ['总公司', '技术部'], position_names: ['部门经理'],
  };
  if (p === '/auth/logout') return { ok: true };

  // 渠道
  if (p === '/ai/channels' && m === 'GET') return paged(CHANNELS);
  if (p === '/ai/channels/test-status') return { running: false };
  if (/^\/ai\/channels\/\d+\/models$/.test(p)) return m === 'GET' ? CHANNEL_MODELS : { ok: true };
  if (/^\/ai\/channels\/\d+\/test-logs$/.test(p)) return paged(TEST_LOGS);
  if (/^\/ai\/channels\/\d+\/maint-logs$/.test(p)) return paged([]);
  if (/^\/ai\/channels\/\d+$/.test(p)) return CHANNELS[0];
  if (p === '/ai/ops/me') return { can_view: true, can_manage: true };
  if (p === '/ai/ops/channels') return OPS_CHANNELS;
  if (p === '/ai/ops/access') return { dept_ids: [1, 2, 3, 4, 5], position_ids: [1, 2, 3, 4, 5] };

  // 客户
  if (p === '/customers' && m === 'GET') return paged(CUSTOMERS);

  // 项目 & 日报
  if (p === '/projects' && m === 'GET') return paged(PROJECTS);
  if (p === '/projects/reports/meta') return REPORT_META;
  if (p === '/projects/reports/projects') return REPORT_PROJECTS;
  if (p === '/projects/reports/mine') return paged(REPORTS.filter((r) => r.user_id === 1));
  if (p === '/projects/reports' && m === 'GET') return REPORT_CALENDAR;

  // 工单
  if (p === '/tickets' && m === 'GET') return paged(TICKETS);
  if (p === '/tickets/counts') return { dept: 4, mine: 2, initiated: 8, confirm: 2, all: 8 };
  if (p === '/tickets/categories') return [{ id: 1, name: 'IT 支持' }, { id: 2, name: '人事' }, { id: 3, name: '行政' }, { id: 4, name: '财务' }, { id: 5, name: '业务' }];
  if (p === '/tickets/user-options') return USERS.map((u) => ({ id: u.id, name: u.real_name, dept_name: u.primary_dept_name }));
  if (/^\/tickets\/\d+\/events$/.test(p)) return TICKET_EVENTS;
  if (/^\/tickets\/\d+$/.test(p)) {
    const id = Number(p.split('/').pop());
    return TICKET_DETAIL(id);
  }

  // 组织/用户/角色
  if (p === '/depts') return DEPTS;
  if (p === '/depts/options') return DEPT_OPTIONS;
  if (/^\/depts\/\d+\/users$/.test(p)) return USERS.slice(1, 4).map((u) => ({ id: u.id, name: u.real_name }));
  if (p === '/positions') return POSITIONS;
  if (p === '/users' && m === 'GET') return paged(USERS);
  if (/^\/users\/\d+$/.test(p)) {
    const id = Number(p.split('/').pop());
    return { ...(USERS.find((u) => u.id === id) || USERS[0]), dept_ids: [1, 2], position_ids: [5], role_ids: [1] };
  }
  if (p === '/roles' && m === 'GET') return ROLES;
  if (p === '/roles/permissions') return PERMISSIONS;
  if (/^\/roles\/\d+\/permissions$/.test(p)) return PERMISSIONS.map((x) => x.id);
  if (/^\/roles\/\d+\/data-scope$/.test(p)) return { data_scope: 'dept', dept_ids: [1, 2, 3, 4, 5] };

  // 销售
  if (p === '/sales/orders') return SALES_ORDERS;
  if (p === '/sales/reports') return SALES_REPORT;

  // 通知/公告
  if (p === '/notifications') return paged(NOTIFICATIONS);
  if (p === '/notifications/summary') return NOTIFY_SUMMARY;
  if (p === '/announcements') return { items: ANNOUNCEMENTS, can_publish: true, can_manage: true };
  if (p === '/announcements/publishers') return { role_ids: [1, 2], roles: ROLES.map((r) => ({ ...r, locked: r.code === 'admin' })) };

  // 设置
  if (p === '/settings/timezone') return { timezone: '+08:00' };
  if (p === '/settings/notify-sounds') return SOUND_CONFIG;
  if (p === '/settings/notify-voices') return VOICES;

  // 写操作统一成功
  if (m === 'POST' || m === 'PUT' || m === 'DELETE' || m === 'PATCH') {
    if (p.includes('/maint-logs')) return { id: 99 };
    if (p.includes('synthesize')) return { audio: '', voice: VOICES.voices[0].name };
    if (p === '/ai/channels/fetch-models') return ['gpt-4o', 'gpt-4o-mini', 'o1-preview'];
    if (p.includes('/test')) return { success: true, http_status: 200, latency_ms: 820, message: 'ok', response_snippet: '{"choices":[{"message":{"content":"ok"}}]}' };
    if (p.includes('/models')) return { total: 3, success: 3, failed: 0 };
    if (p.includes('test-all')) return { enqueued: 6 };
    if (p.endsWith('/invite')) return { added: 2 };
    if (p === '/projects/reports') return { id: 99, report_date: today };
    if (p === '/tickets' || p === '/customers' || p === '/users' || p === '/projects' || p === '/depts' || p === '/positions' || p === '/sales/orders' || p === '/announcements') return { id: 99 };
    return { ok: true, id: 99, updated: 1, deleted: 1, added: 1, enqueued: 1, running: false };
  }

  return null;
}
