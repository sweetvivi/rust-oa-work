import { useState } from 'react';
import {
  App as AntApp, Button, Descriptions, Drawer, Empty, Form, Input, Segmented,
  Space, Table, Tabs, Tag, Timeline, Tooltip, Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppTime } from '@/utils/time';
import {
  type Channel, type MaintLog, type TestLog, channelApi, opsStatusMap, parseModels,
} from '@/api/channels';
import StatusDot from '@/components/StatusDot';
import { useUserStore } from '@/store/user';

export const triggerLabels: Record<string, string> = { manual: '手动', batch: '批量', auto: '定时' };

const actionMeta: Record<string, { label: string; color: string }> = {
  create: { label: '创建', color: 'blue' },
  update: { label: '编辑', color: 'blue' },
  enable: { label: '启用', color: 'green' },
  disable: { label: '停用', color: 'gray' },
  auto_disable: { label: '自动禁用', color: 'red' },
  auto_enable: { label: '自动恢复', color: 'green' },
  key_rotate: { label: '换密钥', color: 'orange' },
  ops_status: { label: '运营', color: 'purple' },
  delete: { label: '删除', color: 'red' },
  note: { label: '维护记录', color: 'cyan' },
};

interface Props {
  channel: Channel | null;
  onClose: () => void;
  onTest: (id: number) => void;
  testing: boolean;
}

export default function ChannelDetail({ channel, onClose, onTest, testing }: Props) {
  const [tab, setTab] = useState('overview');
  return (
    <Drawer width={760} open={Boolean(channel)} onClose={onClose} destroyOnClose
      title={channel ? <Space>{channel.name}
        <Tag color={opsStatusMap[channel.ops_status]?.color}>{opsStatusMap[channel.ops_status]?.label}</Tag></Space> : ''}
      extra={channel && <Button icon={<ThunderboltOutlined />} loading={testing}
        onClick={() => onTest(channel.id)}>立即测试</Button>}>
      {channel && <Tabs activeKey={tab} onChange={setTab} items={[
        { key: 'overview', label: '概览', children: <Overview channel={channel} /> },
        { key: 'tests', label: '测试日志', children: <TestLogs channelId={channel.id} /> },
        { key: 'maint', label: '维护日志', children: <MaintLogs channel={channel} /> },
      ]} />}
    </Drawer>
  );
}

function Overview({ channel }: { channel: Channel }) {
  const models = parseModels(channel.models);
  const { format } = useAppTime();
  const rate = channel.tests_24h ? Math.round((channel.success_24h / channel.tests_24h) * 100) : null;
  const time = (v: string | null) => format(v);
  return <>
    <Descriptions column={2} size="small" bordered>
      <Descriptions.Item label="类型">{channel.type}</Descriptions.Item>
      <Descriptions.Item label="分组">{channel.group_tag}</Descriptions.Item>
      <Descriptions.Item label="Base URL" span={2}>{channel.base_url}</Descriptions.Item>
      <Descriptions.Item label="倍率">{channel.rate_multiplier}×</Descriptions.Item>
      <Descriptions.Item label="优先级 / 权重">{channel.priority} / {channel.weight}</Descriptions.Item>
      <Descriptions.Item label="测试模型">{channel.test_model || '默认'}</Descriptions.Item>
      <Descriptions.Item label="最近响应">{channel.response_time_ms ? `${channel.response_time_ms} ms` : '—'}</Descriptions.Item>
      <Descriptions.Item label="24h 测试">{channel.tests_24h} 次</Descriptions.Item>
      <Descriptions.Item label="24h 成功率">{rate === null ? '—' : `${rate}%`}</Descriptions.Item>
      <Descriptions.Item label="维护人">{channel.owner_name || '未指定'}</Descriptions.Item>
      <Descriptions.Item label="联系人">{[channel.contact_name, channel.contact_phone].filter(Boolean).join(' · ') || '—'}</Descriptions.Item>
      <Descriptions.Item label="上线时间">{time(channel.online_at)}</Descriptions.Item>
      <Descriptions.Item label="运营变更">{time(channel.ops_updated_at)}</Descriptions.Item>
      <Descriptions.Item label="运营说明" span={2}>{channel.ops_note || '—'}</Descriptions.Item>
      <Descriptions.Item label="备注" span={2}>{channel.remark || '—'}</Descriptions.Item>
    </Descriptions>
    <Typography.Title level={5} style={{ marginTop: 20 }}>支持模型（{models.length}）</Typography.Title>
    {models.length
      ? <div className="model-tags">{models.map((m) => <Tag key={m}>{m}</Tag>)}</div>
      : <Typography.Text type="secondary">未配置模型清单</Typography.Text>}
  </>;
}

function TestLogs({ channelId }: { channelId: number }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<'all' | '1' | '0'>('all');
  const query = useQuery({
    queryKey: ['channel-test-logs', channelId, page, result],
    queryFn: () => channelApi.testLogs(channelId, {
      page, page_size: 15, success: result === 'all' ? undefined : Number(result),
    }),
  });
  const { format } = useAppTime();
  const columns: ColumnsType<TestLog> = [
    { title: '时间', dataIndex: 'created_at', width: 130, render: (v) => format(v, 'MM-DD HH:mm:ss') },
    { title: '结果', dataIndex: 'success', width: 80, render: (v) =>
      <StatusDot label={v ? '成功' : '失败'} tone={v ? 'success' : 'danger'} /> },
    { title: '模型', dataIndex: 'test_model', width: 150, ellipsis: true },
    { title: '耗时', dataIndex: 'latency_ms', width: 80, render: (v) => `${v} ms` },
    { title: 'HTTP', dataIndex: 'http_status', width: 64, render: (v) => v || '—' },
    { title: '测试人', width: 110, render: (_, r) => <div className="entity-copy">
      <strong>{r.tester_name || '系统'}</strong><span>{triggerLabels[r.trigger_type] || r.trigger_type}</span></div> },
    { title: '错误 / 响应', render: (_, r) => {
      const text = r.success ? r.response_snippet : r.error;
      return text ? <Tooltip title={<pre className="log-pre">{text}</pre>}>
        <span className={r.success ? 'subtle-text' : 'text-danger'}>{text.slice(0, 40)}</span></Tooltip> : '—';
    } },
  ];
  return <>
    <Segmented style={{ marginBottom: 12 }} value={result}
      onChange={(v) => { setResult(v as 'all' | '1' | '0'); setPage(1); }}
      options={[{ value: 'all', label: '全部' }, { value: '1', label: '成功' }, { value: '0', label: '失败' }]} />
    <Table<TestLog> rowKey="id" size="small" loading={query.isLoading} columns={columns}
      dataSource={query.data?.items || []} scroll={{ x: 720 }}
      pagination={{ current: page, pageSize: 15, total: query.data?.total || 0, onChange: setPage, showSizeChanger: false }} />
  </>;
}

function MaintLogs({ channel }: { channel: Channel }) {
  const { format } = useAppTime();
  const [adding, setAdding] = useState(false);
  const [form] = Form.useForm<{ summary: string; detail?: string }>();
  const { message } = AntApp.useApp();
  const qc = useQueryClient();
  const user = useUserStore((s) => s.user);
  const hasPerm = useUserStore((s) => s.hasPerm);
  const canAdd = hasPerm('ai_channel.sensitive_write') || channel.owner_user_id === user?.user_id;
  const query = useQuery({
    queryKey: ['channel-maint-logs', channel.id],
    queryFn: () => channelApi.maintLogs(channel.id, { page: 1, page_size: 100 }),
  });
  const add = useMutation({
    mutationFn: (values: { summary: string; detail?: string }) => channelApi.addMaintLog(channel.id, values),
    onSuccess: () => {
      message.success('维护记录已添加');
      form.resetFields();
      setAdding(false);
      qc.invalidateQueries({ queryKey: ['channel-maint-logs', channel.id] });
    },
  });
  const items = query.data?.items || [];
  return <>
    {canAdd && (adding
      ? <Form form={form} layout="vertical" className="maint-form" onFinish={(v) => add.mutate(v)}>
        <Form.Item name="summary" label="维护摘要" rules={[{ required: true, whitespace: true, message: '请输入摘要' }, { max: 200 }]}>
          <Input placeholder="如：上游续费 3 个月 / 联系供应商扩容" />
        </Form.Item>
        <Form.Item name="detail" label="详细说明"><Input.TextArea rows={3} maxLength={2000} /></Form.Item>
        <Space><Button type="primary" htmlType="submit" loading={add.isPending}>保存</Button>
          <Button onClick={() => setAdding(false)}>取消</Button></Space>
      </Form>
      : <Button icon={<PlusOutlined />} style={{ marginBottom: 16 }} onClick={() => setAdding(true)}>添加维护记录</Button>)}
    {items.length === 0 && !query.isLoading
      ? <Empty description="暂无维护日志" />
      : <Timeline items={items.map((log: MaintLog) => {
        const meta = actionMeta[log.action] || { label: log.action, color: 'gray' };
        return {
          color: meta.color,
          children: <div className="maint-log">
            <div><Tag color={meta.color === 'gray' ? 'default' : meta.color}>{meta.label}</Tag><strong>{log.summary}</strong></div>
            {log.detail && <pre className="log-pre">{log.detail}</pre>}
            <small>{log.actor_name || '系统'} · {format(log.created_at)}</small>
          </div>,
        };
      })} />}
  </>;
}
