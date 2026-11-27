-- 工单协助部门 + 站内信通知

-- 工单协助部门（多个）；归属部门仍为 tickets.target_dept_id
CREATE TABLE IF NOT EXISTS ticket_assist_depts (
    ticket_id INTEGER NOT NULL,
    dept_id   INTEGER NOT NULL,
    PRIMARY KEY (ticket_id, dept_id)
);
CREATE INDEX IF NOT EXISTS idx_ticket_assist_dept ON ticket_assist_depts(dept_id);

-- 站内信：每个接收人一条记录，便于独立已读
CREATE TABLE IF NOT EXISTS notifications (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'system',  -- ticket_arrived / ticket_assist / ticket_assigned / ticket_status / system
    title      TEXT NOT NULL,
    content    TEXT,
    link       TEXT,
    ref_id     INTEGER,
    is_read    INTEGER NOT NULL DEFAULT 0,
    read_at    TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, id);
