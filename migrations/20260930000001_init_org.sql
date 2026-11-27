-- 组织架构：用户 / 部门 / 职位 与关系表 (SQLite 方言)

CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    username        TEXT NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    real_name       TEXT NOT NULL DEFAULT '',
    email           TEXT,
    phone           TEXT,
    avatar          TEXT,
    primary_dept_id INTEGER,
    status          INTEGER NOT NULL DEFAULT 1,   -- 1 启用 0 禁用
    remark          TEXT,
    deleted_at      TEXT,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_users_dept   ON users(primary_dept_id);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

CREATE TABLE IF NOT EXISTS depts (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    code            TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL,
    parent_id       INTEGER NOT NULL DEFAULT 0,
    sort            INTEGER NOT NULL DEFAULT 0,
    leader_user_id  INTEGER,
    status          INTEGER NOT NULL DEFAULT 1,
    remark          TEXT,
    deleted_at      TEXT,
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_depts_parent ON depts(parent_id);

CREATE TABLE IF NOT EXISTS positions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    sort       INTEGER NOT NULL DEFAULT 0,
    status     INTEGER NOT NULL DEFAULT 1,
    remark     TEXT,
    deleted_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 用户 <-> 部门（多对多，is_primary 标注默认部门）
CREATE TABLE IF NOT EXISTS user_dept (
    user_id    INTEGER NOT NULL,
    dept_id    INTEGER NOT NULL,
    is_primary INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, dept_id)
);
CREATE INDEX IF NOT EXISTS idx_user_dept_dept ON user_dept(dept_id);

-- 用户 <-> 职位；dept_id 可空, 允许"某部门下的某职位"
CREATE TABLE IF NOT EXISTS user_position (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    position_id INTEGER NOT NULL,
    dept_id     INTEGER
);
-- 用 ifnull 让 NULL 也参与唯一约束（SQLite 中 NULL≠NULL）
CREATE UNIQUE INDEX IF NOT EXISTS uk_user_position
    ON user_position(user_id, position_id, ifnull(dept_id, 0));
CREATE INDEX IF NOT EXISTS idx_user_position_pos ON user_position(position_id);
