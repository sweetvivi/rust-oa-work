import { useEffect, useState } from 'react';
import { App as AntApp, Button, DatePicker, Drawer, Radio, Space, Spin, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CopyOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { type PlatformSite } from '@/api/platforms';
import { useAppTime } from '@/utils/time';
import { copyText } from '../Suppliers/copyText';
import { type UsageDay, fetchUsage, formatUsage, usageText } from './usage';

type RangePreset = 'today' | 'yesterday' | 'week' | 'month';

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

export default function UsageDrawer({ site, onClose }: { site: PlatformSite | null; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const { minutes } = useAppTime();
  const [preset, setPreset] = useState<RangePreset | ''>('today');
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(() => presetRange('today', minutes));
  const [days, setDays] = useState<UsageDay[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!site) return;
    const next = presetRange('today', minutes);
    setPreset('today');
    setRange(next);
  }, [site, minutes]);

  useEffect(() => {
    if (!site || !range) return;
    const start = range[0].format('YYYY-MM-DD');
    const end = range[1].format('YYYY-MM-DD');
    let cancel = false;
    setLoading(true);
    setError('');
    fetchUsage(site, start, end, minutes).then((rows) => {
      if (!cancel) setDays(rows);
    }).catch((err) => {
      if (cancel) return;
      setDays([]);
      setError(err instanceof Error ? err.message : '拉取消费失败');
    }).finally(() => {
      if (!cancel) setLoading(false);
    });
    return () => { cancel = true; };
  }, [site, range, minutes]);

  const total = days.reduce((sum, day) => sum + day.amount, 0);
  const columns: ColumnsType<UsageDay> = [
    { title: '日期', dataIndex: 'date' },
    { title: '消费', width: 160, align: 'right', render: (_, row) => site ? formatUsage(site.protocol, row.amount) : '—' },
  ];
  const copy = async () => {
    if (!site) return;
    try {
      await copyText(usageText(site, days));
      message.success('已复制');
    } catch {
      message.error('复制失败');
    }
  };

  return (
    <Drawer title={site ? `${site.name} 消费` : '消费'} width={520} open={Boolean(site)} onClose={onClose}
      extra={<Button icon={<CopyOutlined />} onClick={copy} disabled={!site || loading}>复制</Button>}>
      <Space wrap style={{ marginBottom: 12 }}>
        <Radio.Group optionType="button" value={preset || undefined} onChange={(event) => {
          const next = event.target.value as RangePreset;
          setPreset(next);
          setRange(presetRange(next, minutes));
        }}>
          <Radio.Button value="today">今日</Radio.Button>
          <Radio.Button value="yesterday">昨日</Radio.Button>
          <Radio.Button value="week">一周</Radio.Button>
          <Radio.Button value="month">一月</Radio.Button>
        </Radio.Group>
        <DatePicker.RangePicker
          value={range}
          allowClear={false}
          onChange={(value) => {
            if (!value?.[0] || !value[1]) return;
            setPreset('');
            setRange([value[0], value[1]]);
          }}
        />
      </Space>
      {error && <div className="subtle-text" style={{ marginBottom: 8 }}>{error}</div>}
      <Spin spinning={loading}>
        <Table rowKey="date" size="middle" columns={columns} dataSource={days} pagination={false}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0}><strong>总计</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="right"><strong>{site ? formatUsage(site.protocol, total) : '—'}</strong></Table.Summary.Cell>
            </Table.Summary.Row>
          )} />
      </Spin>
    </Drawer>
  );
}
