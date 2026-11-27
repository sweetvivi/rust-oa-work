import { useState } from 'react';
import {
  App as AntApp, Button, Drawer, Form, Input, InputNumber, Space, Switch, Table, Tag,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseSocksUrl, proxyApi, type ProxyNode } from '@/api/proxies';
import { useAppTime } from '@/utils/time';

interface Draft {
  id?: string;
  name: string;
  host: string;
  port: number | null;
  username: string;
  password: string;
  enabled: boolean;
}

const emptyDraft = (): Draft => ({ name: '', host: '', port: null, username: '', password: '', enabled: true });

export default function ProxyDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message, modal } = AntApp.useApp();
  const qc = useQueryClient();
  const { format } = useAppTime();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [paste, setPaste] = useState('');
  const query = useQuery({ queryKey: ['proxies'], queryFn: proxyApi.list, enabled: open });

  const refresh = () => qc.invalidateQueries({ queryKey: ['proxies'] });
  const save = useMutation({
    mutationFn: () => {
      if (!draft.host.trim() || !draft.port) throw new Error('请填写主机和端口');
      return proxyApi.save({ ...draft, port: draft.port });
    },
    onSuccess: () => {
      message.success(draft.id ? '代理已保存' : '代理已添加');
      setDraft(emptyDraft());
      setPaste('');
      refresh();
    },
    onError: (err) => message.error(err instanceof Error ? err.message : '保存失败'),
  });
  const test = useMutation({
    mutationFn: (node: ProxyNode) => proxyApi.test(node),
    onSuccess: (result) => {
      message[result.ok ? 'success' : 'error'](result.ok ? `${result.message}，${result.latency_ms} ms` : result.message);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: proxyApi.remove,
    onSuccess: () => { message.success('代理已删除'); refresh(); },
  });

  const applyPaste = (raw: string) => {
    const parsed = parseSocksUrl(raw);
    if (!parsed) { message.warning('格式应为 socks5://用户名:密码@主机:端口'); return; }
    setDraft({
      name: `${parsed.host}:${parsed.port}`,
      host: parsed.host,
      port: parsed.port,
      username: parsed.username,
      password: parsed.password,
      enabled: true,
    });
    message.success(`已识别 ${parsed.host}:${parsed.port}`);
  };

  const columns: ColumnsType<ProxyNode> = [
    {
      title: '代理', width: 220,
      render: (_, row) => <div className="entity-copy"><strong>{row.name}</strong><span>{row.host}:{row.port}</span></div>,
    },
    {
      title: '启用', width: 72,
      render: (_, row) => <Switch size="small" checked={row.enabled} onChange={async (checked) => { await proxyApi.setEnabled(row.id, checked); refresh(); }} />,
    },
    {
      title: '连通性',
      render: (_, row) => row.last_at
        ? <div>
          {row.last_ok ? <Tag color="success">连通 {row.last_ms} ms</Tag> : <Tag color="error">失败</Tag>}
          <div className="subtle-text" style={{ whiteSpace: 'normal', marginTop: 4 }}>{row.last_error || format(row.last_at, 'MM-DD HH:mm')}</div>
        </div>
        : <span className="subtle-text">未测试</span>,
    },
    {
      title: '', width: 150,
      render: (_, row) => <Space size={0}>
        <Button type="text" size="small" icon={<ThunderboltOutlined />} loading={test.isPending && test.variables?.id === row.id}
          onClick={() => test.mutate(row)}>测试</Button>
        <Button type="text" size="small" onClick={() => setDraft({
          id: row.id, name: row.name, host: row.host, port: row.port, username: row.username, password: '', enabled: row.enabled,
        })}>编辑</Button>
        <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="删除" onClick={() => modal.confirm({
          title: `删除代理「${row.name}」？`, okButtonProps: { danger: true }, onOk: () => remove.mutateAsync(row.id),
        })} />
      </Space>,
    },
  ];

  return (
    <Drawer title="代理设置" open={open} onClose={onClose} width={920} destroyOnClose
      extra={<Button onClick={onClose}>关闭</Button>}>
      <p className="subtle-text">这里的代理对所有供应商生效。供应商里只需勾选「开启代理」，拉取和探测会按启用的代理依次尝试。</p>
      <Input.Search allowClear style={{ margin: '12px 0' }} enterButton="识别" value={paste}
        placeholder="粘贴 socks5://用户名:密码@主机:端口"
        onChange={(event) => setPaste(event.target.value)}
        onSearch={applyPaste} />
      <Form layout="vertical">
        <Space align="start" wrap>
          <Form.Item label="名称" style={{ width: 140, marginBottom: 12 }}>
            <Input value={draft.name} placeholder="可选" onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </Form.Item>
          <Form.Item label="主机" required style={{ width: 180, marginBottom: 12 }}>
            <Input value={draft.host} onChange={(event) => setDraft({ ...draft, host: event.target.value })} />
          </Form.Item>
          <Form.Item label="端口" required style={{ width: 100, marginBottom: 12 }}>
            <InputNumber min={1} max={65535} value={draft.port} style={{ width: '100%' }}
              onChange={(value) => setDraft({ ...draft, port: value })} />
          </Form.Item>
          <Form.Item label="用户名" style={{ width: 140, marginBottom: 12 }}>
            <Input value={draft.username} autoComplete="off" onChange={(event) => setDraft({ ...draft, username: event.target.value })} />
          </Form.Item>
          <Form.Item label="密码" style={{ width: 140, marginBottom: 12 }} extra={draft.id ? '留空不修改' : undefined}>
            <Input.Password value={draft.password} autoComplete="new-password" placeholder={draft.id ? '留空不修改' : ''}
              onChange={(event) => setDraft({ ...draft, password: event.target.value })} />
          </Form.Item>
        </Space>
        <Space>
          <Switch checked={draft.enabled} onChange={(checked) => setDraft({ ...draft, enabled: checked })} />
          <span>启用</span>
          <Button type="primary" icon={<PlusOutlined />} loading={save.isPending} onClick={() => save.mutate()}>
            {draft.id ? '保存修改' : '添加代理'}
          </Button>
          {draft.id && <Button onClick={() => setDraft(emptyDraft())}>取消编辑</Button>}
        </Space>
      </Form>
      <Table<ProxyNode> style={{ marginTop: 16 }} rowKey="id" size="small" loading={query.isLoading}
        columns={columns} dataSource={query.data || []} pagination={false}
        locale={{ emptyText: '还没有代理。粘贴 socks5 地址后点识别，再添加。' }} />
    </Drawer>
  );
}
