-- 平台运营、平台消耗、供应商充值各自一个菜单权限。
-- 截图里的旧渠道权限和「平台运营查看/管理」不再作为入口。

INSERT OR IGNORE INTO permissions (code, name, "group", kind, sort, remark) VALUES
 ('platform.ops', '平台运营', '平台运营', 'menu', 1, '侧栏显示平台运营。未勾选时菜单中没有这一项。'),
 ('platform.usage', '平台消耗', '平台运营', 'menu', 2, '侧栏显示平台消耗。未勾选时菜单中没有这一项。'),
 ('supplier.topup', '供应商充值', '平台运营', 'menu', 3, '侧栏显示供应商充值。未勾选时菜单中没有这一项。');

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT rp.role_id, p.id
   FROM role_permission rp
   JOIN permissions old ON old.id = rp.permission_id AND old.code IN ('ai_ops.view', 'ai_ops.manage')
   JOIN permissions p ON p.code IN ('platform.ops', 'platform.usage');

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 1, id FROM permissions WHERE code IN ('platform.ops', 'platform.usage', 'supplier.topup');

DELETE FROM role_permission
 WHERE permission_id IN (
   SELECT id FROM permissions
    WHERE code IN ('ai_channel.read', 'ai_channel.test', 'ai_channel.sensitive_write', 'ai_ops.view', 'ai_ops.manage')
 );

DELETE FROM permissions
 WHERE code IN ('ai_channel.read', 'ai_channel.test', 'ai_channel.sensitive_write', 'ai_ops.view', 'ai_ops.manage');
