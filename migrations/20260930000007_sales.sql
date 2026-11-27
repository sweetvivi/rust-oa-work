-- 销售订单 —— 销售报表的分组式聚合基于本表 (SQLite)

CREATE TABLE IF NOT EXISTS sales_orders (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    order_no      TEXT NOT NULL UNIQUE,
    customer_id   INTEGER,
    owner_user_id INTEGER NOT NULL,
    dept_id       INTEGER,
    product_line  TEXT,
    amount        NUMERIC NOT NULL DEFAULT 0,
    cost          NUMERIC NOT NULL DEFAULT 0,
    profit        NUMERIC GENERATED ALWAYS AS (amount - cost) STORED,
    pay_status    TEXT NOT NULL DEFAULT 'unpaid',    -- unpaid/partial/paid/refunded
    sign_date     TEXT NOT NULL,                     -- ISO date
    remark        TEXT,
    deleted_at    TEXT,
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sales_owner_date  ON sales_orders(owner_user_id, sign_date);
CREATE INDEX IF NOT EXISTS idx_sales_dept_date   ON sales_orders(dept_id, sign_date);
CREATE INDEX IF NOT EXISTS idx_sales_product     ON sales_orders(product_line, sign_date);
CREATE INDEX IF NOT EXISTS idx_sales_paystatus   ON sales_orders(pay_status);
