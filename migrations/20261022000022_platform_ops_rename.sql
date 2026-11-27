-- 菜单「AI 运营」改为「平台运营」后，权限名称一起改。
UPDATE permissions
   SET name = '平台运营查看',
       remark = '查看平台运营。拥有此权限的人可以直接看到平台运营。'
 WHERE code = 'ai_ops.view';

UPDATE permissions
   SET name = '平台运营管理',
       remark = '设置哪些部门或职位可以查看平台运营。'
 WHERE code = 'ai_ops.manage';
