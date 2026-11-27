-- 工单自定义进度：流水可带自定义状态名、图标、颜色；工单记录最新自定义进度

-- action = progress 时：title 为自定义状态名，remark 为进度内容
ALTER TABLE ticket_events ADD COLUMN title TEXT;
ALTER TABLE ticket_events ADD COLUMN icon TEXT;
ALTER TABLE ticket_events ADD COLUMN color TEXT;

-- 最新一条自定义进度，便于列表直接展示
ALTER TABLE tickets ADD COLUMN progress_label TEXT;
ALTER TABLE tickets ADD COLUMN progress_icon TEXT;
ALTER TABLE tickets ADD COLUMN progress_color TEXT;
ALTER TABLE tickets ADD COLUMN progress_at TEXT;
