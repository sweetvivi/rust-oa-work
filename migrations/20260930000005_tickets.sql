-- OA 工单：分类 / 主表 / 评论 / 事件流 (SQLite)

CREATE TABLE IF NOT EXISTS ticket_categories (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    sort       INTEGER NOT NULL DEFAULT 0,
    status     INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tickets (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_no     TEXT NOT NULL UNIQUE,
    title         TEXT NOT NULL,
    description   TEXT,
    category_id   INTEGER,
    priority      TEXT NOT NULL DEFAULT 'P2',     -- P0/P1/P2/P3
    status        TEXT NOT NULL DEFAULT 'open',   -- open/assigned/processing/pending/resolved/closed/rejected
    submitter_id  INTEGER NOT NULL,
    assignee_id   INTEGER,
    dept_id       INTEGER,
    sla_deadline  TEXT,
    resolved_at   TEXT,
    closed_at     TEXT,
    deleted_at    TEXT,
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_tickets_status_priority ON tickets(status, priority);
CREATE INDEX IF NOT EXISTS idx_tickets_submitter       ON tickets(submitter_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_assignee        ON tickets(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_tickets_dept            ON tickets(dept_id, status);

CREATE TABLE IF NOT EXISTS ticket_comments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id   INTEGER NOT NULL,
    user_id     INTEGER NOT NULL,
    content     TEXT NOT NULL,
    attachments TEXT,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ticket_comments_ticket ON ticket_comments(ticket_id, created_at);

CREATE TABLE IF NOT EXISTS ticket_events (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id  INTEGER NOT NULL,
    actor_id   INTEGER NOT NULL,
    action     TEXT NOT NULL,   -- create/assign/transfer/comment/status_change/close
    from_value TEXT,
    to_value   TEXT,
    remark     TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ticket_events_ticket ON ticket_events(ticket_id, created_at);
