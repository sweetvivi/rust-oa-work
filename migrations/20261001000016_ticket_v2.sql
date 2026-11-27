-- 问题工单 v2：状态精简为 进行中 / 待确认 / 已完成，新增参与人

CREATE TABLE IF NOT EXISTS ticket_participants (
    ticket_id    INTEGER NOT NULL,
    user_id      INTEGER NOT NULL,
    dept_id      INTEGER,                 -- 以哪个部门身份参与
    action_count INTEGER NOT NULL DEFAULT 1,
    first_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (ticket_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_ticket_participants_user ON ticket_participants(user_id, ticket_id);

-- 流水记录操作人当时代表的部门
ALTER TABLE ticket_events ADD COLUMN actor_dept_id INTEGER;

-- 旧状态映射
UPDATE tickets SET status = 'processing'
 WHERE status IN ('open', 'assigned', 'pending', 'rejected');

-- 回填参与人：历史处理操作人 + 原经办人
INSERT OR IGNORE INTO ticket_participants (ticket_id, user_id, action_count, first_at, last_at)
SELECT e.ticket_id, e.actor_id, COUNT(*), MIN(e.created_at), MAX(e.created_at)
  FROM ticket_events e
 WHERE e.action NOT IN ('create', 'comment')
 GROUP BY e.ticket_id, e.actor_id;
INSERT OR IGNORE INTO ticket_participants (ticket_id, user_id, action_count, first_at, last_at)
SELECT id, assignee_id, 1, updated_at, updated_at FROM tickets WHERE assignee_id IS NOT NULL;

-- 参与部门：优先处理部门，其次协助部门，最后主部门
UPDATE ticket_participants SET dept_id = COALESCE(
    (SELECT ud.dept_id FROM user_dept ud INNER JOIN tickets t ON t.id = ticket_participants.ticket_id
      WHERE ud.user_id = ticket_participants.user_id AND ud.dept_id = t.target_dept_id),
    (SELECT ud.dept_id FROM user_dept ud INNER JOIN ticket_assist_depts ad
        ON ad.dept_id = ud.dept_id AND ad.ticket_id = ticket_participants.ticket_id
      WHERE ud.user_id = ticket_participants.user_id LIMIT 1),
    (SELECT primary_dept_id FROM users WHERE id = ticket_participants.user_id))
 WHERE dept_id IS NULL;
