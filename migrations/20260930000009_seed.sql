-- 初始种子数据 (SQLite)
-- admin 超管由后端 bootstrap 自动创建 (读 OA_BOOTSTRAP_ADMIN_USER/_PASSWORD)

-- 角色
INSERT OR IGNORE INTO roles (id, code, name, data_scope, sort) VALUES
 (1, 'admin',            '超级管理员', 'all',       1),
 (2, 'dept_manager',     '部门经理',   'dept',     10),
 (3, 'sales',            '销售',       'self',     20),
 (4, 'project_manager',  '项目经理',   'dept_own', 30),
 (5, 'support',          '技术支持',   'self',     40),
 (6, 'user',             '普通用户',   'self',     99);

-- 权限点
INSERT OR IGNORE INTO permissions (code, name, "group", kind, sort) VALUES
 ('user.read',              '用户查询',   'user',       'api', 1),
 ('user.write',             '用户维护',   'user',       'api', 2),
 ('user.delete',            '用户删除',   'user',       'api', 3),
 ('dept.read',              '部门查询',   'dept',       'api', 1),
 ('dept.write',             '部门维护',   'dept',       'api', 2),
 ('position.read',          '职位查询',   'position',   'api', 1),
 ('position.write',         '职位维护',   'position',   'api', 2),
 ('role.read',              '角色查询',   'role',       'api', 1),
 ('role.write',             '角色维护',   'role',       'api', 2),
 ('customer.read',          '客户查询',   'customer',   'api', 1),
 ('customer.write',         '客户维护',   'customer',   'api', 2),
 ('customer.delete',        '客户删除',   'customer',   'api', 3),
 ('ticket.read',            '工单查询',   'ticket',     'api', 1),
 ('ticket.write',           '工单提交',   'ticket',     'api', 2),
 ('ticket.assign',          '工单分派',   'ticket',     'api', 3),
 ('project.read',           '项目查询',   'project',    'api', 1),
 ('project.write',          '项目维护',   'project',    'api', 2),
 ('project.update_progress','更新进度',   'project',    'api', 3),
 ('sales.order.read',       '销售订单查询','sales',     'api', 1),
 ('sales.order.write',      '销售订单维护','sales',     'api', 2),
 ('sales.report.view',      '销售报表查看','sales',     'api', 3),
 ('ai_channel.read',        'AI渠道查询', 'ai_channel', 'api', 1),
 ('ai_channel.test',        'AI渠道探测', 'ai_channel', 'api', 2),
 ('ai_channel.sensitive_write','AI渠道敏感写入','ai_channel','api',3);

-- 角色 -> 权限
INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 1, id FROM permissions;

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 2, id FROM permissions
 WHERE code IN ('user.read','dept.read','position.read','role.read',
                'customer.read','ticket.read','ticket.assign',
                'project.read','sales.order.read','sales.report.view','ai_channel.read');

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 3, id FROM permissions
 WHERE code IN ('customer.read','customer.write','sales.order.read','sales.order.write','sales.report.view');

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 4, id FROM permissions
 WHERE code IN ('project.read','project.write','project.update_progress','ticket.read','ticket.write');

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 5, id FROM permissions
 WHERE code IN ('ticket.read','ticket.write','ai_channel.read','ai_channel.test');

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 6, id FROM permissions
 WHERE code IN ('customer.read','ticket.read','ticket.write','project.read');

-- 初始部门 / 职位
INSERT OR IGNORE INTO depts (id, code, name, parent_id, sort, status) VALUES
 (1, 'ROOT',    '总公司',     0, 0, 1),
 (2, 'TECH',    '技术部',     1, 10,1),
 (3, 'SALES',   '销售部',     1, 20,1),
 (4, 'SUPPORT', '技术支持部', 1, 30,1),
 (5, 'PM',      '项目管理部', 1, 40,1);

INSERT OR IGNORE INTO positions (id, code, name, sort, status) VALUES
 (1, 'DEV',     '开发工程师', 10, 1),
 (2, 'SALES',   '销售',       20, 1),
 (3, 'SUPPORT', '技术支持',   30, 1),
 (4, 'PM',      '项目经理',   40, 1),
 (5, 'MANAGER', '部门经理',   50, 1);

-- 字典
INSERT OR IGNORE INTO dicts (type, code, label, sort, status) VALUES
 ('ticket.priority',      'P0', '紧急',       1, 1),
 ('ticket.priority',      'P1', '高',         2, 1),
 ('ticket.priority',      'P2', '中',         3, 1),
 ('ticket.priority',      'P3', '低',         4, 1),
 ('ticket.status',        'open',       '待处理', 1, 1),
 ('ticket.status',        'assigned',   '已分派', 2, 1),
 ('ticket.status',        'processing', '处理中', 3, 1),
 ('ticket.status',        'pending',    '暂缓',   4, 1),
 ('ticket.status',        'resolved',   '已解决', 5, 1),
 ('ticket.status',        'closed',     '已关闭', 6, 1),
 ('ticket.status',        'rejected',   '已驳回', 7, 1),
 ('customer.level',       'A', 'A 级客户',   1, 1),
 ('customer.level',       'B', 'B 级客户',   2, 1),
 ('customer.level',       'C', 'C 级客户',   3, 1),
 ('customer.level',       'D', 'D 级客户',   4, 1),
 ('customer.status',      'potential', '潜在',   1, 1),
 ('customer.status',      'following', '跟进中', 2, 1),
 ('customer.status',      'signed',    '已签约', 3, 1),
 ('customer.status',      'lost',      '已流失', 4, 1),
 ('ai_channel.type',      'openai',    'OpenAI',       1, 1),
 ('ai_channel.type',      'anthropic', 'Anthropic',    2, 1),
 ('ai_channel.type',      'gemini',    'Gemini',       3, 1),
 ('ai_channel.type',      'azure',     'Azure OpenAI', 4, 1),
 ('ai_channel.type',      'custom',    '自定义',       9, 1),
 ('ai_channel.category',  'proxy',      '代理',   1, 1),
 ('ai_channel.category',  'official',   '官方',   2, 1),
 ('ai_channel.category',  'self_built', '自建',   3, 1),
 ('ai_channel.category',  'test',       '测试',   9, 1);

-- 初始工单分类
INSERT OR IGNORE INTO ticket_categories (id, code, name, sort, status) VALUES
 (1, 'IT',    'IT 支持', 10, 1),
 (2, 'HR',    '人事',    20, 1),
 (3, 'ADMIN', '行政',    30, 1),
 (4, 'FIN',   '财务',    40, 1),
 (5, 'BIZ',   '业务',    50, 1);
