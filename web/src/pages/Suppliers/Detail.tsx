import { startTransition, useState } from 'react';
import { App as AntApp, Button, Descriptions, Modal, Result, Select, Space, Spin, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ArrowLeftOutlined, CloudDownloadOutlined, DeleteOutlined, EditOutlined, GlobalOutlined, PlusOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { platformColor, platformLabel, probeRatios, pullModels, type ModelQuote, type RatioQuote } from '@/probe';
import {
  formatAmount, formatRatio, type ChannelModel, type Supplier, type SupplierChannel, supplierApi,
} from '@/api/suppliers';
import DataEmpty from '@/components/DataEmpty';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';
import { useAppTime } from '@/utils/time';
import ChannelDrawer from './ChannelDrawer';
import ContactsButton from './ContactsButton';
import SupplierForm from './Form';
import ProbeModal from './ProbeModal';
import { proxyContext, syncSupplierBalance } from './syncBalance';

type ProbeMode = 'models' | 'ratios';

interface ProbeJob {
  channelId: string;
  mode: ProbeMode;
  loading: boolean;
  error: string | null;
  names: string[];
  models: ModelQuote[];
  groups: RatioQuote['groups'];
  groupName: string | null;
}

export default function SupplierDetailPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message, modal } = AntApp.useApp();
  const { format } = useAppTime();
  const canWrite = useUserStore((s) => s.hasPerm)('supplier.manage');
  const [editOpen, setEditOpen] = useState(false);
  const [channel, setChannel] = useState<SupplierChannel | null>(null);
  const [channelOpen, setChannelOpen] = useState(false);
  const [picking, setPicking] = useState<{ channel: SupplierChannel; mode: ProbeMode } | null>(null);
  const [pickKey, setPickKey] = useState<string>();
  const [job, setJob] = useState<ProbeJob | null>(null);

  const query = useQuery({ queryKey: ['supplier', id], queryFn: () => supplierApi.get(id), enabled: id > 0 });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['supplier', id] });
    qc.invalidateQueries({ queryKey: ['suppliers'] });
  };
  const back = () => startTransition(() => navigate('/ai/suppliers'));

  const balance = useMutation({
    mutationFn: (supplier: Supplier) => syncSupplierBalance(supplier),
    onError: (err) => message.error(err instanceof Error ? err.message : '刷新失败'),
    onSuccess: (quote, supplier) => {
      message.success(quote.amount == null ? (quote.text || '已刷新') : `余额 ${formatAmount(supplier.platform, quote.amount)}`);
      refresh();
    },
  });
  const removeChannel = useMutation({
    mutationFn: (channelId: string) => supplierApi.removeChannel(id, channelId),
    onSuccess: () => { message.success('渠道已删除'); refresh(); },
  });

  const supplier = query.data;
  if (!canWrite) return <Result status="403" title="没有供应商管理权限" />;
  if (query.isLoading) return <div className="route-loading"><Spin /></div>;
  if (!supplier) return <Result status="404" title="供应商不存在" extra={<Button onClick={back}>返回供应商列表</Button>} />;

  const enabledKeys = (item: SupplierChannel) => item.keys.filter((key) => key.enabled && key.secret.trim());

  const runProbe = async (item: SupplierChannel, mode: ProbeMode, keyId: string) => {
    const key = item.keys.find((entry) => entry.id === keyId);
    if (!key) return;
    setJob({ channelId: item.id, mode, loading: true, error: null, names: [], models: [], groups: [], groupName: null });
    try {
      const ctx = {
        baseUrl: supplier.base_url,
        apiKey: key.secret,
        username: supplier.username,
        password: supplier.password,
        ...(await proxyContext(supplier)),
      };
      if (mode === 'models') {
        const names = await pullModels(supplier.platform, ctx);
        setJob({ channelId: item.id, mode, loading: false, error: null, names, models: [], groups: [], groupName: null });
      } else {
        const quote = await probeRatios(supplier.platform, ctx);
        setJob({
          channelId: item.id, mode, loading: false, error: null, names: [],
          models: quote.models, groups: quote.groups, groupName: quote.groups[0]?.name ?? null,
        });
      }
    } catch (err) {
      setJob({
        channelId: item.id, mode, loading: false,
        error: err instanceof Error ? err.message : '探测失败',
        names: [], models: [], groups: [], groupName: null,
      });
    }
  };

  const startProbe = (item: SupplierChannel, mode: ProbeMode) => {
    const keys = enabledKeys(item);
    if (!keys.length) { message.warning('请先添加并启用一个密钥'); return; }
    if (keys.length === 1) { runProbe(item, mode, keys[0].id); return; }
    setPickKey(keys[0].id);
    setPicking({ channel: item, mode });
  };

  const applyProbe = async () => {
    if (!job || job.loading || job.error) return;
    const current = supplier.channels.find((item) => item.id === job.channelId);
    if (!current) return;
    const next: SupplierChannel = { ...current, models: current.models.map((row) => ({ ...row })) };
    if (job.mode === 'models') {
      const previous = new Map(current.models.map((row) => [row.name, row]));
      next.models = job.names.map((name) => previous.get(name) ?? { name, model_ratio: null, completion_ratio: null, price: null });
      next.models_at = new Date().toISOString();
    } else {
      const group = job.groups.find((item) => item.name === job.groupName) ?? null;
      if (group) {
        next.group_name = group.name;
        next.group_ratio = group.ratio;
      }
      next.models = job.models.map((row) => ({
        name: row.name,
        model_ratio: row.modelRatio,
        completion_ratio: row.completionRatio,
        price: row.price,
      }));
      next.ratios_at = new Date().toISOString();
    }
    await supplierApi.saveChannel(supplier.id, next);
    message.success(job.mode === 'models' ? `已写入 ${next.models.length} 个模型` : '已写入倍率和模型');
    setJob(null);
    refresh();
  };

  const modelColumns: ColumnsType<ChannelModel> = [
    { title: '模型', dataIndex: 'name', ellipsis: true },
    { title: '模型倍率', width: 110, dataIndex: 'model_ratio', render: (value) => formatRatio(value) },
    { title: '补全倍率', width: 110, dataIndex: 'completion_ratio', render: (value) => formatRatio(value) },
    { title: '价格 / 百万', width: 120, dataIndex: 'price', render: (value) => (value == null ? '—' : `$${Number(value.toFixed(4))}`) },
  ];

  const columns: ColumnsType<SupplierChannel> = [
    {
      title: '渠道', width: 220,
      render: (_, item) => <div className="entity-copy"><strong>{item.name}</strong><span>{item.remark || `${enabledKeys(item).length} 个启用密钥`}</span></div>,
    },
    { title: '密钥', width: 90, render: (_, item) => `${enabledKeys(item).length} / ${item.keys.length}` },
    {
      title: '渠道倍率', width: 140,
      render: (_, item) => <div className="entity-copy"><strong>{formatRatio(item.group_ratio)}</strong><span>{item.group_name || '未探测'}</span></div>,
    },
    { title: '模型', width: 80, render: (_, item) => item.models.length },
    {
      title: '最近同步', width: 150,
      render: (_, item) => format(item.ratios_at || item.models_at, 'MM-DD HH:mm'),
    },
    {
      title: '操作', width: 240,
      render: (_, item) => canWrite && <Space size={0} wrap>
        {supplier.platform !== 'custom' && <Button type="text" size="small" icon={<CloudDownloadOutlined />} onClick={() => startProbe(item, 'models')}>拉取模型</Button>}
        {supplier.platform !== 'custom' && <Button type="text" size="small" icon={<ThunderboltOutlined />} onClick={() => startProbe(item, 'ratios')}>探测倍率</Button>}
        <Button type="text" size="small" icon={<EditOutlined />} aria-label="编辑" onClick={() => { setChannel(item); setChannelOpen(true); }} />
        <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="删除" onClick={() => modal.confirm({
          title: `删除渠道「${item.name}」？`, okButtonProps: { danger: true }, onOk: () => removeChannel.mutateAsync(item.id),
        })} />
      </Space>,
    },
  ];

  return <>
    <div className="supplier-head">
      <Space size={12} align="center">
        <Button type="text" icon={<ArrowLeftOutlined />} aria-label="返回" onClick={back} />
        <div>
          <Space size={8}>
            <h2 className="supplier-title">{supplier.name}</h2>
            <Tag color={platformColor(supplier.platform)}>{platformLabel(supplier.platform)}</Tag>
            {supplier.use_proxy && <Tag color="blue">代理</Tag>}
          </Space>
          <div className="subtle-text">{supplier.base_url}</div>
        </div>
      </Space>
      <Space>
        <div className="supplier-balance">
          <span>余额</span>
          <strong>{formatAmount(supplier.platform, supplier.balance) || supplier.balance_text || '—'}</strong>
          {supplier.platform !== 'newapi-yihong' && supplier.balance != null && supplier.balance_text && <small>{supplier.balance_text}</small>}
        </div>
        {canWrite && supplier.platform !== 'custom' && <Button loading={balance.isPending} onClick={() => balance.mutate(supplier)}>刷新余额</Button>}
        {supplier.base_url && <Button icon={<GlobalOutlined />} href={supplier.base_url} target="_blank" rel="noreferrer">打开站点</Button>}
        {canWrite && <Button icon={<EditOutlined />} onClick={() => setEditOpen(true)}>编辑</Button>}
      </Space>
    </div>

    <div className="ticket-block">
      <Descriptions size="small" column={{ xs: 1, md: 2, xl: 4 }}>
        <Descriptions.Item label="用户名">{supplier.username || '—'}</Descriptions.Item>
        <Descriptions.Item label="密码">{supplier.password || '—'}</Descriptions.Item>
        <Descriptions.Item label="返利用户名">{supplier.rebate_username || '—'}</Descriptions.Item>
        <Descriptions.Item label="返利密码">{supplier.rebate_password || '—'}</Descriptions.Item>
        <Descriptions.Item label="联系方式" span={2}>
          <ContactsButton contacts={supplier.contacts} remark={supplier.contacts_remark} />
        </Descriptions.Item>
        <Descriptions.Item label="备注" span={2}>{supplier.remark || '—'}</Descriptions.Item>
      </Descriptions>
    </div>

    <TableShell toolbar={<>
      <div className="table-toolbar-left"><strong>渠道（{supplier.channels.length}）</strong></div>
      <div className="table-toolbar-right">
        {canWrite && <Button type="primary" icon={<PlusOutlined />} onClick={() => { setChannel(null); setChannelOpen(true); }}>新增渠道</Button>}
      </div>
    </>}>
      <Table<SupplierChannel> rowKey="id" size="middle" columns={columns} dataSource={supplier.channels} scroll={{ x: 'max-content' }}
        expandable={{
          expandedRowRender: (item) => (
            <Table<ChannelModel> size="small" rowKey="name" columns={modelColumns} dataSource={item.models} pagination={false}
              locale={{ emptyText: '还没有模型。拉取模型只更新名单，探测倍率会带上分组倍率和价格。' }} />
          ),
          rowExpandable: () => true,
        }}
        locale={{ emptyText: <DataEmpty title="还没有渠道" description="一个渠道可以挂多个密钥。拉取和探测默认用启用的密钥。"
          action={canWrite ? <Button type="primary" icon={<PlusOutlined />} onClick={() => { setChannel(null); setChannelOpen(true); }}>新增渠道</Button> : undefined} /> }}
        pagination={false} />
    </TableShell>

    <SupplierForm open={editOpen} initial={supplier} onClose={() => setEditOpen(false)} onSuccess={() => { setEditOpen(false); refresh(); }} />
    <ChannelDrawer open={channelOpen} supplierId={supplier.id} initial={channel} onClose={() => setChannelOpen(false)}
      onSaved={() => { setChannelOpen(false); refresh(); }} />
    <Modal title={picking?.mode === 'ratios' ? '用哪个密钥探测倍率' : '用哪个密钥拉取模型'}
      open={Boolean(picking)} onCancel={() => setPicking(null)} okText="继续"
      okButtonProps={{ disabled: !pickKey }}
      onOk={() => { if (picking && pickKey) runProbe(picking.channel, picking.mode, pickKey); setPicking(null); }}>
      <Select style={{ width: '100%' }} value={pickKey} onChange={setPickKey}
        options={(picking ? enabledKeys(picking.channel) : []).map((key) => ({ value: key.id, label: key.name || '未命名密钥' }))} />
    </Modal>
    <ProbeModal open={Boolean(job)} mode={job?.mode || 'models'} loading={Boolean(job?.loading)} error={job?.error || null}
      names={job?.names || []} models={job?.models || []} groups={job?.groups || []} groupName={job?.groupName || null}
      onGroup={(name) => setJob((current) => current && { ...current, groupName: name })}
      onClose={() => setJob(null)} onApply={applyProbe} />
  </>;
}
