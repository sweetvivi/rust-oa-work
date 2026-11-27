import { useEffect, useMemo, useRef, useState } from 'react';
import { App as AntApp, Button, DatePicker, Form, Image, Input, InputNumber, Modal, Radio, Select, Space, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import { supplierApi } from '@/api/suppliers';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';
import { useAppTime } from '@/utils/time';
import { formatUsage } from './usage';
import { type SupplierTopup, topupApi } from './topupStore';

interface Values {
  supplier_id: number;
  amount: number;
  remark?: string;
  images?: string[];
}

const IMAGE_LIMIT = 9;

function compressImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new window.Image();
    image.onload = () => {
      const max = 1600;
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('图片处理失败'));
        return;
      }
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片无法读取'));
    };
    image.src = url;
  });
}

function clipboardImages(data: DataTransfer | null) {
  return Array.from(data?.items || [])
    .filter((item) => item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));
}

function PayImages({ value = [], onChange }: { value?: string[]; onChange?: (images: string[]) => void }) {
  const { message } = AntApp.useApp();
  const imagesRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const inputRef = useRef<HTMLInputElement>(null);
  imagesRef.current = value;
  onChangeRef.current = onChange;
  const add = async (files: File[]) => {
    const images = imagesRef.current.slice();
    const picked = files.filter((file) => file.type.startsWith('image/'));
    if (!picked.length) return;
    let overflow = false;
    for (const file of picked) {
      if (images.length >= IMAGE_LIMIT) {
        overflow = true;
        break;
      }
      images.push(await compressImage(file));
    }
    onChangeRef.current?.(images);
    if (overflow) message.warning(`最多 ${IMAGE_LIMIT} 张支付图片`);
  };
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = clipboardImages(event.clipboardData);
      if (!files.length) return;
      event.preventDefault();
      void add(files).catch((err) => message.error(err instanceof Error ? err.message : '图片读取失败'));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [message]);
  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => { if (event.key === 'Enter') inputRef.current?.click(); }}
        style={{ border: '1px dashed var(--ant-color-border, #d9d9d9)', borderRadius: 8, padding: 12, cursor: 'pointer' }}
      >
        <div className="subtle-text">点击选择支付图片，或在此窗口直接粘贴截图，可多张。选填。</div>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = '';
          void add(files).catch((err) => message.error(err instanceof Error ? err.message : '图片读取失败'));
        }} />
      </div>
      {value.length > 0 && (
        <Image.PreviewGroup>
          <Space wrap size={8} style={{ marginTop: 8 }}>
            {value.map((src, index) => (
              <span key={`${index}-${src.length}`} style={{ position: 'relative', display: 'inline-block' }}>
                <Image src={src} width={72} height={72} style={{ objectFit: 'cover', borderRadius: 6 }} />
                <Button type="text" size="small" danger style={{ position: 'absolute', top: 0, right: 0, zIndex: 1 }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onChange?.(value.filter((_, item) => item !== index));
                  }}>删</Button>
              </span>
            ))}
          </Space>
        </Image.PreviewGroup>
      )}
    </div>
  );
}

type RangePreset = 'all' | 'today' | 'yesterday' | 'week' | 'month';

function presetRange(preset: RangePreset, minutes: number): [Dayjs, Dayjs] | null {
  const now = dayjs().utcOffset(minutes);
  if (preset === 'all') return null;
  if (preset === 'today') return [now.startOf('day'), now.endOf('day')];
  if (preset === 'yesterday') {
    const day = now.subtract(1, 'day');
    return [day.startOf('day'), day.endOf('day')];
  }
  if (preset === 'week') return [now.subtract(6, 'day').startOf('day'), now.endOf('day')];
  return [now.subtract(1, 'month').startOf('day'), now.endOf('day')];
}

function totalText(rows: SupplierTopup[]) {
  if (!rows.length) return '$0';
  const points = rows.filter((row) => row.protocol === 'newapi-yihong').reduce((sum, row) => sum + row.amount, 0);
  const dollars = rows.filter((row) => row.protocol !== 'newapi-yihong').reduce((sum, row) => sum + row.amount, 0);
  const parts: string[] = [];
  if (rows.some((row) => row.protocol !== 'newapi-yihong')) parts.push(`$${Number(dollars.toFixed(4))}`);
  if (rows.some((row) => row.protocol === 'newapi-yihong')) parts.push(`积分 ${Number(points.toFixed(2))}`);
  return parts.join('　');
}

export default function TopupPage() {
  const { message } = AntApp.useApp();
  const { format, minutes } = useAppTime();
  const user = useUserStore((state) => state.user);
  const qc = useQueryClient();
  const [form] = Form.useForm<Values>();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierTopup | null>(null);
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState({ current: 1, pageSize: 20 });
  const [preset, setPreset] = useState<RangePreset | ''>('all');
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null);
  const [keyword, setKeyword] = useState('');
  const canView = useUserStore((state) => state.hasPerm)('supplier.topup');
  const list = useQuery({ queryKey: ['supplier-topups'], queryFn: topupApi.list, enabled: canView });
  const suppliers = useQuery({
    queryKey: ['suppliers', 'topup-options'],
    queryFn: () => supplierApi.list({ page: 1, page_size: 1000 }),
    enabled: open,
  });
  const account = user?.real_name || user?.username || '';
  useEffect(() => {
    if (!open) return;
    if (!editing) {
      form.resetFields();
      return;
    }
    form.setFieldsValue({
      supplier_id: editing.supplier_id,
      amount: editing.amount,
      remark: editing.remark,
      images: editing.images,
    });
  }, [open, editing, form]);

  const save = async (values: Values) => {
    const supplier = (suppliers.data?.items || []).find((item) => item.id === values.supplier_id);
    const snapshot = supplier
      ? { supplier_id: supplier.id, supplier_name: supplier.name, base_url: supplier.base_url, protocol: supplier.platform }
      : editing && editing.supplier_id === values.supplier_id
        ? { supplier_id: editing.supplier_id, supplier_name: editing.supplier_name, base_url: editing.base_url, protocol: editing.protocol }
        : null;
    if (!snapshot) {
      message.error('请选择供应商');
      return;
    }
    setSaving(true);
    try {
      const body = {
        ...snapshot,
        amount: values.amount,
        remark: values.remark?.trim() || '',
        images: values.images || [],
      };
      if (editing) {
        await topupApi.update(editing.id, body);
        message.success('充值已修改');
      } else {
        await topupApi.create({ ...body, submit_account: account, submit_at: new Date().toISOString() });
        message.success('充值已保存');
      }
      setOpen(false);
      setEditing(null);
      form.resetFields();
      qc.invalidateQueries({ queryKey: ['supplier-topups'] });
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };
  const confirm = async (row: SupplierTopup) => {
    await topupApi.confirm(row.id, account, new Date().toISOString());
    message.success('已确定');
    qc.invalidateQueries({ queryKey: ['supplier-topups'] });
  };

  const columns: ColumnsType<SupplierTopup> = [
    { title: '供应商', dataIndex: 'supplier_name', ellipsis: true },
    { title: '地址', dataIndex: 'base_url', ellipsis: true, align: 'right', render: (value) => value || '—' },
    {
      title: '充值额度', dataIndex: 'amount', width: 100, align: 'right',
      render: (_, row) => <strong>{formatUsage(row.protocol, row.amount)}</strong>,
    },
    { title: '备注', dataIndex: 'remark', ellipsis: true, render: (value) => value || '—' },
    {
      title: '支付图片', width: 72, align: 'center',
      render: (_, row) => row.images.length ? (
        <Image.PreviewGroup>
          <span style={{ position: 'relative', display: 'inline-block' }}>
            <Image src={row.images[0]} width={32} height={32} style={{ objectFit: 'cover', borderRadius: 4 }} />
            {row.images.slice(1).map((src, index) => (
              <Image key={index} src={src} width={0} height={0} style={{ display: 'none' }} />
            ))}
            {row.images.length > 1 && <span className="subtle-text" style={{ marginLeft: 4 }}>+{row.images.length - 1}</span>}
          </span>
        </Image.PreviewGroup>
      ) : '—',
    },
    {
      title: '提交', width: 128,
      render: (_, row) => (
        <div>
          <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.submit_account || '—'}</div>
          <div className="subtle-text">{format(row.submit_at, 'MM-DD HH:mm')}</div>
        </div>
      ),
    },
    {
      title: '确定', width: 128,
      render: (_, row) => row.confirm_at ? (
        <div>
          <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.confirm_account}</div>
          <div className="subtle-text">{format(row.confirm_at, 'MM-DD HH:mm')}</div>
        </div>
      ) : <Button type="link" size="small" style={{ padding: 0 }} onClick={() => confirm(row)}>确定</Button>,
    },
    {
      title: '', width: 48, align: 'center',
      render: (_, row) => (
        <Button type="text" size="small" icon={<EditOutlined />} aria-label="编辑" onClick={() => { setEditing(row); setOpen(true); }} />
      ),
    },
  ];

  const rows = useMemo(() => {
    const needle = keyword.trim().toLowerCase();
    const items = (list.data || []).filter((row) => !needle || `${row.supplier_name} ${row.base_url}`.toLowerCase().includes(needle));
    if (!range) return items;
    const start = range[0].valueOf();
    const end = range[1].valueOf();
    return items.filter((row) => {
      const time = dayjs(row.submit_at).valueOf();
      return time >= start && time <= end;
    });
  }, [list.data, range, keyword]);
  const rangeKey = `${range ? `${range[0].valueOf()}-${range[1].valueOf()}` : 'all'}:${keyword}`;
  useEffect(() => {
    setPage((current) => ({ ...current, current: 1 }));
  }, [rangeKey]);

  if (!canView) return <DataEmpty title="没有供应商充值权限" description="请联系管理员在角色权限里勾选「供应商充值」。" />;

  return <>
    <PageHeader eyebrow="平台运营" title="供应商充值" description="记录供应商充值额度和提交、确定信息。"
      actions={<Button type="primary" icon={<PlusOutlined />} onClick={() => { setEditing(null); setOpen(true); }}>供应商充值</Button>} />
    <TableShell toolbar={<>
      <div className="table-toolbar-left">
        <Space wrap>
          <Radio.Group optionType="button" value={preset || undefined} onChange={(event) => {
            const next = event.target.value as RangePreset;
            setPreset(next);
            setRange(presetRange(next, minutes));
          }}>
            <Radio.Button value="all">全部</Radio.Button>
            <Radio.Button value="today">今日</Radio.Button>
            <Radio.Button value="yesterday">昨天</Radio.Button>
            <Radio.Button value="week">一周</Radio.Button>
            <Radio.Button value="month">一月</Radio.Button>
          </Radio.Group>
          <DatePicker.RangePicker
            value={range}
            onChange={(value) => {
              if (!value?.[0] || !value[1]) {
                setPreset('all');
                setRange(null);
                return;
              }
              setPreset('');
              setRange([value[0].startOf('day'), value[1].endOf('day')]);
            }}
          />
          <Input.Search allowClear placeholder="搜索供应商或地址" style={{ width: 220 }} onSearch={setKeyword} onChange={(event) => { if (!event.target.value) setKeyword(''); }} />
        </Space>
      </div>
      <div className="table-toolbar-right">
        <span className="subtle-text">共 {rows.length} 条</span>
      </div>
    </>}>
      <div style={{ padding: '4px 0 12px', fontSize: 16 }}>
        列表总计：<strong>{totalText(rows)}</strong>
      </div>
      <Table<SupplierTopup> rowKey="id" size="middle" tableLayout="fixed" loading={list.isLoading} columns={columns}
        dataSource={rows}
        pagination={{
          current: page.current, pageSize: page.pageSize, showSizeChanger: true,
          pageSizeOptions: [20, 50, 100, 200, 500, 1000],
          onChange: (current, pageSize) => setPage({ current, pageSize }),
        }}
        locale={{ emptyText: <DataEmpty title="暂无充值记录" description="点右上角「供应商充值」，选择供应商并填写额度。" /> }} />
    </TableShell>
    <Modal title={editing ? '编辑充值' : '供应商充值'} open={open} onCancel={() => { setOpen(false); setEditing(null); }} onOk={() => form.submit()}
      confirmLoading={saving} okText="保存" destroyOnClose width={640}>
      <Form form={form} layout="vertical" onFinish={save}>
        <Form.Item name="supplier_id" label="供应商" rules={[{ required: true, message: '请选择供应商' }]}>
          <Select
            showSearch
            placeholder="搜索供应商或地址"
            loading={suppliers.isLoading}
            popupMatchSelectWidth={560}
            filterOption={(input, option) => {
              const needle = input.trim().toLowerCase();
              if (!needle) return true;
              const name = String(option?.label ?? '').toLowerCase();
              const address = String(option?.address ?? '').toLowerCase();
              return name.includes(needle) || address.includes(needle);
            }}
            optionRender={(option) => (
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <span>{option.label}</span>
                <span className="subtle-text" style={{ marginLeft: 'auto', textAlign: 'right' }}>{String(option.data.address || '—')}</span>
              </div>
            )}
            options={(() => {
              const options = (suppliers.data?.items || []).map((item) => ({ value: item.id, label: item.name, address: item.base_url }));
              if (editing && !options.some((item) => item.value === editing.supplier_id)) {
                options.unshift({ value: editing.supplier_id, label: editing.supplier_name, address: editing.base_url });
              }
              return options;
            })()}
          />
        </Form.Item>
        <Form.Item name="amount" label="额度" rules={[{ required: true, message: '请输入额度' }]}>
          <InputNumber min={0.0001} style={{ width: '100%' }} placeholder="输入充值额度" />
        </Form.Item>
        <Form.Item name="remark" label="备注">
          <Input.TextArea rows={3} maxLength={500} placeholder="选填" />
        </Form.Item>
        <Form.Item name="images" label="支付图片">
          <PayImages />
        </Form.Item>
      </Form>
    </Modal>
  </>;
}
