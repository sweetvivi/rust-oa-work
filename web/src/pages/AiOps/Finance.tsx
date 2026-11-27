import { useEffect, useRef, useState } from 'react';
import { App as AntApp, Button, DatePicker, Radio, Space, Spin, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { type PlatformSite, platformApi } from '@/api/platforms';
import { type Supplier, supplierApi } from '@/api/suppliers';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';
import { useAppTime } from '@/utils/time';
import { eachDay, formatUsage, supportsUsage } from './usage';
import {
  type FinanceKind, type HistoryRow, fetchPlatformDays, fetchSupplierDays, historyAmount, loadHistory, saveHistory,
} from './financeData';

type RangePreset = 'today' | 'yesterday' | 'week' | 'month';

interface FinanceRow {
  key: string;
  kind: FinanceKind;
  id: number;
  name: string;
  protocol: string;
  date: string;
  amount: number | null;
  loading: boolean;
  error: string;
}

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

type TotalTone = 'normal' | 'warning' | 'danger' | 'muted';

interface TotalInfo {
  /** 金额文案；失败时是说明文字，不是 $0 */
  text: string;
  tone: TotalTone;
  failed: number;
}

/**
 * 总计要能区分三种情况，否则「全部拉取失败」会显示成 $0，看起来像真的没消费。
 * - 全部失败 → danger，文案「全部拉取失败」
 * - 部分失败 → 正常金额 + warning，另标失败条数
 * - 全部成功 → 正常金额
 */
function totalInfo(rows: FinanceRow[]): TotalInfo {
  const failed = rows.filter((row) => !row.loading && row.amount == null).length;
  const ready = rows.filter((row) => row.amount != null);
  if (!ready.length) {
    if (rows.some((row) => row.loading)) return { text: '统计中…', tone: 'muted', failed: 0 };
    if (!rows.length) return { text: '$0', tone: 'normal', failed: 0 };
    return { text: '全部拉取失败', tone: 'danger', failed };
  }
  const points = ready.filter((row) => row.protocol === 'newapi-yihong').reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const dollars = ready.filter((row) => row.protocol !== 'newapi-yihong').reduce((sum, row) => sum + (row.amount ?? 0), 0);
  const parts: string[] = [];
  if (ready.some((row) => row.protocol !== 'newapi-yihong')) parts.push(`$${Number(dollars.toFixed(4))}`);
  if (ready.some((row) => row.protocol === 'newapi-yihong')) parts.push(`积分 ${Number(points.toFixed(2))}`);
  return { text: parts.join('　'), tone: failed ? 'warning' : 'normal', failed };
}

function rowKey(kind: FinanceKind, id: number, date: string) {
  return `${kind}:${id}:${date}`;
}

/** 总计的展示：失败态和正常态用不同颜色，避免 $0 被误读成「没有消费」 */
function TotalValue({ info }: { info: TotalInfo }) {
  const toneClass = info.tone === 'normal' ? '' : ` is-${info.tone}`;
  return (
    <span className={`finance-summary-value${toneClass}`}>
      {info.text}
      {info.tone === 'warning' && info.failed > 0 && (
        <Tag color="warning" className="finance-fail-count">{info.failed} 条失败</Tag>
      )}
    </span>
  );
}

function runs(dates: string[]) {
  const groups: string[][] = [];
  [...dates].sort().forEach((date) => {
    const last = groups[groups.length - 1];
    const prev = last?.[last.length - 1];
    if (prev && dayjs(prev).add(1, 'day').format('YYYY-MM-DD') === date) last.push(date);
    else groups.push([date]);
  });
  return groups;
}

export default function FinancePage() {
  const { message } = AntApp.useApp();
  const { minutes } = useAppTime();
  const today = dayjs().utcOffset(minutes).format('YYYY-MM-DD');
  const [preset, setPreset] = useState<RangePreset | ''>('today');
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => presetRange('today', minutes));
  const [rows, setRows] = useState<FinanceRow[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [platformPage, setPlatformPage] = useState({ current: 1, pageSize: 20 });
  const [supplierPage, setSupplierPage] = useState({ current: 1, pageSize: 20 });
  const sitesRef = useRef<PlatformSite[]>([]);
  const suppliersRef = useRef<Supplier[]>([]);
  const canView = useUserStore((state) => state.hasPerm)('platform.usage');
  const start = range[0].format('YYYY-MM-DD');
  const end = range[1].format('YYYY-MM-DD');

  useEffect(() => {
    if (!canView) return;
    let cancel = false;
    const dates = eachDay(start, end);
    const applyDates = (kind: FinanceKind, id: number, patch: (date: string) => Partial<FinanceRow>, datesToTouch: string[]) => {
      if (cancel) return;
      const keys = new Set(datesToTouch.map((date) => rowKey(kind, id, date)));
      setRows((prev) => prev.map((row) => keys.has(row.key) ? { ...row, ...patch(row.date) } : row));
    };
    setLoadingList(true);
    Promise.all([
      platformApi.list({ page: 1, page_size: 1000 }),
      supplierApi.list({ page: 1, page_size: 1000 }),
    ]).then(async ([platforms, suppliers]) => {
      if (cancel) return;
      const history = await loadHistory().catch(() => [] as HistoryRow[]);
      const sites = platforms.items.filter((site) => supportsUsage(site.protocol));
      const shops = suppliers.items.filter((item) => supportsUsage(item.platform));
      sitesRef.current = sites;
      suppliersRef.current = shops;
      const next: FinanceRow[] = [
        ...sites.flatMap((site) => dates.map((date) => {
          const cached = date === today ? null : historyAmount(history, 'platform', site.id, date);
          return {
            key: rowKey('platform', site.id, date), kind: 'platform' as const, id: site.id, name: site.name,
            protocol: site.protocol, date, amount: cached, loading: cached == null, error: '',
          };
        })),
        ...shops.flatMap((item) => dates.map((date) => {
          const cached = date === today ? null : historyAmount(history, 'supplier', item.id, date);
          return {
            key: rowKey('supplier', item.id, date), kind: 'supplier' as const, id: item.id, name: item.name,
            protocol: item.platform, date, amount: cached, loading: cached == null, error: '',
          };
        })),
      ];
      setRows(next);
      setLoadingList(false);
      const jobs: Array<() => Promise<void>> = [];
      const queue = (kind: FinanceKind, id: number, protocolDates: string[], load: (dates: string[]) => Promise<{ date: string; amount: number }[]>) => {
        runs(protocolDates).forEach((dates) => {
          jobs.push(async () => {
            if (cancel) return;
            try {
              const days = await load(dates);
              for (const day of days) {
                if (day.date !== today) await saveHistory(kind, id, day.date, day.amount).catch(() => undefined);
              }
              const found = new Map(days.map((day) => [day.date, day.amount]));
              applyDates(kind, id, (date) => {
                const amount = found.get(date);
                if (amount == null) return { loading: false, error: '拉取失败' };
                return { amount, loading: false, error: '' };
              }, dates);
            } catch (err) {
              const error = err instanceof Error ? err.message : '拉取失败';
              applyDates(kind, id, () => ({ loading: false, error }), dates);
            }
          });
        });
      };
      sites.forEach((site) => {
        const pending = dates.filter((date) => date === today || historyAmount(history, 'platform', site.id, date) == null);
        queue('platform', site.id, pending, (span) => fetchPlatformDays(site, span, minutes));
      });
      shops.forEach((item) => {
        const pending = dates.filter((date) => date === today || historyAmount(history, 'supplier', item.id, date) == null);
        queue('supplier', item.id, pending, (span) => fetchSupplierDays(item, span, minutes));
      });
      let index = 0;
      await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, async () => {
        while (index < jobs.length) {
          const job = jobs[index];
          index += 1;
          if (cancel) return;
          await job();
        }
      }));
    }).catch(() => {
      if (!cancel) setLoadingList(false);
    });
    return () => { cancel = true; };
  }, [canView, start, end, minutes, today]);

  useEffect(() => {
    setPlatformPage((page) => ({ ...page, current: 1 }));
    setSupplierPage((page) => ({ ...page, current: 1 }));
  }, [start, end]);

  const refreshRow = async (row: FinanceRow) => {
    const site = sitesRef.current.find((item) => item.id === row.id);
    const supplier = suppliersRef.current.find((item) => item.id === row.id);
    if (row.kind === 'platform' && !site) return;
    if (row.kind === 'supplier' && !supplier) return;
    setRows((prev) => prev.map((item) => item.key === row.key ? { ...item, loading: true, error: '' } : item));
    try {
      const amount = row.kind === 'platform'
        ? (await fetchPlatformDays(site as PlatformSite, [row.date], minutes))[0]?.amount ?? 0
        : (await fetchSupplierDays(supplier as Supplier, [row.date], minutes))[0]?.amount ?? 0;
      if (row.date !== today) await saveHistory(row.kind, row.id, row.date, amount).catch(() => undefined);
      setRows((prev) => prev.map((item) => item.key === row.key ? { ...item, amount, loading: false, error: '' } : item));
    } catch (err) {
      setRows((prev) => prev.map((item) => item.key === row.key ? { ...item, loading: false } : item));
      message.error(err instanceof Error ? err.message : '刷新失败');
    }
  };

  const platforms = rows.filter((row) => row.kind === 'platform');
  const suppliers = rows.filter((row) => row.kind === 'supplier');

  /**
   * 表格按「平台 × 日期」展平：同一平台的连续行名称完全相同。
   * 名称列原本没设宽度，AntD 会把剩余空间全分给它（实测 794px），
   * 结果一半以上宽度都在重复显示同一个词。这里限宽 + 同组只显示首行。
   * 另外插一个无宽度的弹性列吸收剩余宽度，否则四列都会被等比放大、撑得很散。
   */
  const buildColumns = (list: FinanceRow[]): ColumnsType<FinanceRow> => [
    {
      title: '名称', dataIndex: 'name', width: 200,
      render: (value: string, row, index) => {
        const prev = list[index - 1];
        const sameGroup = prev && prev.kind === row.kind && prev.id === row.id;
        return sameGroup
          ? <span className="finance-name-repeat" aria-label={`同 ${value}`}>〃</span>
          : <span className="finance-name">{value}</span>;
      },
    },
    { title: '日期', dataIndex: 'date', width: 120 },
    // 不设 width 的弹性列：tableLayout=fixed 下由它吸收剩余宽度，
    // 否则四列会被等比放大，名称列撑到 390px 仍然很空
    { title: '', key: 'spacer', render: () => null },
    {
      title: '消费', width: 180, align: 'right',
      render: (_, row) => {
        if (row.loading && row.amount == null) return <Spin size="small" />;
        if (row.amount == null) {
          return row.error
            ? <Tooltip title={row.error}><Tag color="error" className="finance-error-tag">拉取失败</Tag></Tooltip>
            : <span className="subtle-text">—</span>;
        }
        return <strong className="finance-amount">{formatUsage(row.protocol, row.amount)}</strong>;
      },
    },
    {
      title: '', width: 56, align: 'center',
      render: (_, row) => (
        <Button type="text" size="small" icon={<ReloadOutlined />} aria-label="强制刷新" title="强制刷新"
          loading={row.loading && row.amount != null} onClick={() => refreshRow(row)} />
      ),
    },
  ];
  const platformColumns = buildColumns(platforms);
  const supplierColumns = buildColumns(suppliers);

  if (!canView) return <DataEmpty title="没有平台消耗权限" description="请联系管理员在角色权限里勾选「平台消耗」。" />;

  return <>
    <PageHeader eyebrow="平台运营" title="平台消耗" description="按日期查看平台和供应商消费。今日消费和往日数字都存在服务器，行末刷新会强制重新拉取。" />
    <TableShell toolbar={<>
      <div className="table-toolbar-left">
        <Space wrap>
          <Radio.Group optionType="button" value={preset || undefined} onChange={(event) => {
            const next = event.target.value as RangePreset;
            setPreset(next);
            setRange(presetRange(next, minutes));
          }}>
            <Radio.Button value="today">今日</Radio.Button>
            <Radio.Button value="yesterday">昨天</Radio.Button>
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
      </div>
    </>}>
      <div className="finance-summary">
        <div className="finance-summary-item">
          <span className="finance-summary-label">平台总计</span>
          <TotalValue info={totalInfo(platforms)} />
        </div>
        <div className="finance-summary-item">
          <span className="finance-summary-label">供应商总计</span>
          <TotalValue info={totalInfo(suppliers)} />
        </div>
      </div>
      <div className="finance-section-heading"><strong>平台列表</strong><span>{platforms.length} 条记录</span></div>
      <Table<FinanceRow> rowKey="key" size="middle" tableLayout="fixed" loading={loadingList} columns={platformColumns} dataSource={platforms}
        pagination={{
          current: platformPage.current, pageSize: platformPage.pageSize, showSizeChanger: true,
          pageSizeOptions: [20, 50, 100, 200, 500, 1000],
          onChange: (current, pageSize) => setPlatformPage({ current, pageSize }),
        }}
        locale={{ emptyText: <DataEmpty title="暂无平台消费" description="支持 New API 和 sub2api 的平台会出现在这里。" /> }} />
      <div className="finance-section-heading"><strong>供应商列表</strong><span>{suppliers.length} 条记录</span></div>
      <Table<FinanceRow> rowKey="key" size="middle" tableLayout="fixed" loading={loadingList} columns={supplierColumns} dataSource={suppliers}
        pagination={{
          current: supplierPage.current, pageSize: supplierPage.pageSize, showSizeChanger: true,
          pageSizeOptions: [20, 50, 100, 200, 500, 1000],
          onChange: (current, pageSize) => setSupplierPage({ current, pageSize }),
        }}
        locale={{ emptyText: <DataEmpty title="暂无供应商消费" description="支持 New API 和 sub2api 的供应商会出现在这里。" /> }} />
    </TableShell>
  </>;
}
