import { startTransition, useEffect, useRef, useState } from 'react';
import { App as AntApp, Badge, Button, List, Popover, Space, Switch, Tooltip, Typography } from 'antd';
import { BellOutlined, SoundOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAppTime } from '@/utils/time';
import { type NotificationItem, notificationApi } from '@/api/notifications';
import {
  installAudioUnlock, isSoundEnabled, playNotifySound, setSoundEnabled,
} from '@/utils/notifySound';

const POLL_MS = 15000;

export const kindLabels: Record<string, string> = {
  ticket_arrived: '工单到达',
  ticket_assist: '协助邀请',
  ticket_assigned: '指派给我',
  ticket_status: '进度更新',
  ticket_urge: '催办',
  ai_ops: '平台运营',
  system: '系统',
};

export default function NotificationBell() {
  const navigate = useNavigate();
  const { format } = useAppTime();
  const queryClient = useQueryClient();
  const { notification } = AntApp.useApp();
  const [open, setOpen] = useState(false);
  const [sound, setSound] = useState(isSoundEnabled());
  // 已知的最新消息 id；首次加载只记录基线，不提示
  const lastSeenId = useRef<number | null>(null);

  useEffect(() => installAudioUnlock(), []);

  const summary = useQuery({
    queryKey: ['notification-summary'],
    queryFn: notificationApi.summary,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: true,
  });
  const recent = useQuery({
    queryKey: ['notifications', 'recent'],
    queryFn: () => notificationApi.list({ page: 1, page_size: 8 }),
    enabled: open,
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['notification-summary'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };
  const readOne = useMutation({ mutationFn: notificationApi.read, onSuccess: refreshAll });
  const readAll = useMutation({ mutationFn: notificationApi.readAll, onSuccess: refreshAll });

  const openItem = (item: NotificationItem) => {
    if (!item.is_read) readOne.mutate(item.id);
    setOpen(false);
    if (item.link) startTransition(() => navigate(item.link!));
  };

  // 发现新消息：播放提示音 + 右上角弹出提示 + 刷新工单列表
  useEffect(() => {
    const data = summary.data;
    if (!data) return;
    if (lastSeenId.current === null) {
      lastSeenId.current = data.latest_id;
      return;
    }
    if (data.latest_id <= lastSeenId.current) return;
    lastSeenId.current = data.latest_id;
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['tickets'] });
    const latest = data.latest;
    if (!latest) return;
    playNotifySound(latest.kind, Boolean(latest.content?.startsWith('紧急')));
    notification.info({
      key: `notify-${latest.id}`,
      placement: 'topRight',
      icon: <BellOutlined className="notify-toast-icon" />,
      message: latest.title,
      description: latest.content || kindLabels[latest.kind] || '你有一条新消息',
      btn: latest.link
        ? <Button type="primary" size="small" onClick={() => {
          notification.destroy(`notify-${latest.id}`);
          openItem(latest);
        }}>查看</Button>
        : undefined,
    });
  }, [summary.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const unread = summary.data?.unread || 0;
  const panel = (
    <div className="notify-panel">
      <div className="notify-panel-head">
        <Typography.Text strong>消息通知</Typography.Text>
        <Space size={4}>
          <Tooltip title="新消息提示音">
            <span className="notify-sound-toggle">
              <SoundOutlined />
              <Switch size="small" checked={sound} onChange={(checked) => {
                setSound(checked);
                setSoundEnabled(checked);
                if (checked) playNotifySound('ticket_arrived');
              }} />
            </span>
          </Tooltip>
          <Button type="link" size="small" disabled={!unread} loading={readAll.isPending}
            onClick={() => readAll.mutate()}>全部已读</Button>
        </Space>
      </div>
      <List<NotificationItem>
        className="notify-list"
        loading={recent.isLoading}
        dataSource={recent.data?.items || []}
        locale={{ emptyText: '暂无消息' }}
        renderItem={(item) => (
          <List.Item className={item.is_read ? 'notify-item' : 'notify-item unread'} onClick={() => openItem(item)}>
            <div className="notify-item-body">
              <div className="notify-item-title">
                {!item.is_read && <i className="notify-dot" />}
                <span>{item.title}</span>
              </div>
              {item.content && <div className="notify-item-content">{item.content}</div>}
              <small>{kindLabels[item.kind] || '消息'} · {format(item.created_at, 'MM-DD HH:mm')}</small>
            </div>
          </List.Item>
        )}
      />
      <div className="notify-panel-foot">
        <Button type="link" block onClick={() => {
          setOpen(false);
          startTransition(() => navigate('/notifications'));
        }}>查看全部消息</Button>
      </div>
    </div>
  );

  return (
    <Popover trigger="click" placement="bottomRight" open={open} onOpenChange={setOpen}
      content={panel} arrow={false} overlayClassName="notify-popover">
      <Badge count={unread} size="small" overflowCount={99} offset={[-4, 4]}>
        <Button type="text" className="oa-icon-button" aria-label={`消息通知，${unread} 条未读`}
          icon={<BellOutlined />} />
      </Badge>
    </Popover>
  );
}
