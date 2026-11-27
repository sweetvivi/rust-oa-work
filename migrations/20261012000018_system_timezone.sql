-- 全站显示时区。时间仍按 UTC 写入，页面按这里的偏移展示。
CREATE TABLE IF NOT EXISTS system_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO system_settings(key, value) VALUES ('timezone', '+08:00');
