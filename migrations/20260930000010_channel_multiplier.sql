-- 渠道计费倍率，1.0 表示原价
ALTER TABLE ai_channels ADD COLUMN rate_multiplier REAL NOT NULL DEFAULT 1.0;
