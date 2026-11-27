import { startTransition, useRef, useState } from 'react';
import { App as AntApp, Button, Space, Spin, Table, Tabs, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ArrowLeftOutlined, HolderOutlined, ReloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { platformColor, platformLabel } from '@/probe';
import { useUserStore } from '@/store/user';
import {
  type PlatformChannel, type PlatformGroupPrice, type PlatformGroupRule, type PlatformKey, type PlatformSite, platformApi,
} from '@/api/platforms';
import DataEmpty from '@/components/DataEmpty';
import { useAppTime } from '@/utils/time';
import { moveItem, useRowFollowDrag } from './rowDrag';
import RedemptionPanel from './Redemptions';
import { isNewapi, syncNewapiDesk } from './syncNewapi';

const CHANNEL_TYPES: Record<number, string> = {
  1: 'OpenAI', 3: 'Azure', 4: 'Ollama', 8: 'Custom', 14: 'Anthropic', 15: 'Baidu', 16: 'Zhipu',
  17: 'Ali', 20: 'OpenRouter', 24: 'Gemini', 25: 'Moonshot', 33: 'AWS', 34: 'Cohere', 35: 'MiniMax',
  40: 'SiliconFlow', 41: 'Vertex AI', 42: 'Mistral', 43: 'DeepSeek', 45: 'VolcEngine', 48: 'xAI',
  57: 'Codex', 58: 'Advanced Custom', 59: 'Sub2API', 60: 'New API',
};

function channelStatus(status: number) {
  if (status === 1) return { text: '启用', color: 'green' };
  if (status === 2) return { text: '手动禁用', color: 'red' };
  if (status === 3) return { text: '自动禁用', color: 'orange' };
  return { text: '未知', color: 'default' };
}

function keyStatus(status: number) {
  if (status === 1) return { text: '启用', color: 'green' };
  if (status === 2) return { text: '禁用', color: 'red' };
  if (status === 3) return { text: '过期', color: 'orange' };
  if (status === 4) return { text: '额度用尽', color: 'orange' };
  return { text: '未知', color: 'default' };
}

function dollars(quota: number | null) {
  if (quota == null) return '—';
  return `$${Number((quota / 500000).toFixed(4))}`;
}

function ratioText(value: number | null) {
  if (value == null) return '—';
  return `${Number(value.toFixed(4))}×`;
}

function GroupWithRatio({ value, groups }: { value: string; groups: PlatformGroupPrice[] }) {
  const names = value.split(',').map((item) => item.trim()).filter(Boolean);
  if (!names.length) return <span className="subtle-text">—</span>;
  return (
    <div className="group-ratio-list">
      {names.map((name) => {
        const ratio = groups.find((item) => item.name === name)?.ratio ?? null;
        return <div key={name}><span>{name}</span>{ratio != null && <strong>{ratioText(ratio)}</strong>}</div>;
      })}
    </div>
  );
}

function DragHandle(props: ReturnType<typeof useRowFollowDrag>) {
  return (
    <span className="row-drag" role="button" aria-label="拖拽排序" title="拖拽调整位置" {...props}>
      <HolderOutlined />
    </span>
  );
}

export default function PlatformDetailPage() {
  const { id: rawId } = useParams();
  const id = Number(rawId);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message } = AntApp.useApp();
  const { format } = useAppTime();
  const [tab, setTab] = useState('channels');
  const [channelPage, setChannelPage] = useState({ page: 1, size: 20 });
  const [keyPage, setKeyPage] = useState({ page: 1, size: 20 });
  const siteRef = useRef<PlatformSite | null>(null);
  const channelPageRef = useRef(channelPage);
  const keyPageRef = useRef(keyPage);
  channelPageRef.current = channelPage;
  keyPageRef.current = keyPage;

  const canOpen = useUserStore((state) => state.hasPerm)('platform.ops');
  const query = useQuery({
    queryKey: ['platform', id],
    queryFn: () => platformApi.get(id),
    enabled: id > 0 && canOpen,
  });
  siteRef.current = query.data ?? null;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['platform', id] });
    qc.invalidateQueries({ queryKey: ['platforms'] });
  };
  const saveRows = async (kind: 'channels' | 'keys' | 'groups', rows: PlatformChannel[] | PlatformKey[] | PlatformGroupPrice[]) => {
    const site = siteRef.current;
    if (!site) return;
    await platformApi.order(site.id, kind, rows);
    refresh();
  };
  const channelDrag = useRowFollowDrag((from, to) => {
    const site = siteRef.current;
    if (!site) return;
    const start = (channelPageRef.current.page - 1) * channelPageRef.current.size;
    saveRows('channels', moveItem(site.channels, start + from, start + to));
  });
  const keyDrag = useRowFollowDrag((from, to) => {
    const site = siteRef.current;
    if (!site) return;
    const start = (keyPageRef.current.page - 1) * keyPageRef.current.size;
    saveRows('keys', moveItem(site.keys, start + from, start + to));
  });
  const groupDrag = useRowFollowDrag((from, to) => {
    const site = siteRef.current;
    if (!site) return;
    saveRows('groups', moveItem(site.groups, from, to));
  });
  const sync = useMutation({
    mutationFn: syncNewapiDesk,
    onSuccess: (result) => {
      message.success(`已同步 ${result.channels} 个渠道、${result.keys} 个密钥、${result.groups} 个分组`);
      refresh();
    },
    onError: (err) => message.error(err instanceof Error ? err.message : '同步失败'),
  });

  if (query.isLoading) return <div className="route-loading"><Spin /></div>;
  if (!canOpen) return <DataEmpty title="没有平台运营权限" description="请联系管理员在角色权限里勾选「平台运营」。" />;
  const site = query.data;
  if (!site) return <DataEmpty title="平台不存在" description="返回列表后重新添加。" />;

  const canSync = isNewapi(site.protocol);
  const channelColumns: ColumnsType<PlatformChannel> = [
    { title: '索引', width: 64, align: 'center', render: (_, __, index) => (channelPage.page - 1) * channelPage.size + index + 1 },
    { title: '', width: 44, render: () => <DragHandle {...channelDrag} /> },
    { title: '渠道', width: 220, render: (_, row) => <div className="entity-copy"><strong>{row.name}</strong><span>{row.remark || CHANNEL_TYPES[row.type] || `类型 ${row.type}`}</span></div> },
    { title: '状态', width: 110, render: (_, row) => { const badge = channelStatus(row.status); return <Tag color={badge.color}>{badge.text}</Tag>; } },
    { title: '分组', width: 220, render: (_, row) => <GroupWithRatio value={row.group} groups={site.groups} /> },
    { title: '模型', ellipsis: true, dataIndex: 'models', render: (value: string) => value ? <span title={value}>{value.split(',').filter(Boolean).length} 个</span> : '—' },
    { title: '上游地址', width: 220, ellipsis: true, dataIndex: 'base_url', render: (value: string) => value || '默认' },
    { title: '余额', width: 110, render: (_, row) => row.balance == null ? '—' : `$${Number(row.balance.toFixed(4))}` },
    { title: '优先级', width: 80, render: (_, row) => row.priority ?? '—' },
    { title: '权重', width: 80, render: (_, row) => row.weight ?? '—' },
    { title: '响应', width: 90, render: (_, row) => row.response_time ? `${row.response_time} ms` : '—' },
  ];
  const keyColumns: ColumnsType<PlatformKey> = [
    { title: '索引', width: 64, align: 'center', render: (_, __, index) => (keyPage.page - 1) * keyPage.size + index + 1 },
    { title: '', width: 44, render: () => <DragHandle {...keyDrag} /> },
    { title: '名称', width: 180, dataIndex: 'name' },
    { title: '密钥', width: 220, dataIndex: 'key_mask', render: (value) => value || '—' },
    { title: '状态', width: 110, render: (_, row) => { const badge = keyStatus(row.status); return <Tag color={badge.color}>{badge.text}</Tag>; } },
    { title: '分组', width: 220, render: (_, row) => <GroupWithRatio value={row.group} groups={site.groups} /> },
    { title: '剩余额度', width: 120, render: (_, row) => row.unlimited ? '无限' : dollars(row.remain_quota) },
    { title: '已用额度', width: 120, render: (_, row) => dollars(row.used_quota) },
    { title: '过期', width: 150, render: (_, row) => row.expired_time === -1 ? '永不过期' : format(new Date(row.expired_time * 1000).toISOString(), 'YYYY-MM-DD HH:mm') },
    { title: '模型限制', ellipsis: true, dataIndex: 'model_limits', render: (value: string) => value || '—' },
  ];
  const groupColumns: ColumnsType<PlatformGroupPrice> = [
    { title: '索引', width: 64, align: 'center', render: (_, __, index) => index + 1 },
    { title: '', width: 44, render: () => <DragHandle {...groupDrag} /> },
    { title: '分组', render: (_, row) => <div className="group-ratio-list"><span>{row.name}</span>{row.ratio != null && <strong>{ratioText(row.ratio)}</strong>}</div> },
    { title: '分组倍率', width: 120, render: (_, row) => ratioText(row.ratio) },
    { title: '充值倍率', width: 120, render: (_, row) => ratioText(row.topup_ratio) },
    { title: '用户可选', width: 100, render: (_, row) => row.selectable ? <Tag color="blue">可选</Tag> : <span className="subtle-text">否</span> },
    { title: '说明', dataIndex: 'description', render: (value) => value || '—' },
  ];
  const ruleColumns: ColumnsType<PlatformGroupRule> = [
    { title: '用户分组', dataIndex: 'user_group' },
    { title: '计费分组', dataIndex: 'billing_group' },
    { title: '特殊倍率', width: 120, render: (_, row) => ratioText(row.ratio) },
  ];

  return <>
    <div className="supplier-head">
      <Space size={12} align="center">
        <Button type="text" icon={<ArrowLeftOutlined />} aria-label="返回" onClick={() => startTransition(() => navigate('/ai/ops'))} />
        <div>
          <Space size={8}>
            <h2 className="supplier-title">{site.name}</h2>
            <Tag color={platformColor(site.protocol)}>{platformLabel(site.protocol)}</Tag>
          </Space>
          <div className="subtle-text">{site.base_url}{site.synced_at ? ` · 同步于 ${format(site.synced_at, 'MM-DD HH:mm')}` : ''}</div>
        </div>
      </Space>
      <Button icon={<ReloadOutlined />} loading={sync.isPending} disabled={!canSync}
        onClick={() => sync.mutate(site)}>
        {canSync ? '同步' : '当前协议暂不支持同步'}
      </Button>
    </div>
    <Tabs activeKey={tab} onChange={setTab} items={[
      {
        key: 'channels',
        label: `渠道 (${site.channels.length})`,
        children: <Table rowKey="id" size="middle" columns={channelColumns} dataSource={site.channels} scroll={{ x: 'max-content' }}
          locale={{ emptyText: <DataEmpty title="还没有渠道" description="点右上角同步，从平台的渠道页拉取。" /> }}
          pagination={{
            current: channelPage.page, pageSize: channelPage.size, showSizeChanger: true,
            onChange: (page, size) => setChannelPage({ page, size }),
          }} />,
      },
      {
        key: 'keys',
        label: `密钥 (${site.keys.length})`,
        children: <Table rowKey="id" size="middle" columns={keyColumns} dataSource={site.keys} scroll={{ x: 'max-content' }}
          locale={{ emptyText: <DataEmpty title="还没有密钥" description="点右上角同步，从平台的令牌页拉取。站点只返回打码后的密钥。" /> }}
          pagination={{
            current: keyPage.page, pageSize: keyPage.size, showSizeChanger: true,
            onChange: (page, size) => setKeyPage({ page, size }),
          }} />,
      },
      {
        key: 'groups',
        label: `分组定价 (${site.groups.length})`,
        children: <>
          <Table rowKey="name" size="middle" columns={groupColumns} dataSource={site.groups} scroll={{ x: 'max-content' }}
            locale={{ emptyText: <DataEmpty title="还没有分组定价" description="点右上角同步，从平台的分组定价设置拉取。" /> }}
            pagination={false} />
          {site.group_rules.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div className="subtle-text" style={{ marginBottom: 8 }}>特殊倍率：某用户分组使用某计费分组时覆盖上表倍率</div>
              <Table rowKey={(row) => `${row.user_group}-${row.billing_group}`} size="middle" columns={ruleColumns} dataSource={site.group_rules} pagination={false} />
            </div>
          )}
        </>,
      },
      {
        key: 'codes',
        label: '兑换码',
        children: <RedemptionPanel site={site} active={tab === 'codes'} />,
      },
    ]} />
  </>;
}
