-- AI 渠道运营状态、运营可见范围、测试人、维护日志

-- 运营状态：draft 待上线 / trial 试运行 / online 上线 / paused 暂停 / offline 下线
ALTER TABLE ai_channels ADD COLUMN ops_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE ai_channels ADD COLUMN ops_note TEXT;
ALTER TABLE ai_channels ADD COLUMN ops_updated_by INTEGER;
ALTER TABLE ai_channels ADD COLUMN ops_updated_at TEXT;
ALTER TABLE ai_channels ADD COLUMN online_at TEXT;
CREATE INDEX IF NOT EXISTS idx_aic_ops ON ai_channels(ops_status);

-- AI 运营可见范围：按部门或职位授权
CREATE TABLE IF NOT EXISTS ai_ops_access (
    kind      TEXT NOT NULL,      -- dept / position
    target_id INTEGER NOT NULL,
    PRIMARY KEY (kind, target_id)
);

-- 测试日志：测试人与触发方式
ALTER TABLE ai_channel_test_logs ADD COLUMN tester_id INTEGER;
ALTER TABLE ai_channel_test_logs ADD COLUMN trigger_type TEXT NOT NULL DEFAULT 'manual';

-- 维护日志
CREATE TABLE IF NOT EXISTS ai_channel_maint_logs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id INTEGER NOT NULL,
    actor_id   INTEGER,
    action     TEXT NOT NULL,
    summary    TEXT NOT NULL,
    detail     TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_acml_channel ON ai_channel_maint_logs(channel_id, id);

-- 权限点：查看 AI 运营 / 管理运营（状态与可见范围）
INSERT OR IGNORE INTO permissions (code, name, "group", kind, sort) VALUES
 ('ai_ops.view',   'AI运营查看', 'ai_channel', 'api', 4),
 ('ai_ops.manage', 'AI运营管理', 'ai_channel', 'api', 5);
INSERT OR IGNORE INTO role_permission (role_id, permission_id)
 SELECT 1, id FROM permissions WHERE code IN ('ai_ops.view','ai_ops.manage');
