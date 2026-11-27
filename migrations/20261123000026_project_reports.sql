-- 项目日报：员工按自己参与的项目填写每日工作内容 (SQLite)
-- 日期由服务端按系统时区生成（不可修改），姓名取用户真实姓名快照。

CREATE TABLE IF NOT EXISTS project_reports (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id  INTEGER NOT NULL,
    user_id     INTEGER NOT NULL,
    user_name   TEXT NOT NULL DEFAULT '',            -- 提交时用户的真实姓名快照
    report_date TEXT NOT NULL,                       -- YYYY-MM-DD（系统时区当天）
    status      TEXT,                                -- done / in_progress / following，可空
    content     TEXT NOT NULL,                       -- 工作内容
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_preport_project ON project_reports(project_id, report_date);
CREATE INDEX IF NOT EXISTS idx_preport_user    ON project_reports(user_id, report_date);

-- 权限点：日报填写。功能权限只跟职位，这里把已有 project.read 的授权原样复制一份，
-- 保证"能看项目"的职位/角色默认可填日报，后续可在角色与权限里单独调整。
INSERT OR IGNORE INTO permissions (code, name, "group", kind, sort)
 VALUES ('project.report', '日报填写', 'project', 'api', 4);

UPDATE permissions
   SET remark = '为自己参与的项目填写日报，并按数据范围查看日报；日期和姓名由系统自动带出。'
 WHERE code = 'project.report';

INSERT OR IGNORE INTO role_permission (role_id, permission_id)
SELECT rp.role_id, p.id
  FROM role_permission rp, permissions p
 WHERE p.code = 'project.report'
   AND rp.permission_id = (SELECT id FROM permissions WHERE code = 'project.read');
