-- 供应商、平台、代理、充值、兑换码这些原来写在浏览器里的资料改存服务器。

CREATE TABLE IF NOT EXISTS desk_docs (
    bucket     TEXT NOT NULL,
    doc_id     TEXT NOT NULL,
    sort       INTEGER NOT NULL DEFAULT 0,
    doc        TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (bucket, doc_id)
);
CREATE INDEX IF NOT EXISTS idx_desk_docs_bucket_sort ON desk_docs(bucket, sort, doc_id);
