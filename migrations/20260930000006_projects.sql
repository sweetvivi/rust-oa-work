-- 项目管理（提交人 / 经办人 / 进度）(SQLite)

CREATE TABLE IF NOT EXISTS projects (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    project_no      TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL,
    customer_id     INTEGER,
    dept_id         INTEGER,
    submitter_id    INTEGER NOT NULL,   -- 提交人
    manager_id      INTEGER,            -- 经办人
    status          TEXT NOT NULL DEFAULT 'draft',
    progress        INTEGER NOT NULL DEFAULT 0,   -- 0..100
    plan_start_at   TEXT,
    plan_end_at     TEXT,
    actual_start_at TEXT,
    actual_end_at   TEXT,
    budget          NUMERIC,
    remark          TEXT,
    deleted_at      TEXT,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_projects_submitter ON projects(submitter_id, status);
CREATE INDEX IF NOT EXISTS idx_projects_manager   ON projects(manager_id, status);
CREATE INDEX IF NOT EXISTS idx_projects_dept      ON projects(dept_id, status);

CREATE TABLE IF NOT EXISTS project_members (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id      INTEGER NOT NULL,
    user_id         INTEGER NOT NULL,
    role_in_project TEXT NOT NULL DEFAULT 'dev'    -- owner/pm/dev/qa/observer
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_project_member
    ON project_members(project_id, user_id, role_in_project);
CREATE INDEX IF NOT EXISTS idx_pm_user ON project_members(user_id);

CREATE TABLE IF NOT EXISTS project_milestones (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name       TEXT NOT NULL,
    plan_at    TEXT,
    actual_at  TEXT,
    weight     INTEGER NOT NULL DEFAULT 10,
    status     TEXT NOT NULL DEFAULT 'pending', -- pending/done/skipped
    remark     TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pms_project ON project_milestones(project_id, plan_at);

CREATE TABLE IF NOT EXISTS project_logs (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id        INTEGER NOT NULL,
    user_id           INTEGER NOT NULL,
    content           TEXT NOT NULL,
    progress_snapshot INTEGER,
    created_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_plog_project ON project_logs(project_id, created_at);
