-- 客户管理 (SQLite)

CREATE TABLE IF NOT EXISTS customers (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    code           TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    industry       TEXT,
    level          TEXT NOT NULL DEFAULT 'C',       -- A/B/C/D
    source         TEXT,
    region         TEXT,
    address        TEXT,
    website        TEXT,
    status         TEXT NOT NULL DEFAULT 'following', -- potential/following/signed/lost
    owner_user_id  INTEGER,
    dept_id        INTEGER,
    next_follow_at TEXT,
    remark         TEXT,
    created_by     INTEGER,
    deleted_at     TEXT,
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_customers_owner ON customers(owner_user_id, dept_id, status);
CREATE INDEX IF NOT EXISTS idx_customers_dept  ON customers(dept_id, status);

CREATE TABLE IF NOT EXISTS customer_contacts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL,
    name        TEXT NOT NULL,
    title       TEXT,
    phone       TEXT,
    wechat      TEXT,
    email       TEXT,
    is_primary  INTEGER NOT NULL DEFAULT 0,
    remark      TEXT,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_customer_contacts_cust ON customer_contacts(customer_id);

CREATE TABLE IF NOT EXISTS customer_follow_ups (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id  INTEGER NOT NULL,
    user_id      INTEGER NOT NULL,
    type         TEXT NOT NULL DEFAULT 'other', -- call/visit/wechat/email/other
    content      TEXT NOT NULL,
    next_plan    TEXT,
    next_plan_at TEXT,
    created_at   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cfu_cust ON customer_follow_ups(customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cfu_user ON customer_follow_ups(user_id, created_at);
