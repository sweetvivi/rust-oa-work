import { useEffect, useState } from 'react';
import { App as AntApp, Avatar, Badge, Button, Input, Segmented, Space, Table, Tabs, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ArrowRightOutlined, EditOutlined, PlusOutlined, ReloadOutlined, UserAddOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useAppTime } from '@/utils/time';
import { priorityMap, type Ticket, type TicketView, ticketApi, ticketStatusMap } from '@/api/tickets';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import StatusDot from '@/components/StatusDot';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';
import CreateDrawer from './CreateDrawer';
import TicketDetail from './TicketDetail';
import { progressIcons } from './progressIcons';

const VIEW_KEY = 'rust_oa_ticket_view';
const views: Array<{ key: TicketView; label: string }> = [
  { key: 'dept', label: '我部门的' },
  { key: 'mine', label: '我参与的' },
  { key: 'initiated', label: '我发起的' },
  { key: 'confirm', label: '待我确认' },
  { key: 'all', label: '全部可见' },
];

export default function TicketsPage() {
  const qc = useQueryClient();
  const hasPerm = useUserStore((s) => s.hasPerm);
  const { format } = useAppTime();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<TicketView>(() => (localStorage.getItem(VIEW_KEY) as TicketView) || 'dept');
  const [status, setStatus] = useState('open');
  const [priority, setPriority] = useState('');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);

  const query = useQuery({
    queryKey: ['tickets', view, status, priority, keyword, page, pageSize],
    queryFn: () => ticketApi.list({ view, status: status || undefined, priority: priority || undefined,
      keyword: keyword || undefined, page, page_size: pageSize }),
  });
  const counts = useQuery({ queryKey: ['tickets', 'counts'], queryFn: ticketApi.counts });

  // 站内信跳转：/tickets?id=N 直接打开详情
  const linkedId = Number(searchParams.get('id')) || 0;
  useEffect(() => {
    if (!linkedId) return;
    setSelected(linkedId);
    setSearchParams({}, { replace: true });
  }, [linkedId, setSearchParams]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['tickets'] });
  const user = useUserStore((s) => s.user);
  const { message } = AntApp.useApp();
  const [joining, setJoining] = useState<number | null>(null);
  /** 列表里直接参与处理，成功后打开详情继续写进度 */
  const join = async (id: number) => {
    setJoining(id);
    try {
      await ticketApi.join(id);
      message.success('你已参与处理，可以开始更新进度');
      refresh();
      setSelected(id);
    } finally {
      setJoining(null);
    }
  };
  const switchView = (v: string) => { setView(v as TicketView); localStorage.setItem(VIEW_KEY, v); setPage(1); };

  const columns: ColumnsType<Ticket> = [
    { title: '工单', width: 250, render: (_, r) => (
      <button className="entity-link" onClick={() => setSelected(r.id)}>
        <span>{r.title}</span><small>{r.ticket_no} · {r.category_name || '未分类'}</small>
      </button>) },
    { title: '状态 / 最新进展', width: 190, render: (_, r) => {
      const s = ticketStatusMap[r.status] || ticketStatusMap.processing;
      return <div className="entity-copy">
        <StatusDot label={s.label} tone={s.tone} />
        {r.progress_label && r.status === 'processing' && <span>
          <Tag bordered={false} className="progress-label-tag" color={r.progress_color === 'gray' ? 'default' : r.progress_color || 'blue'}
            icon={progressIcons[r.progress_icon || 'flag']?.icon}>{r.progress_label}</Tag>
          {r.progress_at && <small className="subtle-text"> {format(r.progress_at, 'MM-DD HH:mm')}</small>}
        </span>}
      </div>;
    } },
    { title: '发起 → 处理', width: 195, render: (_, r) => <div className="entity-copy">
      <div className="department-flow"><span>{r.submit_dept_name || '—'}</span><ArrowRightOutlined /><strong>{r.target_dept_name || '—'}</strong>
        {r.assist_dept_names && <Tooltip title={`协助：${r.assist_dept_names}`}><Tag className="assist-tag">+{r.assist_dept_names.split('、').length} 协助</Tag></Tooltip>}
      </div>
      <span>发起人：{r.submitter_name || '—'}</span>
    </div> },
    { title: '参与人', width: 120, render: (_, r) => r.participant_count
      ? <Tooltip title={r.participant_names}><Avatar.Group size="small" max={{ count: 4 }}>
        {(r.participant_names || '').split('、').map((n, i) => <Avatar key={i}>{n.slice(0, 1)}</Avatar>)}
      </Avatar.Group></Tooltip>
      : <span className="subtle-text">待参与</span> },
    { title: '紧急程度', dataIndex: 'priority', width: 90, render: (v) =>
      <Tag color={priorityMap[v]?.color}>{priorityMap[v]?.label || v}</Tag> },
    { title: '更新', dataIndex: 'updated_at', width: 100, render: (v) => format(v, 'MM-DD HH:mm') },
    { title: '操作', width: 110, fixed: 'right', render: (_, r) => {
      if (r.can_join && hasPerm('ticket.write')) {
        return <Button type="primary" size="small" icon={<UserAddOutlined />}
          loading={joining === r.id} onClick={() => join(r.id)}>参与处理</Button>;
      }
      if (r.my_actions > 0 && r.status === 'processing') {
        return <Button size="small" icon={<EditOutlined />} onClick={() => setSelected(r.id)}>更新进度</Button>;
      }
      if (r.status === 'resolved' && r.submitter_id === user?.user_id) {
        return <Button size="small" type="primary" ghost onClick={() => setSelected(r.id)}>去确认</Button>;
      }
      return <Button size="small" type="link" onClick={() => setSelected(r.id)}>查看</Button>;
    } },
  ];

  return <>
    <PageHeader eyebrow="业务管理" title="问题工单"
      description="发起人选择发给哪个部门；处理部门和协助部门成员都可参与，谁更新进度谁就是参与人；处理完由发起人确认。"
      actions={hasPerm('ticket.write') && <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>发起工单</Button>} />
    <TableShell toolbar={<>
      <div className="table-toolbar-left">
        <Input.Search allowClear placeholder="搜索标题或编号" style={{ width: 220 }} onSearch={(v) => { setKeyword(v); setPage(1); }} />
        <Segmented value={status} onChange={(v) => { setStatus(String(v)); setPage(1); }} options={[
          { value: 'open', label: '未完成' }, { value: 'processing', label: '进行中' },
          { value: 'resolved', label: '待确认' }, { value: 'closed', label: '已完成' }, { value: '', label: '全部' }]} />
        <Segmented value={priority} onChange={(v) => { setPriority(String(v)); setPage(1); }} options={[
          { value: '', label: '全部' }, ...Object.entries(priorityMap).map(([value, m]) => ({ value, label: m.label }))]} />
      </div>
      <div className="table-toolbar-right">
        <span className="subtle-text">共 {query.data?.total || 0} 个</span>
        <Button icon={<ReloadOutlined />} onClick={refresh}>刷新</Button>
      </div>
    </>}>
      <Tabs className="table-tabs" activeKey={view} onChange={switchView} items={views.map((v) => ({
        key: v.key,
        label: <Space size={6}>{v.label}<Badge count={counts.data?.[v.key] || 0} size="small"
          color={v.key === 'confirm' ? '#faad14' : undefined} showZero={false} /></Space>,
      }))} />
      <Table<Ticket> rowKey="id" size="middle" loading={query.isLoading} columns={columns}
        dataSource={query.data?.items || []} scroll={{ x: 1055 }} onRow={(r) => ({ onDoubleClick: () => setSelected(r.id) })}
        locale={{ emptyText: <DataEmpty title="暂无工单" description="切换上方视角或状态查看其他工单"
          action={hasPerm('ticket.write') ? <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>发起工单</Button> : undefined} /> }}
        pagination={{ current: page, pageSize, total: query.data?.total || 0, showSizeChanger: true,
          onChange: (p, s) => { setPage(p); setPageSize(s); } }} />
    </TableShell>
    <CreateDrawer open={createOpen} onClose={() => setCreateOpen(false)}
      onCreated={(id) => { setCreateOpen(false); refresh(); setSelected(id); }} />
    <TicketDetail ticketId={selected} onClose={() => setSelected(null)} onChanged={refresh} />
  </>;
}
