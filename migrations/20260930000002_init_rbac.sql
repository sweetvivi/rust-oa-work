-- RBAC：角色 / 权限 / 三条赋权路径 / 数据范围 (SQLite)

CREATE TABLE IF NOT EXISTS roles (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    code        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    data_scope  TEXT NOT NULL DEFAULT 'self',  -- all/dept/dept_own/self/custom
    sort        INTEGER NOT NULL DEFAULT 0,
    remark      TEXT,
    deleted_at  TEXT,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS permissions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    code        TEXT NOT NULL UNIQUE,      -- 如 customer.read
    name        TEXT NOT NULL,
    "group"     TEXT NOT NULL DEFAULT 'default',
    kind        TEXT NOT NULL DEFAULT 'api', -- menu/api/button
    sort        INTEGER NOT NULL DEFAULT 0,
    remark      TEXT,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_permissions_group ON permissions("group");

CREATE TABLE IF NOT EXISTS role_permission (
    role_id       INTEGER NOT NULL,
    permission_id INTEGER NOT NULL,
    PRIMARY KEY (role_id, permission_id)
);
CREATE INDEX IF NOT EXISTS idx_rp_perm ON role_permission(permission_id);

-- 三条赋权路径
CREATE TABLE IF NOT EXISTS user_role (
    user_id INTEGER NOT NULL,
    role_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, role_id)
);
CREATE INDEX IF NOT EXISTS idx_user_role_role ON user_role(role_id);

CREATE TABLE IF NOT EXISTS position_role (
    position_id INTEGER NOT NULL,
    role_id     INTEGER NOT NULL,
    PRIMARY KEY (position_id, role_id)
);
CREATE INDEX IF NOT EXISTS idx_position_role_role ON position_role(role_id);

CREATE TABLE IF NOT EXISTS dept_role (
    dept_id INTEGER NOT NULL,
    role_id INTEGER NOT NULL,
    PRIMARY KEY (dept_id, role_id)
);
CREATE INDEX IF NOT EXISTS idx_dept_role_role ON dept_role(role_id);

CREATE TABLE IF NOT EXISTS role_data_scope_dept (
    role_id INTEGER NOT NULL,
    dept_id INTEGER NOT NULL,
    PRIMARY KEY (role_id, dept_id)
);
