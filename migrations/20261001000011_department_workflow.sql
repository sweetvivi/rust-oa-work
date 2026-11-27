-- 部门职位与工单部门方向（只追加字段，兼容现有 SQLite 数据）

-- 职位可归属部门；NULL 表示公司级通用职位
ALTER TABLE positions ADD COLUMN dept_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_positions_dept
    ON positions(dept_id, status, sort);

-- 工单明确“提交部门 -> 受理部门”
ALTER TABLE tickets ADD COLUMN submit_dept_id INTEGER;
ALTER TABLE tickets ADD COLUMN target_dept_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_tickets_submit_dept
    ON tickets(submit_dept_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_target_dept
    ON tickets(target_dept_id, status, created_at);

-- 旧 dept_id 视为受理部门；提交部门优先取提交人的默认部门
UPDATE tickets
SET submit_dept_id = COALESCE(
        submit_dept_id,
        (SELECT primary_dept_id FROM users WHERE users.id = tickets.submitter_id),
        dept_id
    ),
    target_dept_id = COALESCE(target_dept_id, dept_id)
WHERE submit_dept_id IS NULL OR target_dept_id IS NULL;
