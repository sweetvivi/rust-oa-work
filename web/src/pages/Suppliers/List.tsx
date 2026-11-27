import { startTransition, useRef, useState } from 'react';
import { App as AntApp, Button, Dropdown, Input, Result, Space, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CopyOutlined, DeleteOutlined, DownOutlined, EditOutlined, GlobalOutlined, HolderOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { platformColor, platformLabel } from '@/probe';
import { formatAmount, type Supplier, supplierApi } from '@/api/suppliers';
import { utc8Today } from '@/utils/utc8';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';
import ContactsButton from './ContactsButton';
import { copyText } from './copyText';
import { syncSupplierBalance } from './syncBalance';
import SupplierForm from './Form';
import ProxyDrawer from './ProxyDrawer';

export default function SuppliersPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { message, modal } = AntApp.useApp();
  const canWrite = useUserStore((s) => s.hasPerm)('supplier.manage');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [proxyOpen, setProxyOpen] = useState(false);
  const [refreshingIds, setRefreshingIds] = useState<number[]>([]);

  const query = useQuery({
    queryKey: ['suppliers', page, pageSize, keyword],
    queryFn: () => supplierApi.list({ page, page_size: pageSize, keyword: keyword || undefined }),
  });
  const remove = useMutation({
    mutationFn: supplierApi.delete,
    onSuccess: () => {
      message.success('供应商已删除');
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['supplier-options'] });
    },
  });
  const open = (supplier: Supplier) => startTransition(() => navigate(`/ai/suppliers/${supplier.id}`));
  const dragId = useRef<number | null>(null);
  const reorder = useMutation({
    mutationFn: ({ id, targetId }: { id: number; targetId: number }) => supplierApi.place(id, targetId, keyword || undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['suppliers'] }),
  });
  const clearDragMarks = () => {
    document.querySelectorAll('.supplier-row-dragging, .supplier-row-over').forEach((row) => {
      row.classList.remove('supplier-row-dragging', 'supplier-row-over');
      delete (row as HTMLElement).dataset.dragDepth;
    });
  };
  const batchRefresh = useMutation({
    mutationFn: async () => {
      const all = await supplierApi.list({ page: 1, page_size: 10000 });
      const targets = all.items.filter((item) => item.platform !== 'custom' && item.base_url.trim());
      if (!targets.length) return { ok: 0, failed: [] as string[], empty: true };
      setRefreshingIds(targets.map((item) => item.id));
      let finished = 0;
      message.loading({ content: `正在并发刷新 ${targets.length} 个供应商的额度`, key: 'batch-balance', duration: 0 });
      const results = await Promise.all(targets.map(async (supplier) => {
        try {
          // 批量操作只能复用或刷新既有会话，禁止为任一供应商自动提交密码。
          await syncSupplierBalance(supplier, false);
          return { ok: true as const, name: supplier.name };
        } catch (err) {
          return { ok: false as const, name: supplier.name, message: err instanceof Error ? err.message : '同步失败' };
        } finally {
          finished += 1;
          message.loading({ content: `正在并发刷新额度 ${finished}/${targets.length}`, key: 'batch-balance', duration: 0 });
          setRefreshingIds((ids) => ids.filter((id) => id !== supplier.id));
          qc.invalidateQueries({ queryKey: ['suppliers'] });
        }
      }));
      return {
        ok: results.filter((item) => item.ok).length,
        failed: results.flatMap((item) => item.ok ? [] : [`${item.name}：${item.message}`]),
        empty: false,
      };
    },
    onSuccess: ({ ok, failed, empty }) => {
      if (empty) {
        message.info('没有可刷新的供应商');
        return;
      }
      if (!failed.length) {
        message.success(`已刷新 ${ok} 个供应商的额度`);
        return;
      }
      modal.warning({
        title: `额度已刷新 ${ok} 个，失败 ${failed.length} 个`,
        content: <div style={{ maxHeight: 240, overflow: 'auto' }}>{failed.map((line) => <div key={line}>{line}</div>)}</div>,
      });
    },
    onError: (err) => message.error(err instanceof Error ? err.message : '批量刷新失败'),
    onSettled: () => {
      setRefreshingIds([]);
      message.destroy('batch-balance');
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['supplier'] });
    },
  });
  const refreshBalance = useMutation({
    mutationFn: (supplier: Supplier) => syncSupplierBalance(supplier),
    onSuccess: (quote, supplier) => {
      message.success(quote.amount == null ? (quote.text || '余额已同步') : `余额 ${formatAmount(supplier.platform, quote.amount)}`);
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['supplier'] });
    },
    onError: (err, supplier) => message.error(supplier ? `${supplier.name}：${err instanceof Error ? err.message : '同步余额失败'}` : '同步余额失败'),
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

  const columns: ColumnsType<Supplier> = [
    {
      title: '索引', width: 64, align: 'center',
      render: (_, __, index) => (page - 1) * pageSize + index + 1,
    },
    {
      title: '', width: 44,
      render: (_, supplier) => canWrite && (
        <span
          className="row-drag"
          draggable
          role="button"
          aria-label="拖拽排序"
          title="拖拽调整位置"
          onDragStart={(event) => {
            dragId.current = supplier.id;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(supplier.id));
            const row = event.currentTarget.closest('tr');
            if (row) event.dataTransfer.setDragImage(row, 24, 16);
            row?.classList.add('supplier-row-dragging');
          }}
          onDragEnd={() => {
            dragId.current = null;
            clearDragMarks();
          }}
        >
          <HolderOutlined />
        </span>
      ),
    },
    {
      title: '供应商', width: 240,
      render: (_, supplier) => (
        <div className="supplier-account">
          <button className="entity-link" onClick={() => open(supplier)}>
            <span>{supplier.name}</span>
          </button>
          <button type="button" className="copy-hit" title={supplier.username || undefined} disabled={!supplier.username} onClick={() => copy(supplier.username)}>
            {supplier.username || '未填用户名'}
          </button>
          <button type="button" className="copy-hit" title={supplier.password || undefined} disabled={!supplier.password} onClick={() => copy(supplier.password)}>
            {supplier.password || '未填密码'}
          </button>
        </div>
      ),
    },
    {
      title: '余额', width: 180,
      render: (_, supplier) => (
        <div className="balance-cell">
          <div className="entity-copy">
            <strong>{formatAmount(supplier.platform, supplier.balance) || supplier.balance_text || '—'}</strong>
            {supplier.platform !== 'newapi-yihong' && supplier.balance != null && supplier.balance_text && <span>{supplier.balance_text}</span>}
          </div>
          {canWrite && supplier.platform !== 'custom' && (
            <Button type="text" size="small" danger={Boolean(supplier.balance_error)} icon={<ReloadOutlined />}
              aria-label="刷新余额" title={supplier.balance_error || '刷新余额'}
              loading={refreshingIds.includes(supplier.id) || (refreshBalance.isPending && refreshBalance.variables?.id === supplier.id)}
              onClick={() => refreshBalance.mutate(supplier)} />
          )}
        </div>
      ),
    },
    {
      title: '今日消耗', width: 120,
      render: (_, supplier) => supplier.today_used_on === utc8Today().date && supplier.today_used != null
        ? <strong>{formatAmount(supplier.platform, supplier.today_used)}</strong>
        : <span className="subtle-text">—</span>,
    },
    {
      title: '基础地址', width: 280,
      render: (_, supplier) => supplier.base_url ? (
        <div className="url-cell">
          <a href={supplier.base_url} target="_blank" rel="noreferrer">{supplier.base_url}</a>
          <Button type="text" size="small" icon={<CopyOutlined />} aria-label="复制链接" onClick={() => copy(supplier.base_url)} />
        </div>
      ) : <span className="subtle-text">—</span>,
    },
    { title: '协议', width: 150, render: (_, supplier) => <Tag color={platformColor(supplier.platform)}>{platformLabel(supplier.platform)}</Tag> },
    {
      title: '联系方式', width: 110,
      render: (_, supplier) => <ContactsButton contacts={supplier.contacts} remark={supplier.contacts_remark} />,
    },
    { title: '渠道', width: 72, render: (_, supplier) => supplier.channels.length },
    {
      title: '代理', width: 88,
      render: (_, supplier) => supplier.use_proxy ? <Tag color="blue">开启</Tag> : <span className="subtle-text">未开</span>,
    },
    {
      title: '', width: 88,
      render: (_, supplier) => canWrite && (
        <Space size={0}>
          <Button type="text" size="small" icon={<EditOutlined />} aria-label="编辑" onClick={() => { setEditing(supplier); setFormOpen(true); }} />
          <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="删除" onClick={() => modal.confirm({
            title: `删除供应商「${supplier.name}」？`,
            content: supplier.channels.length ? `下面的 ${supplier.channels.length} 个渠道会一起删除。` : undefined,
            okButtonProps: { danger: true },
            onOk: () => remove.mutateAsync(supplier.id),
          })} />
        </Space>
      ),
    },
  ];

  if (!canWrite) return <Result status="403" title="没有供应商管理权限" />;

  return <>
    <PageHeader eyebrow="AI 管理" title="供应商" description="账号、余额、联系方式和返利。代理在「代理设置」里统一维护，供应商只需勾选是否走代理。"
      actions={canWrite && <Space>
        <Dropdown trigger={['click']} menu={{
          items: [{ key: 'balance', icon: <ReloadOutlined />, label: '刷新额度', disabled: batchRefresh.isPending }],
          onClick: ({ key }) => { if (key === 'balance') batchRefresh.mutate(); },
        }}>
          <Button loading={batchRefresh.isPending}>批量操作 <DownOutlined /></Button>
        </Dropdown>
        <Button icon={<GlobalOutlined />} onClick={() => setProxyOpen(true)}>代理设置</Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => { setEditing(null); setFormOpen(true); }}>新增供应商</Button>
      </Space>} />
    <TableShell toolbar={<>
      <div className="table-toolbar-left">
        <Input.Search allowClear placeholder="搜索名字、地址、用户名或联系方式" style={{ width: 280 }}
          onSearch={(value) => { setKeyword(value); setPage(1); }} />
      </div>
      <div className="table-toolbar-right">
        <span className="subtle-text">共 {query.data?.total || 0} 个</span>
        <Button icon={<ReloadOutlined />} onClick={() => query.refetch()}>刷新</Button>
      </div>
    </>}>
      <Table<Supplier> rowKey="id" size="middle" loading={query.isLoading} columns={columns} dataSource={items} scroll={{ x: 'max-content' }}
        onRow={canWrite ? (supplier) => ({
          onDragEnter: (event) => {
            if (dragId.current == null || dragId.current === supplier.id) return;
            event.preventDefault();
            const row = event.currentTarget;
            const depth = Number(row.dataset.dragDepth || 0) + 1;
            row.dataset.dragDepth = String(depth);
            row.classList.add('supplier-row-over');
          },
          onDragOver: (event) => {
            if (dragId.current == null || dragId.current === supplier.id) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
          },
          onDragLeave: (event) => {
            const row = event.currentTarget;
            const depth = Number(row.dataset.dragDepth || 0) - 1;
            if (depth <= 0) {
              delete row.dataset.dragDepth;
              row.classList.remove('supplier-row-over');
              return;
            }
            row.dataset.dragDepth = String(depth);
          },
          onDrop: (event) => {
            event.preventDefault();
            const raw = Number(event.dataTransfer.getData('text/plain'));
            const sourceId = Number.isFinite(raw) && raw > 0 ? raw : dragId.current;
            dragId.current = null;
            clearDragMarks();
            if (sourceId != null && sourceId !== supplier.id) reorder.mutate({ id: sourceId, targetId: supplier.id });
          },
        }) : undefined}
        locale={{ emptyText: <DataEmpty title="暂无供应商" description="先记下站点地址和账号，再进去添加渠道密钥。"
          action={canWrite ? <Button type="primary" icon={<PlusOutlined />} onClick={() => { setEditing(null); setFormOpen(true); }}>新增供应商</Button> : undefined} /> }}
        pagination={{
          current: page, pageSize, total: query.data?.total || 0, showSizeChanger: true,
          onChange: (nextPage, nextSize) => { setPage(nextPage); setPageSize(nextSize); },
        }} />
    </TableShell>
    <SupplierForm open={formOpen} initial={editing} onClose={() => setFormOpen(false)} onSuccess={() => {
      setFormOpen(false);
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['supplier'] });
      qc.invalidateQueries({ queryKey: ['supplier-options'] });
    }} />
    <ProxyDrawer open={proxyOpen} onClose={() => setProxyOpen(false)} />
  </>;
}
