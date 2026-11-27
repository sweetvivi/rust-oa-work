import { Alert, Modal, Radio, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { formatRatio } from '@/api/suppliers';
import type { GroupQuote, ModelQuote } from '@/probe';

interface Props {
  open: boolean;
  mode: 'models' | 'ratios';
  loading: boolean;
  error: string | null;
  names: string[];
  models: ModelQuote[];
  groups: GroupQuote[];
  groupName: string | null;
  onGroup: (name: string) => void;
  onClose: () => void;
  onApply: () => void;
}

export default function ProbeModal({
  open, mode, loading, error, names, models, groups, groupName, onGroup, onClose, onApply,
}: Props) {
  const group = groups.find((item) => item.name === groupName) ?? null;
  const rows = mode === 'models'
    ? names.map((name) => ({ name, modelRatio: null, completionRatio: null, price: null }))
    : models;
  const columns: ColumnsType<ModelQuote> = [
    { title: '模型', dataIndex: 'name', ellipsis: true },
    ...(mode === 'ratios' ? [
      { title: '模型倍率', width: 110, render: (_: unknown, row: ModelQuote) => formatRatio(row.modelRatio) },
      { title: '补全倍率', width: 110, render: (_: unknown, row: ModelQuote) => formatRatio(row.completionRatio) },
      {
        title: '价格 / 百万', width: 120,
        render: (_: unknown, row: ModelQuote) => (row.price == null ? '—' : `$${Number(row.price.toFixed(4))}`),
      },
      {
        title: '实际倍率', width: 110,
        render: (_: unknown, row: ModelQuote) => (row.modelRatio == null || !group ? '—' : formatRatio(row.modelRatio * group.ratio)),
      },
    ] as ColumnsType<ModelQuote> : []),
  ];

  return (
    <Modal title={mode === 'models' ? '上游模型' : '渠道倍率'} open={open} onCancel={onClose} width={840}
      okText={mode === 'models' ? '写入模型' : '写入渠道'}
      okButtonProps={{ disabled: loading || Boolean(error) || !rows.length }}
      onOk={onApply}>
      {error && <Alert type="error" showIcon style={{ marginBottom: 12 }} message={error} />}
      {mode === 'ratios' && groups.length > 0 && (
        <div className="probe-groups">
          <div className="subtle-text" style={{ marginBottom: 8 }}>选择要写入的分组，它的倍率会作为渠道倍率。</div>
          <Radio.Group value={groupName ?? undefined} onChange={(event) => onGroup(event.target.value)}>
            {groups.map((item) => (
              <Radio.Button key={item.name} value={item.name}>{item.label} · {formatRatio(item.ratio)}</Radio.Button>
            ))}
          </Radio.Group>
        </div>
      )}
      {mode === 'ratios' && <div className="subtle-text" style={{ marginBottom: 8 }}>实际倍率 = 渠道倍率 × 模型倍率。按价格计费的模型只显示价格。</div>}
      <Table<ModelQuote> size="small" rowKey="name" columns={columns} dataSource={rows}
        loading={loading} scroll={{ y: 360 }}
        pagination={rows.length > 50 ? { pageSize: 50, size: 'small' } : false}
        locale={{ emptyText: loading ? '正在请求上游' : '没有可写入的结果' }} />
    </Modal>
  );
}
