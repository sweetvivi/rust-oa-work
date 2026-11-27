import { useState } from 'react';
import {
  Alert, App as AntApp, Avatar, Button, Col, Descriptions, Drawer, Empty, Row, Space, Spin, Steps, Tag, Timeline, Tooltip,
} from 'antd';
import {
  BellOutlined, CheckOutlined, EditOutlined, MessageOutlined, PlusOutlined, RollbackOutlined, TeamOutlined, UserAddOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppTime } from '@/utils/time';
import { priorityMap, type TicketEvent, ticketApi, ticketStatusMap } from '@/api/tickets';
import StatusDot from '@/components/StatusDot';
import AssistModal from './AssistModal';
import ProgressModal from './ProgressModal';
import TextActionModal, { type TextAction } from './TextActionModal';
import { progressColors, progressIcons, systemEventIcons } from './progressIcons';

interface Props { ticketId: number | null; onClose: () => void; onChanged: () => void; }

const legacyStatus: Record<string, string> = {
  open: '已提交', assigned: '已受理', processing: '处理中', pending: '暂缓',
  resolved: '待确认', closed: '已完成', rejected: '已退回',
};
const actionTitles: Record<string, string> = {
  create: '发起工单', join: '参与处理', complete: '标记完成', confirm: '确认完成', reopen: '反馈未解决',
  comment: '补充说明', urge: '催办', assist_invite: '邀请协助', status_change: '状态变更', assign: '分派',
};

function eventLine(e: TicketEvent): string | null {
  if (e.action === 'create' || e.action === 'assist_invite') return e.to_value;
  if (e.action === 'status_change') return `${legacyStatus[e.from_value || ''] || e.from_value} → ${legacyStatus[e.to_value || ''] || e.to_value}`;
  return null;
}

function eventDot(e: TicketEvent) {
  const custom = e.action === 'progress';
  const meta = custom ? null : systemEventIcons[e.action] || systemEventIcons.comment;
  const color = progressColors[(custom ? e.color : meta?.color) || 'gray'] || progressColors.gray;
  const icon = custom ? progressIcons[e.icon || 'flag']?.icon : meta?.icon;
  return <span className="timeline-icon" style={{ color }}>{icon}</span>;
}

export default function TicketDetail({ ticketId, onClose, onChanged }: Props) {
  const qc = useQueryClient();
  const { message } = AntApp.useApp();
  const { format, isPast } = useAppTime();
  const [progressOpen, setProgressOpen] = useState(false);
  const [assistOpen, setAssistOpen] = useState(false);
  const [textAction, setTextAction] = useState<TextAction | null>(null);
  const id = ticketId || 0;
  const detail = useQuery({ queryKey: ['ticket-detail', id], queryFn: () => ticketApi.detail(id), enabled: id > 0 });
  const events = useQuery({ queryKey: ['ticket-events', id], queryFn: () => ticketApi.events(id), enabled: id > 0 });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['ticket-detail', id] });
    qc.invalidateQueries({ queryKey: ['ticket-events', id] });
    onChanged();
  };
  /** 执行操作并刷新 */
  const act = (fn: () => Promise<unknown>, done: string) => async () => { await fn(); message.success(done); refresh(); };
  /** 文本弹窗操作：把输入内容传给接口 */
  const actText = (fn: (content: string) => Promise<unknown>, done: string) =>
    async (content: string) => { await fn(content); message.success(done); refresh(); };
  const t = detail.data;

  const body = () => {
    if (!t) return detail.isLoading ? <div className="route-loading"><Spin /></div> : <Empty description="工单不存在或无权查看" />;
    const p = t.perms;
    const status = ticketStatusMap[t.status] || ticketStatusMap.processing;
    const active = t.participants.filter((x) => x.action_count > 0);
    const step = t.status === 'closed' ? 3 : t.status === 'resolved' ? 2 : active.length ? 1 : 0;
    const overdue = t.sla_deadline && t.status === 'processing' && isPast(t.sla_deadline);
    const hint = t.status === 'resolved'
      ? (p.is_submitter ? '处理人已标记完成，请确认问题是否解决' : '等待发起人确认')
      : t.status === 'closed' ? '发起人已确认完成'
        : active.length ? `${active.length} 人正在处理` : '等待处理部门成员参与处理';

    return <>
      <section className="ticket-pipeline">
        <div className="ticket-pipeline-heading">
          <div><strong><StatusDot label={status.label} tone={status.tone} /></strong>
            <span>{hint}</span></div>
          {t.progress_label && <Tag color={t.progress_color === 'gray' ? 'default' : t.progress_color || 'blue'}
            icon={progressIcons[t.progress_icon || 'flag']?.icon}>最新进展：{t.progress_label}</Tag>}
        </div>
        <Steps size="small" current={step} status={t.status === 'closed' ? 'finish' : 'process'} responsive
          items={[{ title: '已发起' }, { title: '处理中' }, { title: '待确认' }, { title: '已完成' }]} />
        {p.can_handle && !p.is_participant && <Alert className="join-banner" type="info" showIcon
          message="你可以参与处理这张工单"
          description="参与后会出现在参与人名单里，可以更新进度、邀请协助、标记完成；也可以直接点“更新进度”，写进度即自动参与。"
          action={<Button type="primary" icon={<UserAddOutlined />} onClick={act(() => ticketApi.join(id), '你已参与处理')}>参与处理</Button>} />}
        {!p.can_handle && t.status === 'processing' && <Alert className="join-banner" type="warning" showIcon
          message={p.is_submitter ? '你是发起人，等待处理部门参与' : '你暂时不能参与处理'}
          description={`只有处理部门（${t.target_dept_name || '—'}）${t.assist_dept_names ? `、协助部门（${t.assist_dept_names}）` : ''}的成员，或被邀请的人可以参与处理。${p.is_submitter ? '你可以补充说明或催办。' : ''}`} />}
        {/* 参与入口只在蓝色提示框里：参与是一次性操作（后端重复调用会报「你已参与该工单」），
            且「更新进度」本身就等于参与（add_progress 会 touch_participant），
            因此操作排里不再重复放一个「参与处理」按钮。 */}
        <div className="ticket-actions">
          {p.can_handle && <Button type={p.is_participant ? 'primary' : 'default'} icon={<EditOutlined />}
            onClick={() => setProgressOpen(true)}>更新进度</Button>}
          {p.can_handle && <Button icon={<TeamOutlined />} onClick={() => setAssistOpen(true)}>邀请协助</Button>}
          {p.can_handle && <Button icon={<CheckOutlined />} onClick={() => setTextAction({
            title: '标记完成', okText: '提交给发起人确认', placeholder: '处理结果说明（可选）',
            run: actText((c) => ticketApi.complete(id, c), '已提交发起人确认'),
          })}>标记完成</Button>}
          {p.can_confirm && <Button type="primary" icon={<CheckOutlined />} onClick={() => setTextAction({
            title: '确认完成', okText: '确认完成', placeholder: '评价或备注（可选）',
            run: actText((c) => ticketApi.confirm(id, c), '工单已完成'),
          })}>确认完成</Button>}
          {p.can_reopen && <Button danger icon={<RollbackOutlined />} onClick={() => setTextAction({
            title: t.status === 'closed' ? '重新打开' : '未解决', okText: '退回处理', placeholder: '请说明哪里还没解决（必填）',
            required: true, danger: true, run: actText((c) => ticketApi.reopen(id, c), '已退回给处理人'),
          })}>{t.status === 'closed' ? '重新打开' : '未解决'}</Button>}
          {p.can_urge && <Button icon={<BellOutlined />} onClick={() => setTextAction({
            title: '催办', okText: '发送催办', placeholder: '留言（可选）',
            run: actText((c) => ticketApi.urge(id, c), '已催办'),
          })}>催办</Button>}
          <Button icon={<MessageOutlined />} onClick={() => setTextAction({
            title: '补充说明', okText: '提交', placeholder: '补充问题信息或回复', required: true,
            run: actText((c) => ticketApi.comment(id, c), '已补充说明'),
          })}>补充说明</Button>
        </div>
      </section>

      <Row gutter={16}>
        <Col xs={24} lg={15}>
          <section className="ticket-block">
            <div className="section-heading"><strong>问题描述</strong></div>
            <p className="ticket-description">{t.description || '未填写描述'}</p>
          </section>
          <section className="ticket-timeline">
            <div className="section-heading timeline-heading">
              <div><strong>处理进展</strong><span>谁更新了进度，谁就是参与人</span></div>
              {p.can_handle && <Button size="small" type="primary" ghost icon={<PlusOutlined />}
                onClick={() => setProgressOpen(true)}>更新进度</Button>}
            </div>
            {events.data?.length ? <Timeline items={events.data.map((e) => {
              const custom = e.action === 'progress';
              const line = eventLine(e);
              return {
                dot: eventDot(e),
                children: <div className={custom ? 'timeline-event custom' : 'timeline-event'}>
                  <div className="timeline-actor">
                    <strong>{e.actor_name || `用户 #${e.actor_id}`}</strong>
                    {e.actor_dept_name && <span>{e.actor_dept_name}</span>}
                    {custom
                      ? <Tag color={e.color === 'gray' ? 'default' : e.color || 'blue'}>{e.title}</Tag>
                      : <em>{actionTitles[e.action] || e.action}</em>}
                  </div>
                  {line && <span>{line}</span>}
                  {e.remark && <p className="timeline-content">{e.remark}</p>}
                  <small>{format(e.created_at)}</small>
                </div>,
              };
            })} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无进展" />}
          </section>
        </Col>
        <Col xs={24} lg={9}>
          <section className="ticket-block">
            <Descriptions column={1} size="small" colon={false} className="ticket-side">
              <Descriptions.Item label="发起人">{t.submitter_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="发起部门">{t.submit_dept_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="处理部门"><strong>{t.target_dept_name || '—'}</strong></Descriptions.Item>
              <Descriptions.Item label="协助部门">{t.assist_dept_names || '无'}</Descriptions.Item>
              <Descriptions.Item label="紧急程度">
                <Tag color={priorityMap[t.priority]?.color}>{priorityMap[t.priority]?.label}</Tag></Descriptions.Item>
              <Descriptions.Item label="期望完成">
                <span className={overdue ? 'text-danger' : ''}>{format(t.sla_deadline, 'MM-DD HH:mm')}{overdue ? '（已超时）' : ''}</span>
              </Descriptions.Item>
              <Descriptions.Item label="分类">{t.category_name || '未分类'}</Descriptions.Item>
              <Descriptions.Item label="发起时间">{format(t.created_at)}</Descriptions.Item>
            </Descriptions>
          </section>
          <section className="ticket-block">
            <div className="section-heading"><strong>参与人（{active.length}）</strong></div>
            {t.participants.length ? <div className="participant-list">{t.participants.map((x) => (
              <div key={x.user_id} className="participant-item">
                <Avatar size={30}>{(x.name || '?').slice(0, 1)}</Avatar>
                <div className="entity-copy">
                  <strong>{x.name || `用户 #${x.user_id}`}</strong>
                  <span>{x.dept_name || '—'} · {x.action_count > 0 ? `参与 ${x.action_count} 次` : '已邀请，未处理'}</span>
                </div>
                <Tooltip title={`首次 ${format(x.first_at, 'MM-DD HH:mm')}`}>
                  <small>{format(x.last_at, 'MM-DD HH:mm')}</small>
                </Tooltip>
              </div>))}</div>
              : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有人参与处理" />}
          </section>
        </Col>
      </Row>
      <ProgressModal ticketId={t.id} open={progressOpen} onClose={() => setProgressOpen(false)} onDone={refresh} />
      <AssistModal ticket={t} open={assistOpen} onClose={() => setAssistOpen(false)} onDone={refresh} />
    </>;
  };

  return (
    <Drawer width={980} open={id > 0} onClose={onClose} destroyOnClose
      title={t ? <Space><span>{t.title}</span><Tag>{t.ticket_no}</Tag></Space> : '工单详情'}>
      {body()}
      <TextActionModal action={textAction} onClose={() => setTextAction(null)} />
    </Drawer>
  );
}
