import { startTransition, useEffect, useRef, useState } from 'react';
import { App as AntApp, Button, Input, Space, Spin, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CopyOutlined, DeleteOutlined, EditOutlined, GlobalOutlined, HolderOutlined, PlusOutlined, ReloadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { platformColor, platformLabel } from '@/probe';
import { useUserStore } from '@/store/user';
import { type PlatformSite, platformApi } from '@/api/platforms';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import TableShell from '@/components/TableShell';
import ProxyDrawer from '../Suppliers/ProxyDrawer';
import { copyText } from '../Suppliers/copyText';
import PlatformForm from './Form';
import { useRowFollowDrag } from './rowDrag';
import { isNewapi, syncNewapiDesk } from './syncNewapi';
import UsageDrawer from './UsageDrawer';
import { useAppTime, useTimeStore } from '@/utils/time';
import { fetchUsage, formatUsage, loadTodayRows, saveTodayAmount, supportsUsage, todayAmount, todayIsFresh } from './usage';
import dayjs from 'dayjs';

export default function AiOpsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message, modal } = AntApp.useApp();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [editing, setEditing] = useState<PlatformSite | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [proxyOpen, setProxyOpen] = useState(false);
  const [usageSite, setUsageSite] = useState<PlatformSite | null>(null);
  const [today, setToday] = useState<Record<number, number | null>>({});
  const [usageLoading, setUsageLoading] = useState<number[]>([]);
  const [usageTick, setUsageTick] = useState(0);
  const itemsRef = useRef<PlatformSite[]>([]);
  const seenUsageTick = useRef(0);
  const { minutes } = useAppTime();
  const todayDate = dayjs().utcOffset(minutes).format('YYYY-MM-DD');

  const hasPerm = useUserStore((state) => state.hasPerm);
  const canOpen = hasPerm('platform.ops');
  const query = useQuery({
    queryKey: ['platforms', page, pageSize, keyword],
    queryFn: () => platformApi.list({ page, page_size: pageSize, keyword: keyword || undefined }),
    enabled: canOpen,
  });
  const remove = useMutation({
    mutationFn: platformApi.delete,
    onSuccess: () => {
      message.success('平台已删除');
      qc.invalidateQueries({ queryKey: ['platforms'] });
    },
  });
  const sync = useMutation({
    mutationFn: syncNewapiDesk,
    onSuccess: (result, site) => {
      message.success(`${site.name}：已同步 ${result.channels} 个渠道、${result.keys} 个密钥、${result.groups} 个分组`);
      qc.invalidateQueries({ queryKey: ['platforms'] });
      qc.invalidateQueries({ queryKey: ['platform'] });
    },
    onError: (err, site) => message.error(`${site.name}：${err instanceof Error ? err.message : '同步失败'}`),
  });
  const reorder = useMutation({
    mutationFn: ({ id, targetId }: { id: number; targetId: number }) => platformApi.place(id, targetId, keyword || undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platforms'] }),
  });
  const rowDrag = useRowFollowDrag((from, to) => {
    const source = itemsRef.current[from];
    const target = itemsRef.current[to];
    if (source && target && source.id !== target.id) reorder.mutate({ id: source.id, targetId: target.id });
  });
  const copy = async (text: string) => {
    if (!text) return;
    try {
      await copyText(text);
      message.success('已复制');
    } catch {
      message.error('复制失败');
    }
  };

  const items = query.data?.items || [];
  itemsRef.current = items;
  const usageKey = items.map((site) => `${site.id}:${site.protocol}`).join(',');
  useEffect(() => {
    const sites = itemsRef.current.filter((site) => supportsUsage(site.protocol));
    const force = usageTick !== seenUsageTick.current;
    seenUsageTick.current = usageTick;
    let cancel = false;
    const run = async () => {
      const rows = await loadTodayRows().catch(() => []);
      if (cancel) return;
      const cached: Record<number, number | null> = {};
      sites.forEach((site) => {
        const amount = todayAmount(rows, site.id, todayDate);
        if (amount != null) cached[site.id] = amount;
      });
      setToday(cached);
      const pending = force ? sites : sites.filter((site) => !todayIsFresh(rows, site.id, todayDate));
      if (!pending.length) return;
      setUsageLoading(pending.map((site) => site.id));
      let index = 0;
      const worker = async () => {
        while (index < pending.length) {
          const site = pending[index];
          index += 1;
          try {
            const days = await fetchUsage(site, todayDate, todayDate, minutes);
            if (cancel) return;
            const amount = days.reduce((sum, day) => sum + day.amount, 0);
            await saveTodayAmount(site.id, todayDate, amount);
            setToday((prev) => ({ ...prev, [site.id]: amount }));
          } catch {
            if (cancel) return;
          } finally {
            if (!cancel) setUsageLoading((prev) => prev.filter((id) => id !== site.id));
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, pending.length) }, () => worker()));
    };
    void run();
    return () => { cancel = true; };
  }, [usageKey, minutes, todayDate, usageTick]);
  const refreshUsage = async (site: PlatformSite) => {
    setUsageLoading((prev) => prev.includes(site.id) ? prev : [...prev, site.id]);
    try {
      const days = await fetchUsage(site, todayDate, todayDate, minutes);
      const amount = days.reduce((sum, day) => sum + day.amount, 0);
      await saveTodayAmount(site.id, todayDate, amount);
      setToday((prev) => ({ ...prev, [site.id]: amount }));
    } catch (err) {
      message.error(err instanceof Error ? err.message : '刷新消费失败');
    } finally {
      setUsageLoading((prev) => prev.filter((id) => id !== site.id));
    }
  };
  const columns: ColumnsType<PlatformSite> = [
    {
      title: '索引', width: 52, align: 'center',
      render: (_, __, index) => (page - 1) * pageSize + index + 1,
    },
    {
      title: '', width: 36,
      render: () => (
        <span className="row-drag" role="button" aria-label="拖拽排序" title="拖拽调整位置" {...rowDrag}>
          <HolderOutlined />
        </span>
      ),
    },
    {
      title: '平台名字', ellipsis: true,
      render: (_, site) => (
        <button className="entity-link" onClick={() => startTransition(() => navigate(`/ai/ops/${site.id}`))}>
          <span>{site.name}</span>
        </button>
      ),
    },
    {
      title: '基础地址', ellipsis: true,
      render: (_, site) => site.base_url ? (
        <div className="url-cell" style={{ maxWidth: '100%' }}>
          <a href={site.base_url} target="_blank" rel="noreferrer" style={{ minWidth: 0 }}>{site.base_url}</a>
          <Button type="text" size="small" icon={<CopyOutlined />} aria-label="复制链接" onClick={() => copy(site.base_url)} />
        </div>
      ) : <span className="subtle-text">—</span>,
    },
    {
      title: '协议', width: 108,
      render: (_, site) => <Tag color={platformColor(site.protocol)}>{platformLabel(site.protocol)}</Tag>,
    },
    {
      title: '用户名', ellipsis: true, width: 120,
      render: (_, site) => (
        <button type="button" className="copy-hit" title={site.username || undefined} disabled={!site.username} onClick={() => copy(site.username)}
          style={{ display: 'block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {site.username || '—'}
        </button>
      ),
    },
    {
      title: '密码', ellipsis: true, width: 110,
      render: (_, site) => (
        <button type="button" className="copy-hit" title={site.password || undefined} disabled={!site.password} onClick={() => copy(site.password)}
          style={{ display: 'block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {site.password || '—'}
        </button>
      ),
    },
    { title: '渠道', width: 56, align: 'center', render: (_, site) => site.channels.length },
    { title: '密钥', width: 56, align: 'center', render: (_, site) => site.keys.length },
    {
      title: '今日消费', width: 168,
      render: (_, site) => {
        if (!supportsUsage(site.protocol)) return <span className="subtle-text">—</span>;
        const amount = today[site.id];
        const loading = usageLoading.includes(site.id);
        return (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
            {loading && amount == null ? <Spin size="small" /> : <strong>{amount == null ? '—' : formatUsage(site.protocol, amount)}</strong>}
            <Space size={0}>
              <Button type="text" size="small" icon={<ReloadOutlined />} aria-label="刷新今日消费" title="刷新今日消费"
                loading={loading} onClick={() => refreshUsage(site)} />
              <Button type="link" size="small" onClick={() => setUsageSite(site)}>详情</Button>
            </Space>
          </div>
        );
      },
    },
    {
      title: '代理', width: 64,
      render: (_, site) => site.use_proxy ? <Tag color="blue">开启</Tag> : <span className="subtle-text">未开</span>,
    },
    {
      title: '', width: 96,
      render: (_, site) => canOpen && (
        <Space size={0}>
          {isNewapi(site.protocol) && (
            <Button type="text" size="small" icon={<ReloadOutlined />} aria-label="同步" title="同步渠道、密钥和分组定价"
              loading={sync.isPending && sync.variables?.id === site.id}
              onClick={() => sync.mutate(site)} />
          )}
          <Button type="text" size="small" icon={<EditOutlined />} aria-label="编辑" onClick={() => { setEditing(site); setFormOpen(true); }} />
          <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="删除" onClick={() => modal.confirm({
            title: `删除平台「${site.name}」？`,
            okButtonProps: { danger: true },
            onOk: () => remove.mutateAsync(site.id),
          })} />
        </Space>
      ),
    },
  ];

  if (!canOpen) {
    return <DataEmpty title="没有平台运营权限" description="请联系管理员在角色权限里勾选「平台运营」。" />;
  }

  return <>
    <PageHeader eyebrow="平台运营" title="平台运营" description="维护各个平台的地址、协议和登录账号。New API 可以同步渠道、密钥和分组定价。"
      actions={<Space>
        <Button icon={<GlobalOutlined />} onClick={() => setProxyOpen(true)}>代理设置</Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => { setEditing(null); setFormOpen(true); }}>新增平台</Button>
      </Space>} />
    <TableShell toolbar={<>
      <div className="table-toolbar-left">
        <Input.Search allowClear placeholder="搜索名字、地址或用户名" style={{ width: 280 }}
          onSearch={(value) => { setKeyword(value); setPage(1); }} />
      </div>
      <div className="table-toolbar-right">
        <span className="subtle-text">共 {query.data?.total || 0} 个</span>
        <Button icon={<ReloadOutlined />} onClick={() => { setUsageTick((value) => value + 1); query.refetch(); }}>刷新</Button>
      </div>
    </>}>
      <Table<PlatformSite> rowKey="id" size="middle" tableLayout="fixed" loading={query.isLoading} columns={columns} dataSource={items}
        locale={{ emptyText: <DataEmpty title="暂无平台" description="先添加平台名字、地址、协议和登录账号。" /> }}
        pagination={{
          current: page, pageSize, total: query.data?.total || 0, showSizeChanger: true,
          onChange: (nextPage, nextSize) => { setPage(nextPage); setPageSize(nextSize); },
        }} />
    </TableShell>
    <PlatformForm open={formOpen} initial={editing} onClose={() => setFormOpen(false)} onSuccess={() => {
      setFormOpen(false);
      qc.invalidateQueries({ queryKey: ['platforms'] });
    }} />
    <ProxyDrawer open={proxyOpen} onClose={() => setProxyOpen(false)} />
    <UsageDrawer site={usageSite} onClose={() => setUsageSite(null)} />
  </>;
}
