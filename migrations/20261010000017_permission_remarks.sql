-- 为每个功能权限补上说明，供角色配置页悬停展示。

UPDATE permissions SET remark = '查看用户列表和用户资料，不能新增、修改或删除用户。' WHERE code = 'user.read';
UPDATE permissions SET remark = '新增和修改用户，包括所属部门、职位和系统角色，不能删除用户。' WHERE code = 'user.write';
UPDATE permissions SET remark = '删除用户账号。系统管理员账号不能删除。' WHERE code = 'user.delete';

UPDATE permissions SET remark = '查看组织架构中的部门树和部门信息。' WHERE code = 'dept.read';
UPDATE permissions SET remark = '新增、修改和删除部门。部门下仍有下级部门、职位或用户时不能删除。' WHERE code = 'dept.write';

UPDATE permissions SET remark = '查看各部门下的职位。' WHERE code = 'position.read';
UPDATE permissions SET remark = '新增、修改和删除职位。新职位会自动出现在角色与权限中。' WHERE code = 'position.write';

UPDATE permissions SET remark = '查看角色与权限列表，以及每个职位已配置的功能权限和数据范围。' WHERE code = 'role.read';
UPDATE permissions SET remark = '为职位勾选功能权限并设置数据范围。超级管理员的权限固定，不能修改。' WHERE code = 'role.write';

UPDATE permissions SET remark = '按本人的数据范围查看客户资料。' WHERE code = 'customer.read';
UPDATE permissions SET remark = '新增和修改客户资料。' WHERE code = 'customer.write';
UPDATE permissions SET remark = '删除客户。' WHERE code = 'customer.delete';

UPDATE permissions SET remark = '按本人的数据范围查看工单。' WHERE code = 'ticket.read';
UPDATE permissions SET remark = '提交工单、补充处理记录并更新工单内容。' WHERE code = 'ticket.write';
UPDATE permissions SET remark = '把工单分派给处理人或受理部门。' WHERE code = 'ticket.assign';

UPDATE permissions SET remark = '按本人的数据范围查看项目。' WHERE code = 'project.read';
UPDATE permissions SET remark = '新增和修改项目。' WHERE code = 'project.write';
UPDATE permissions SET remark = '更新已有项目的进度，不包含新建或删除项目。' WHERE code = 'project.update_progress';

UPDATE permissions SET remark = '按本人的数据范围查看销售订单。' WHERE code = 'sales.order.read';
UPDATE permissions SET remark = '新增和修改销售订单。' WHERE code = 'sales.order.write';
UPDATE permissions SET remark = '查看销售报表和汇总数据。' WHERE code = 'sales.report.view';

UPDATE permissions SET remark = '查看 AI 渠道、供应商和模型信息，不能修改密钥等敏感配置。' WHERE code = 'ai_channel.read';
UPDATE permissions SET remark = '探测 AI 渠道是否可用。' WHERE code = 'ai_channel.test';
UPDATE permissions SET remark = '修改 AI 渠道的密钥、地址等敏感配置，以及新增和删除渠道。' WHERE code = 'ai_channel.sensitive_write';
UPDATE permissions SET remark = '查看已上线 AI 渠道的运营状态。拥有此权限的人可以直接看到运营视图。' WHERE code = 'ai_ops.view';
UPDATE permissions SET remark = '设置哪些部门或职位可以查看 AI 运营，并管理运营状态。' WHERE code = 'ai_ops.manage';
