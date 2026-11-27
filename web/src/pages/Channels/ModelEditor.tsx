import { useMemo, useState } from 'react';
import {
  App as AntApp, Button, Checkbox, Input, InputNumber, Modal, Space, Switch, Table, Tag, Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  CloudDownloadOutlined, DeleteOutlined, PlusOutlined, PercentageOutlined,
} from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import { channelApi, type ModelInput } from '@/api/channels';

/** 编辑器内部行：带临时 key，便于增删 */
export type ModelRow = ModelInput & { key: string };

let seq = 0;
export const newRow = (name = '', patch: Partial<ModelInput> = {}): ModelRow => ({
  key: `m${Date.now()}_${seq++}`, model_name: name, upstream_model: '',
  model_ratio: 1, completion_ratio: 1, status: 1, ...patch,
});

interface Props {
  value: ModelRow[];
  onChange: (rows: ModelRow[]) => void;
  /** 渠道倍率，用于实际倍率预览 */
  channelRate: number;
  /** 获取上游模型所需参数 */
  fetchParams: () => { channel_id?: number; type?: string; base_url?: string; api_key?: string };
  canFetch: boolean;
}

export default function ModelEditor({ value, onChange, channelRate, fetchParams, canFetch }: Props) {
  const { message } = AntApp.useApp();
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [ratioOpen, setRatioOpen] = useState(false);
  const [batchRatio, setBatchRatio] = useState<{ model?: number; completion?: number }>({});
  const [upstream, setUpstream] = useState<string[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const existing = useMemo(() => new Set(value.map((r) => r.model_name.trim())), [value]);
  const rows = useMemo(() => value.filter((r) => !keyword || r.model_name.includes(keyword)
    || (r.upstream_model || '').includes(keyword)), [value, keyword]);
  const duplicates = useMemo(() => {
    const count = new Map<string, number>();
    value.forEach((r) => { const n = r.model_name.trim(); if (n) count.set(n, (count.get(n) || 0) + 1); });
    return new Set([...count].filter(([, c]) => c > 1).map(([n]) => n));
  }, [value]);

  const patch = (key: string, p: Partial<ModelInput>) =>
    onChange(value.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const remove = (keys: string[]) => { onChange(value.filter((r) => !keys.includes(r.key))); setSelected([]); };
  /** 追加模型名（自动去重），返回实际新增数量 */
  const appendNames = (names: string[]) => {
    const seen = new Set(existing);
    const added = names.map((n) => n.trim()).filter((n) => n && !seen.has(n) && seen.add(n)).map((n) => newRow(n));
    onChange([...value, ...added]);
    return added.length;
  };

  const fetchMut = useMutation({
    mutationFn: () => channelApi.fetchModels(fetchParams()),
    onSuccess: (names) => {
      if (!names.length) { message.info('上游没有返回模型'); return; }
      setUpstream(names);
      setPicked(names.filter((n) => !existing.has(n)));
    },
  });

  const columns: ColumnsType<ModelRow> = [
    { title: '启用', width: 64, render: (_, r) =>
      <Switch size="small" checked={r.status === 1} onChange={(v) => patch(r.key, { status: v ? 1 : 0 })} /> },
    { title: '模型名（调用名）', width: 220, render: (_, r) => {
      const dup = duplicates.has(r.model_name.trim());
      return <Tooltip title={dup ? '模型名重复，保存时只保留第一行' : ''}>
        <Input size="small" status={!r.model_name.trim() || dup ? 'error' : undefined} value={r.model_name}
          placeholder="如 gpt-4o" aria-label="模型名" onChange={(e) => patch(r.key, { model_name: e.target.value })} />
      </Tooltip>;
    } },
    { title: <Tooltip title="实际发往上游的模型名，留空表示与调用名相同">上游模型</Tooltip>, width: 200, render: (_, r) =>
      <Input size="small" value={r.upstream_model || ''} placeholder="同调用名" aria-label="上游模型"
        onChange={(e) => patch(r.key, { upstream_model: e.target.value })} /> },
    { title: '模型倍率', width: 104, render: (_, r) =>
      <InputNumber size="small" min={0} max={1000} step={0.1} value={r.model_ratio} style={{ width: '100%' }}
        aria-label="模型倍率" onChange={(v) => patch(r.key, { model_ratio: v ?? 1 })} /> },
    { title: <Tooltip title="输出 token 相对输入的倍率">补全倍率</Tooltip>, width: 104, render: (_, r) =>
      <InputNumber size="small" min={0} max={1000} step={0.1} value={r.completion_ratio} style={{ width: '100%' }}
        aria-label="补全倍率" onChange={(v) => patch(r.key, { completion_ratio: v ?? 1 })} /> },
    { title: <Tooltip title="渠道倍率 × 模型倍率">实际倍率</Tooltip>, width: 90, render: (_, r) =>
      <span className="effective-ratio">{+(channelRate * r.model_ratio).toFixed(4)}×</span> },
    { title: '', width: 44, render: (_, r) =>
      <Button type="text" danger size="small" icon={<DeleteOutlined />} aria-label="删除模型" onClick={() => remove([r.key])} /> },
  ];

  const enabled = value.filter((r) => r.status === 1).length;
  return <div className="model-editor">
    <div className="model-editor-toolbar">
      <Space wrap size={6}>
        <Button size="small" icon={<PlusOutlined />} onClick={() => onChange([...value, newRow()])}>添加一行</Button>
        <Button size="small" onClick={() => setPasteOpen(true)}>批量添加</Button>
        <Tooltip title={canFetch ? '调用上游 /v1/models 获取可用模型' : '请先填写 Base URL 与 API Key'}>
          <Button size="small" icon={<CloudDownloadOutlined />} loading={fetchMut.isPending}
            disabled={!canFetch} onClick={() => fetchMut.mutate()}>从上游获取</Button>
        </Tooltip>
        <Button size="small" icon={<PercentageOutlined />} disabled={!selected.length}
          onClick={() => setRatioOpen(true)}>批量设倍率</Button>
        <Button size="small" disabled={!selected.length}
          onClick={() => onChange(value.map((r) => selected.includes(r.key) ? { ...r, status: r.status ? 0 : 1 } : r))}>切换启用</Button>
        <Button size="small" danger disabled={!selected.length} onClick={() => remove(selected)}>删除所选</Button>
      </Space>
      <Space size={8}>
        <span className="subtle-text">启用 {enabled} / 共 {value.length}</span>
        <Input.Search size="small" allowClear placeholder="搜索模型" style={{ width: 160 }} onSearch={setKeyword}
          onChange={(e) => !e.target.value && setKeyword('')} />
      </Space>
    </div>
    <Table<ModelRow> rowKey="key" size="small" columns={columns} dataSource={rows}
      pagination={rows.length > 50 ? { pageSize: 50, size: 'small' } : false} scroll={{ x: 820, y: 360 }}
      rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
      locale={{ emptyText: '暂无模型，可手动添加、批量粘贴或从上游获取' }} />

    <Modal title="批量添加模型" open={pasteOpen} onCancel={() => setPasteOpen(false)} okText="添加"
      onOk={() => {
        const n = appendNames(pasteText.split(/[\n,，\s]+/));
        message.success(n ? `已添加 ${n} 个模型` : '没有新的模型（已存在的会自动跳过）');
        setPasteText(''); setPasteOpen(false);
      }}>
      <Input.TextArea rows={8} value={pasteText} onChange={(e) => setPasteText(e.target.value)}
        placeholder={'每行一个，或用逗号 / 空格分隔\ngpt-4o\ngpt-4o-mini, claude-3-5-sonnet'} />
    </Modal>

    <Modal title={`批量设置倍率（${selected.length} 个模型）`} open={ratioOpen} onCancel={() => setRatioOpen(false)}
      okText="应用" onOk={() => {
        onChange(value.map((r) => selected.includes(r.key) ? {
          ...r,
          model_ratio: batchRatio.model ?? r.model_ratio,
          completion_ratio: batchRatio.completion ?? r.completion_ratio,
        } : r));
        setBatchRatio({}); setRatioOpen(false);
      }}>
      <Space direction="vertical" style={{ width: '100%' }}>
        <span>模型倍率（留空不修改）</span>
        <InputNumber min={0} max={1000} step={0.1} style={{ width: '100%' }} value={batchRatio.model}
          onChange={(v) => setBatchRatio((s) => ({ ...s, model: v ?? undefined }))} />
        <span>补全倍率（留空不修改）</span>
        <InputNumber min={0} max={1000} step={0.1} style={{ width: '100%' }} value={batchRatio.completion}
          onChange={(v) => setBatchRatio((s) => ({ ...s, completion: v ?? undefined }))} />
      </Space>
    </Modal>

    <Modal title={`上游模型（${upstream?.length || 0} 个）`} open={Boolean(upstream)} width={640}
      onCancel={() => setUpstream(null)} okText={`添加所选（${picked.length}）`} okButtonProps={{ disabled: !picked.length }}
      onOk={() => { const n = appendNames(picked); message.success(`已添加 ${n} 个模型`); setUpstream(null); }}>
      <Space style={{ marginBottom: 12 }}>
        <Button size="small" onClick={() => setPicked((upstream || []).filter((n) => !existing.has(n)))}>全选新模型</Button>
        <Button size="small" onClick={() => setPicked([])}>清空</Button>
        <span className="subtle-text">已配置的模型显示为灰色</span>
      </Space>
      <Checkbox.Group className="upstream-model-list" value={picked} onChange={(v) => setPicked(v as string[])}>
        {(upstream || []).map((name) => <Checkbox key={name} value={name} disabled={existing.has(name)}>
          {name}{existing.has(name) && <Tag bordered={false} style={{ marginLeft: 6 }}>已配置</Tag>}
        </Checkbox>)}
      </Checkbox.Group>
    </Modal>
  </div>;
}

/** 转为提交格式：去掉临时 key 和空行 */
export const toModelInputs = (rows: ModelRow[]): ModelInput[] => rows
  .filter((r) => r.model_name.trim())
  .map(({ key: _key, ...r }) => ({ ...r, model_name: r.model_name.trim(), upstream_model: r.upstream_model?.trim() || null }));
