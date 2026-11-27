-- 供应商管理独立权限。只授予系统管理员角色，其他角色需在「角色与权限」里勾选。
INSERT OR IGNORE INTO permissions (code, name, "group", kind, sort, remark) VALUES
 ('supplier.manage', '供应商管理', '供应商', 'menu', 1, '侧栏显示供应商管理，并可维护账号、余额、联系方式和渠道。未勾选时菜单中没有这一项。');

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 1, id FROM permissions WHERE code = 'supplier.manage';

UPDATE permissions
   SET remark = '查看 AI 渠道和模型信息，不能修改密钥等敏感配置。'
 WHERE code = 'ai_channel.read';
