-- AI 供应商 → 渠道 → 模型 三级结构

CREATE TABLE IF NOT EXISTS ai_suppliers (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    code          TEXT,
    kind          TEXT NOT NULL DEFAULT 'proxy',    -- official / proxy / self_built / reseller
    website       TEXT,
    status        TEXT NOT NULL DEFAULT 'active',   -- active 合作中 / paused 暂停 / ended 终止
    owner_user_id INTEGER,                          -- 商务负责人
    contact_name  TEXT,
    contact_phone TEXT,
    contact_email TEXT,
    contact_wechat TEXT,
    settlement    TEXT,                             -- prepaid / postpaid / usage
    contract_end  TEXT,
    remark        TEXT,
    deleted_at    TEXT,
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_suppliers_status ON ai_suppliers(status);

ALTER TABLE ai_channels ADD COLUMN supplier_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_aic_supplier ON ai_channels(supplier_id);

CREATE TABLE IF NOT EXISTS ai_channel_models (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id       INTEGER NOT NULL,
    model_name       TEXT NOT NULL,           -- 对外调用名
    upstream_model   TEXT,                    -- 实际发往上游的模型名，空=同名
    model_ratio      REAL NOT NULL DEFAULT 1, -- 模型倍率
    completion_ratio REAL NOT NULL DEFAULT 1, -- 补全倍率
    status           INTEGER NOT NULL DEFAULT 1,
    sort             INTEGER NOT NULL DEFAULT 0,
    remark           TEXT,
    test_time        TEXT,
    test_success     INTEGER,
    latency_ms       INTEGER,
    test_error       TEXT,
    created_at       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (channel_id, model_name)
);

-- 历史渠道归入“未分类供应商”，并沿用第一个渠道的联系人
INSERT INTO ai_suppliers (name, kind, remark, owner_user_id, contact_name, contact_phone, contact_email, contact_wechat)
SELECT '未分类供应商', 'proxy', '由历史渠道自动迁移，可编辑或拆分',
       (SELECT owner_user_id FROM ai_channels WHERE deleted_at IS NULL AND owner_user_id IS NOT NULL ORDER BY id LIMIT 1),
       (SELECT contact_name FROM ai_channels WHERE deleted_at IS NULL AND contact_name <> '' ORDER BY id LIMIT 1),
       (SELECT contact_phone FROM ai_channels WHERE deleted_at IS NULL AND contact_phone <> '' ORDER BY id LIMIT 1),
       (SELECT contact_email FROM ai_channels WHERE deleted_at IS NULL AND contact_email <> '' ORDER BY id LIMIT 1),
       (SELECT contact_wechat FROM ai_channels WHERE deleted_at IS NULL AND contact_wechat <> '' ORDER BY id LIMIT 1)
WHERE EXISTS (SELECT 1 FROM ai_channels);
UPDATE ai_channels SET supplier_id = (SELECT MIN(id) FROM ai_suppliers) WHERE supplier_id IS NULL;

-- models JSON 数组 + model_mapping 映射 拆成模型行
INSERT OR IGNORE INTO ai_channel_models (channel_id, model_name, upstream_model, sort)
SELECT c.id, trim(j.value),
       CASE WHEN json_valid(c.model_mapping)
            THEN json_extract(c.model_mapping, '$."' || trim(j.value) || '"') END,
       j.key
FROM ai_channels c, json_each(CASE WHEN json_valid(c.models) THEN c.models ELSE '[]' END) j
WHERE trim(j.value) <> '';
