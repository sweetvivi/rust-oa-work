-- 日报与项目解绑：一条日报可以挂多个项目标签（SQLite）
--
-- 变化点：
--   1. 日报本体不再有 project_id，改存 daily_reports；
--   2. 项目选择变成标签，存 daily_report_projects(report_id, project_id)；
--   3. 填写时选几个项目就有几个标签，但只产生一条日报。
-- 旧 project_reports 的数据按"一行旧日报 = 一条新日报 + 一个项目标签"迁移过来后删除旧表。
-- 迁移时用 ROW_NUMBER() 固定旧表行序，保证同一天内容完全相同的多条旧日报也能一一对应。

CREATE TABLE IF NOT EXISTS daily_reports (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    user_name   TEXT NOT NULL DEFAULT '',   -- 提交时的真实姓名快照
    report_date TEXT NOT NULL,              -- YYYY-MM-DD（系统时区当天）
    status      TEXT,                       -- done / in_progress / following，可空
    content     TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_daily_reports_date ON daily_reports(report_date);
CREATE INDEX IF NOT EXISTS idx_daily_reports_user ON daily_reports(user_id, report_date);

CREATE TABLE IF NOT EXISTS daily_report_projects (
    report_id  INTEGER NOT NULL,
    project_id INTEGER NOT NULL,
    PRIMARY KEY (report_id, project_id)
);
CREATE INDEX IF NOT EXISTS idx_daily_report_projects_project ON daily_report_projects(project_id);

-- 旧数据迁移：旧表每一行 = 一条日报 + 一个项目标签
CREATE TEMP TABLE _project_reports_map AS
SELECT pr.project_id,
       ROW_NUMBER() OVER (ORDER BY pr.id) AS new_id,
       pr.user_id, pr.user_name, pr.report_date, pr.status, pr.content,
       pr.created_at, pr.updated_at
  FROM project_reports pr;

INSERT INTO daily_reports(id,user_id,user_name,report_date,status,content,created_at,updated_at)
SELECT new_id,user_id,user_name,report_date,status,content,created_at,updated_at
  FROM _project_reports_map
 ORDER BY new_id;

INSERT OR IGNORE INTO daily_report_projects(report_id,project_id)
SELECT new_id, project_id FROM _project_reports_map ORDER BY new_id;

DROP TABLE _project_reports_map;
DROP TABLE IF EXISTS project_reports;
