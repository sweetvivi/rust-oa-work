-- AI 渠道 & 探测日志 (SQLite)

CREATE TABLE IF NOT EXISTS ai_channels (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    name               TEXT NOT NULL,
    type               TEXT NOT NULL DEFAULT 'openai',
    category           TEXT NOT NULL DEFAULT 'proxy',
    status             INTEGER NOT NULL DEFAULT 1,  -- 1 启用 0 禁用 2 自动禁用 3 测试中
    base_url           TEXT NOT NULL,
    key_encrypted      TEXT NOT NULL,
    weight             INTEGER NOT NULL DEFAULT 0,
    priority           INTEGER NOT NULL DEFAULT 0,
    group_tag          TEXT NOT NULL DEFAULT 'default',
    test_model         TEXT,
    models             TEXT,           -- JSON 字符串
    model_mapping      TEXT,           -- JSON 字符串
    extra_headers      TEXT,           -- JSON 字符串
    settings           TEXT,           -- JSON 字符串
    test_time          TEXT,
    response_time_ms   INTEGER NOT NULL DEFAULT 0,
    balance            NUMERIC NOT NULL DEFAULT 0,
    balance_updated_at TEXT,
    fail_count         INTEGER NOT NULL DEFAULT 0,
    owner_user_id      INTEGER,        -- 维护人
    contact_name       TEXT,
    contact_phone      TEXT,
    contact_email      TEXT,
    contact_wechat     TEXT,
    remark             TEXT,
    deleted_at         TEXT,
    created_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_aic_status   ON ai_channels(status);
CREATE INDEX IF NOT EXISTS idx_aic_type_cat ON ai_channels(type, category);
CREATE INDEX IF NOT EXISTS idx_aic_owner    ON ai_channels(owner_user_id);

CREATE TABLE IF NOT EXISTS ai_channel_test_logs (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id       INTEGER NOT NULL,
    test_model       TEXT,
    endpoint         TEXT,
    success          INTEGER NOT NULL,
    http_status      INTEGER,
    latency_ms       INTEGER NOT NULL,
    error            TEXT,
    request_snippet  TEXT,
    response_snippet TEXT,
    created_at       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_actl_channel ON ai_channel_test_logs(channel_id, created_at);
