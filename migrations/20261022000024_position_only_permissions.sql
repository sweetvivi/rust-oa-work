-- 功能权限只跟职位。用户身上的部门经理、销售、普通用户等系统角色不再叠加权限。
-- 超级管理员仍保留，初始超管账号继续拥有全部权限。

DELETE FROM user_role
 WHERE role_id IN (
   SELECT id FROM roles
    WHERE code <> 'admin' AND code NOT LIKE 'pos_%'
 );
