import { App as AntApp, Button, Space, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { EditOutlined, ExperimentOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppTime } from '@/utils/time';
import { type Channel, type ChannelModel, channelApi } from '@/api/channels';
import StatusDot from '@/components/StatusDot';
import { useUserStore } from '@/store/user';

/** 渠道下的模型清单：倍率、映射、最近测试结果，可逐个或全部测试 */
export default function ModelPanel({ channel, onEdit }: { channel: Channel; onEdit?: () => void }) {
  const { message } = AntApp.useApp();
  const qc = useQueryClient();
  const canTest = useUserStore((s) => s.hasPerm)('ai_channel.test');
  const { format } = useAppTime();
  const query = useQuery({ queryKey: ['channel-models', channel.id], queryFn: () => channelApi.models(channel.id) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['channel-models', channel.id] });
    qc.invalidateQueries({ queryKey: ['channel-test-logs'] });
  };
  const testOne = useMutation({
    mutationFn: (model: string) => channelApi.testOne(channel.id, { model }),
    onSuccess: (r, model) => { r.success ? message.success(`${model} 测试通过 · ${r.latency_ms} ms`) : message.error(`${model} 测试失败：${r.message}`); refresh(); },
  });
  const testAll = useMutation({
    mutationFn: () => channelApi.testModels(channel.id),
    onSuccess: (r) => { message.info(`模型测试完成：成功 ${r.success} / 失败 ${r.failed}`); refresh(); },
  });

  const columns: ColumnsType<ChannelModel> = [
    { title: '模型', dataIndex: 'model_name', render: (v, r) => <div className="entity-copy">
      <strong>{v}</strong>{r.upstream_model && <span>→ 上游 {r.upstream_model}</span>}</div> },
    { title: '状态', dataIndex: 'status', width: 80, render: (v) => v === 1 ? <Tag color="success">启用</Tag> : <Tag>停用</Tag> },
    { title: '模型倍率', dataIndex: 'model_ratio', width: 90, render: (v) => `${v}×` },
    { title: '补全倍率', dataIndex: 'completion_ratio', width: 90, render: (v) => `${v}×` },
    { title: '实际倍率', width: 90, render: (_, r) => <strong>{+(channel.rate_multiplier * r.model_ratio).toFixed(4)}×</strong> },
    { title: '最近测试', width: 210, render: (_, r) => r.test_time
      ? <Tooltip title={r.test_error || ''}><Space size={6}>
        <StatusDot label={r.test_success ? '通过' : '失败'} tone={r.test_success ? 'success' : 'danger'} />
        <span className="subtle-text">{r.latency_ms} ms · {format(r.test_time, 'MM-DD HH:mm')}</span>
      </Space></Tooltip>
      : <span className="subtle-text">未测试</span> },
    { title: '', width: 60, render: (_, r) => canTest && <Tooltip title="测试此模型">
      <Button type="text" size="small" icon={<ThunderboltOutlined />} aria-label={`测试 ${r.model_name}`}
        loading={testOne.isPending && testOne.variables === r.model_name} onClick={() => testOne.mutate(r.model_name)} />
    </Tooltip> },
  ];

  return <div className="model-panel">
    <div className="model-panel-head">
      <span className="subtle-text">渠道倍率 {channel.rate_multiplier}× · 启用 {channel.model_count} / 共 {channel.model_total} 个模型</span>
      <Space size={6}>
        {onEdit && <Button size="small" type="primary" ghost icon={<EditOutlined />} onClick={onEdit}>编辑模型</Button>}
        {canTest && <Button size="small" icon={<ExperimentOutlined />} loading={testAll.isPending}
          disabled={!channel.model_count} onClick={() => testAll.mutate()}>测试全部模型</Button>}
      </Space>
    </div>
    <Table<ChannelModel> rowKey="id" size="small" loading={query.isLoading} columns={columns}
      dataSource={query.data || []} pagination={(query.data?.length || 0) > 20 ? { pageSize: 20, size: 'small' } : false}
      locale={{ emptyText: onEdit
        ? <Button type="link" onClick={onEdit}>还没有模型，点这里添加</Button>
        : '还没有配置模型' }} />
  </div>;
}
