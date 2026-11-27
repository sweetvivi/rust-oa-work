import { useEffect, useState } from 'react';
import { App as AntApp, Button, DatePicker, Drawer, Form, Input, InputNumber, Radio, Space, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CopyOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { type PlatformSite } from '@/api/platforms';
import DataEmpty from '@/components/DataEmpty';
import { useAppTime } from '@/utils/time';
import { copyText } from '../Suppliers/copyText';
import { isNewapi } from './syncNewapi';
import {
  type ExpireKind, type RedeemCode, type RedeemPurpose,
  createRedeemCodes, isSub2, loadRedeemList, refreshRedeemList, updateRedeemCode,
} from './redeemCodes';

interface EditValues {
  purpose: RedeemPurpose;
  name: string;
}

interface Values {
  purpose: RedeemPurpose;
  name: string;
  amount: number;
  count: number;
  expire: ExpireKind;
  clock: string;
}

type PurposeFilter = 'all' | RedeemPurpose;
type RangePreset = 'today' | 'yesterday' | 'week' | 'month';

const purposeLabel: Record<string, string> = { test: '测试', topup: '充值' };

function presetRange(preset: RangePreset, minutes: number): [Dayjs, Dayjs] {
  const now = dayjs().utcOffset(minutes);
  if (preset === 'today') return [now.startOf('day'), now.endOf('day')];
  if (preset === 'yesterday') {
    const day = now.subtract(1, 'day');
    return [day.startOf('day'), day.endOf('day')];
  }
  if (preset === 'week') return [now.subtract(6, 'day').startOf('day'), now.endOf('day')];
  return [now.subtract(1, 'month').startOf('day'), now.endOf('day')];
}

function inRange(created: string, range: [Dayjs, Dayjs] | null, minutes: number) {
  if (!range) return true;
  if (!created) return false;
  const parsed = dayjs(created);
  if (!parsed.isValid()) return false;
  const local = parsed.utcOffset(minutes);
  return !local.isBefore(range[0]) && !local.isAfter(range[1]);
}

export default function RedemptionPanel({ site, active }: { site: PlatformSite; active: boolean }) {
  const { message } = AntApp.useApp();
  const { format, minutes } = useAppTime();
  const [form] = Form.useForm<Values>();
  const [editForm] = Form.useForm<EditValues>();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RedeemCode | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [stored, setStored] = useState<RedeemCode[]>([]);
  const [pageSize, setPageSize] = useState(20);
  const [keyword, setKeyword] = useState('');
  const [purpose, setPurpose] = useState<PurposeFilter>('all');
  const [preset, setPreset] = useState<RangePreset | ''>('');
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null);
  const points = site.protocol === 'newapi-yihong';
  const sub2 = isSub2(site.protocol);
  const supported = isNewapi(site.protocol) || sub2;

  useEffect(() => {
    let alive = true;
    loadRedeemList(site.id).then((rows) => { if (alive) setStored(rows); }).catch(() => { if (alive) setStored([]); });
    setKeyword('');
    setPurpose('all');
    setPreset('');
    setRange(null);
    return () => { alive = false; };
  }, [site.id]);

  const reload = async () => {
    setRefreshing(true);
    try {
      setStored(await refreshRedeemList(site));
    } catch (err) {
      message.error(err instanceof Error ? err.message : '拉取兑换码失败');
    } finally {
      setRefreshing(false);
    }
  };
  const copy = async (text: string) => {
    try {
      await copyText(text);
      message.success('已复制');
    } catch {
      message.error('复制失败');
    }
  };
  const applyPreset = (next: RangePreset) => {
    setPreset(next);
    setRange(presetRange(next, minutes));
  };
  const needle = keyword.trim().toLowerCase();
  const rows = stored.filter((row) => {
    if (purpose !== 'all' && row.purpose !== purpose) return false;
    if (!inRange(row.created_at, range, minutes)) return false;
    if (!needle) return true;
    return row.id.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle) || row.code.toLowerCase().includes(needle);
  });
  const totalAmount = rows.reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const totalText = points ? totalAmount.toFixed(2) : `$${Number(totalAmount.toFixed(4))}`;
  const columns: ColumnsType<RedeemCode> = [
    { title: 'ID', dataIndex: 'id', width: 80 },
    { title: '名称', dataIndex: 'name', width: 160, render: (value) => value || '—' },
    {
      title: '兑换码', dataIndex: 'code', width: 280,
      render: (value: string) => value ? (
        <Space size={4}>
          <span>{value}</span>
          <Button type="text" size="small" icon={<CopyOutlined />} aria-label="复制兑换码" onClick={() => copy(value)} />
        </Space>
      ) : '—',
    },
    {
      title: points ? '额度（积分）' : '额度（USD）', width: 120,
      render: (_, row) => row.amount == null ? '—' : points ? row.amount.toFixed(2) : `$${Number(row.amount.toFixed(4))}`,
    },
    { title: '用途', width: 80, render: (_, row) => purposeLabel[row.purpose] || '—' },
    { title: '状态', width: 90, render: (_, row) => <Tag color={row.status === '未使用' ? 'green' : row.status === '已使用' ? 'default' : 'orange'}>{row.status}</Tag> },
    { title: '过期时间', width: 160, render: (_, row) => row.expired_at ? format(row.expired_at, 'YYYY-MM-DD HH:mm') : '永不过期' },
    { title: '创建时间', width: 160, render: (_, row) => row.created_at ? format(row.created_at, 'YYYY-MM-DD HH:mm') : '—' },
    {
      title: '操作', width: 80, fixed: 'right',
      render: (_, row) => <Button type="link" size="small" onClick={() => {
        setEditing(row);
        editForm.setFieldsValue({ name: row.name, purpose: row.purpose || undefined });
      }}>编辑</Button>,
    },
  ];

  if (!supported || !active) return supported ? null : <div className="subtle-text">当前协议暂不支持创建兑换码。</div>;

  return <>
    <div className="embedded-head">
      <Space size={12}>
        <strong>兑换码（{stored.length}）</strong>
        <span className="subtle-text">当前列表总额度 {totalText}</span>
      </Space>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => { form.resetFields(); setOpen(true); }}>创建兑换码</Button>
    </div>
    <Space wrap style={{ marginBottom: 12 }}>
      <Radio.Group optionType="button" buttonStyle="solid" value={purpose} onChange={(event) => setPurpose(event.target.value)}>
        <Radio.Button value="all">全部</Radio.Button>
        <Radio.Button value="test">测试</Radio.Button>
        <Radio.Button value="topup">充值</Radio.Button>
      </Radio.Group>
      <DatePicker.RangePicker
        value={range}
        allowClear
        onChange={(value) => {
          setPreset('');
          setRange(value && value[0] && value[1] ? [value[0], value[1]] : null);
        }}
      />
      <Radio.Group optionType="button" value={preset || undefined} onChange={(event) => applyPreset(event.target.value)}>
        <Radio.Button value="today">今天</Radio.Button>
        <Radio.Button value="yesterday">昨天</Radio.Button>
        <Radio.Button value="week">一周</Radio.Button>
        <Radio.Button value="month">一月</Radio.Button>
      </Radio.Group>
      <Input.Search allowClear placeholder="按名称或 ID 筛选" style={{ width: 220 }}
        onChange={(event) => { if (!event.target.value) setKeyword(''); }}
        onSearch={(value) => setKeyword(value.trim())} />
      <Button icon={<ReloadOutlined />} loading={refreshing} onClick={reload}>刷新</Button>
    </Space>
    <Table rowKey={(row) => `${row.id}-${row.code}`} size="middle" columns={columns} dataSource={rows} scroll={{ x: 'max-content' }}
      locale={{ emptyText: <DataEmpty title={stored.length ? '没有符合条件的兑换码' : '还没有兑换码'} description={stored.length ? '换个用途或时间段再看。' : '点刷新从平台拉取并保存到本机，或创建新的兑换码。'} /> }}
      pagination={{
        pageSize,
        showSizeChanger: true,
        pageSizeOptions: [20, 50, 100, 200, 500, 1000],
        onChange: (_page, size) => setPageSize(size),
      }} />

    <Drawer title="创建兑换码" width={560} open={open} onClose={() => setOpen(false)}
      extra={<Button onClick={() => setOpen(false)}>取消</Button>}
      footer={<div className="wizard-footer">
        <span className="subtle-text">通过提供必要信息添加新的兑换码。</span>
        <Button type="primary" loading={creating} onClick={() => form.submit()}>创建兑换码</Button>
      </div>}>
      <Form form={form} layout="vertical"
        initialValues={{ purpose: 'topup', amount: 10, count: 1, expire: 'never', clock: '00:00:00', name: '' }}
        onFinish={async (values) => {
          setCreating(true);
          try {
            const count = await createRedeemCodes(site, values);
            message.success(`已创建 ${count} 个兑换码`);
            form.resetFields();
            setOpen(false);
            await reload();
          } catch (err) {
            message.error(err instanceof Error ? err.message : '创建失败');
          } finally {
            setCreating(false);
          }
        }}>
        <Form.Item name="purpose" label="用途" rules={[{ required: true, message: '请选择用途' }]}>
          <Radio.Group optionType="button" buttonStyle="solid" options={[{ value: 'test', label: '测试' }, { value: 'topup', label: '充值' }]} />
        </Form.Item>
        <Form.Item name="name" label="名称" extra={`此兑换码的名称（1-20 个字符）${sub2 ? '。名称保存在本系统，用来筛选。' : ''}`}
          rules={[{ required: true, whitespace: true, message: '请输入名称' }, { max: 20, message: '名称最多 20 个字' }]}>
          <Input placeholder="输入名称" maxLength={20} />
        </Form.Item>
        <Form.Item name="amount" label={points ? '额度（积分）' : '额度（USD）'} extra={points ? '输入积分数量' : '输入 USD 的配额数量'}
          rules={[{ required: true, message: '请输入额度' }]}>
          <InputNumber min={0} step={points ? 1 : 0.1} style={{ width: '100%' }} placeholder={points ? '输入积分数量' : '输入 USD 的配额数量'} />
        </Form.Item>
        <Form.Item label="过期时间" extra="留空时间按 00:00:00。选「永不」则不会过期。">
          <Space wrap>
            <Form.Item name="expire" noStyle>
              <Radio.Group optionType="button" options={[
                { value: 'never', label: '永不' },
                { value: 'month', label: '1个月' },
                { value: 'week', label: '1周' },
                { value: 'day', label: '1天' },
              ]} />
            </Form.Item>
            <Form.Item name="clock" noStyle>
              <Input style={{ width: 120 }} placeholder="00:00:00" />
            </Form.Item>
          </Space>
        </Form.Item>
        <Form.Item name="count" label="数量" extra="一次创建多个兑换码（1-100）" rules={[{ required: true, message: '请输入数量' }]}>
          <InputNumber min={1} max={100} precision={0} style={{ width: 160 }} />
        </Form.Item>
      </Form>
    </Drawer>

    <Drawer title="编辑兑换码" width={480} open={Boolean(editing)} onClose={() => setEditing(null)}
      extra={<Button onClick={() => setEditing(null)}>取消</Button>}
      footer={<div className="wizard-footer">
        <span className="subtle-text">{editing?.code || ''}</span>
        <Button type="primary" loading={saving} onClick={() => editForm.submit()}>保存</Button>
      </div>}>
      <Form form={editForm} layout="vertical" onFinish={async (values) => {
        if (!editing) return;
        setSaving(true);
        try {
          setStored(await updateRedeemCode(site, editing, values));
          message.success('兑换码已保存');
          setEditing(null);
        } catch (err) {
          message.error(err instanceof Error ? err.message : '保存失败');
        } finally {
          setSaving(false);
        }
      }}>
        <Form.Item name="name" label="名称" rules={[{ required: true, whitespace: true, message: '请输入名称' }, { max: 20, message: '名称最多 20 个字' }]}>
          <Input placeholder="输入名称" maxLength={20} />
        </Form.Item>
        <Form.Item name="purpose" label="用途" rules={[{ required: true, message: '请选择用途' }]}>
          <Radio.Group optionType="button" buttonStyle="solid" options={[{ value: 'test', label: '测试' }, { value: 'topup', label: '充值' }]} />
        </Form.Item>
      </Form>
    </Drawer>
  </>;
}
