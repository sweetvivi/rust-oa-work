-- 日报权限拆分：查看（project.report.read）与发布（project.report.write）分开授权。
-- 原来的 project.report 直接改名为 read，再把 read 的授权原样复制给 write，
-- 保证现有职位/角色的行为不变，之后可在「角色与权限」里单独调整。

UPDATE permissions
   SET code = 'project.report.read',
       name = '日报查看',
       sort = 4,
       remark = '查看日报日历和某一天的全部日报（受数据范围限制）。'
 WHERE code = 'project.report';

INSERT OR IGNORE INTO permissions (code, name, "group", kind, sort)
 VALUES ('project.report.write', '发布日报', 'project', 'api', 5);

UPDATE permissions
   SET remark = '填写并发布日报，所选项目以标签形式挂在日报上。'
 WHERE code = 'project.report.write';

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
SELECT rp.role_id, p.id
  FROM role_permission rp, permissions p
 WHERE p.code = 'project.report.write'
   AND rp.permission_id = (SELECT id FROM permissions WHERE code = 'project.report.read');
