import { startTransition, useState } from 'react';
import { Button, Segmented, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CheckOutlined, ReloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAppTime } from '@/utils/time';
import { type NotificationItem, notificationApi } from '@/api/notifications';
import { kindLabels } from '@/components/NotificationBell';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import TableShell from '@/components/TableShell';

const kindColors: Record<string, string> = {
  ticket_arrived: 'blue', ticket_assist: 'purple', ticket_assigned: 'orange', ticket_status: 'green', ticket_urge: 'red',
};

export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const navigate = useNavigate();
  const { format } = useAppTime();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['notifications', 'page', page, pageSize, filter],
    queryFn: () => notificationApi.list({ page, page_size: pageSize, unread_only: filter === 'unread' }),
  });
  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['notification-summary'] });
  };
  const readOne = useMutation({ mutationFn: notificationApi.read, onSuccess: refreshAll });
  const readAll = useMutation({ mutationFn: notificationApi.readAll, onSuccess: refreshAll });

  const open = (item: NotificationItem) => {
    if (!item.is_read) readOne.mutate(item.id);
    if (item.link) startTransition(() => navigate(item.link!));
  };

  const columns: ColumnsType<NotificationItem> = [
    { title: '类型', dataIndex: 'kind', width: 110, render: (kind) =>
      <Tag color={kindColors[kind]}>{kindLabels[kind] || '消息'}</Tag> },
    { title: '内容', render: (_, item) => (
      <button className="entity-link" onClick={() => open(item)}>
        <span className={item.is_read ? '' : 'notify-unread-text'}>
          {!item.is_read && <i className="notify-dot" />}{item.title}
        </span>
        {item.content && <small>{item.content}</small>}
      </button>
    ) },
    { title: '时间', dataIndex: 'created_at', width: 160, render: (value) => format(value) },
    { title: '操作', width: 100, render: (_, item) => item.is_read
      ? <span className="subtle-text">已读</span>
      : <Button type="link" size="small" onClick={() => readOne.mutate(item.id)}>标为已读</Button> },
  ];

  return <>
    <PageHeader eyebrow="个人中心" title="消息中心"
      description="部门工单到达、协助邀请、指派与进度变化都会通知到这里。"
      actions={<Button icon={<CheckOutlined />} loading={readAll.isPending}
        onClick={() => readAll.mutate()}>全部标为已读</Button>} />
    <TableShell toolbar={<>
      <div className="table-toolbar-left">
        <Segmented value={filter} onChange={(value) => { setFilter(value as 'all' | 'unread'); setPage(1); }}
          options={[{ value: 'all', label: '全部' }, { value: 'unread', label: '未读' }]} />
      </div>
      <div className="table-toolbar-right">
        <span className="subtle-text">共 {query.data?.total || 0} 条</span>
        <Button icon={<ReloadOutlined />} onClick={() => query.refetch()}>刷新</Button>
      </div>
    </>}>
      <Table<NotificationItem> rowKey="id" size="middle" loading={query.isLoading}
        columns={columns} dataSource={query.data?.items || []}
        locale={{ emptyText: <DataEmpty title="暂无消息" description="有新的工单动态时会在这里提醒你" /> }}
        pagination={{ current: page, pageSize, total: query.data?.total || 0, showSizeChanger: true,
          onChange: (nextPage, size) => { setPage(nextPage); setPageSize(size); } }} />
    </TableShell>
  </>;
}
