import { useMemo, useState } from 'react';
import { Button, Calendar, Checkbox, Modal, Select, Tooltip } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import { projectReportApi, type ReportDay, type ReportStatus } from '@/api/projects';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import { useAppTime } from '@/utils/time';
import ReportCard, { avatarColor, avatarText, statusMeta, tagColor } from './ReportCard';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function DayCell({ day }: { day?: ReportDay }) {
  if (!day || day.count === 0) return null;
  const tags = new Map<number, string>();
  for (const item of day.items) for (const tag of item.tags) tags.set(tag.id, tag.name);
  return (
    <div className="oa-cal-cell">
      <div className="oa-cal-avatars">
        {day.items.slice(0, 3).map((item) => (
          <span
            key={item.id}
            className="oa-cal-avatar"
            style={{ background: avatarColor(item.user_id) }}
            title={item.user_name}
          >{avatarText(item.user_name)}</span>
        ))}
        {day.count > 3 && <span className="oa-cal-avatar is-more">+{day.count - 3}</span>}
      </div>
      <div className="oa-cal-meta">
        <span className="oa-cal-count">{day.count} 条</span>
        <div className="oa-cal-dots">
          {[...tags.entries()].slice(0, 4).map(([id, name]) => (
            <Tooltip key={id} title={name}>
              <i style={{ background: tagColor(id) }} />
            </Tooltip>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 日报查看：日历 + 当日日报浮窗；发布入口在独立页面 */
export default function ProjectReportsPage() {
  const [cursor, setCursor] = useState<Dayjs>(dayjs());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [projectIds, setProjectIds] = useState<number[]>([]);
  const [mine, setMine] = useState(false);
  const time = useAppTime();

  const projects = useQuery({
    queryKey: ['project-report-options'],
    queryFn: projectReportApi.projectOptions,
  });
  const projectOptions = useMemo(
    () => (projects.data || []).map((p) => ({ value: p.id, label: `${p.name} · ${p.project_no}` })),
    [projects.data],
  );
  const month = cursor.format('YYYY-MM');
  const calendar = useQuery({
    queryKey: ['project-report-calendar', month, projectIds.join(','), mine],
    queryFn: () => projectReportApi.calendar({
      month,
      project_ids: projectIds.length ? projectIds.join(',') : undefined,
      mine,
    }),
  });

  const dayMap = useMemo(() => {
    const map = new Map<string, ReportDay>();
    for (const day of calendar.data?.days || []) map.set(day.date, day);
    return map;
  }, [calendar.data]);

  const selectedDay = selectedDate ? dayMap.get(selectedDate) : undefined;
  const participants = useMemo(() => {
    const ids = new Set<number>();
    for (const day of calendar.data?.days || []) for (const item of day.items) ids.add(item.user_id);
    return ids.size;
  }, [calendar.data]);

  /** 当日提交人（去重）与状态分布，给浮窗顶部做摘要 */
  const dayPeople = useMemo(() => {
    const people = new Map<number, string>();
    for (const item of selectedDay?.items || []) {
      if (!people.has(item.user_id)) people.set(item.user_id, item.user_name);
    }
    return [...people.entries()].map(([id, name]) => ({ id, name }));
  }, [selectedDay]);

  const dayStatus = useMemo(() => {
    const counts: Record<ReportStatus, number> = { done: 0, in_progress: 0, following: 0 };
    for (const item of selectedDay?.items || []) if (item.status) counts[item.status] += 1;
    return counts;
  }, [selectedDay]);

  const selectedLabel = selectedDate ? dayjs(selectedDate) : null;

  return <>
    <PageHeader eyebrow="业务管理" title="日报查看" description="日历按提交日期汇总日报；项目以标签形式挂在日报上，可按项目标签筛选。" />

    <section className="oa-calendar-shell">
      <div className="oa-cal-toolbar">
        <Select mode="multiple" allowClear showSearch optionFilterProp="label" maxTagCount="responsive"
          placeholder="按项目标签筛选" style={{ minWidth: 260, maxWidth: 420 }}
          value={projectIds} onChange={setProjectIds}
          options={projectOptions} />
        <Checkbox checked={mine} onChange={(e) => setMine(e.target.checked)}>只看我的</Checkbox>
        <span className="subtle-text">
          本月 {calendar.data?.total || 0} 条 · {participants} 人 · {calendar.data?.days.length || 0} 天有日报
        </span>
        <div className="oa-cal-toolbar-right">
          <Button icon={<ReloadOutlined />} onClick={() => calendar.refetch()}>刷新</Button>
        </div>
      </div>

      <Calendar
        fullscreen
        value={cursor}
        onSelect={(date, info) => {
          // 切换月份/年份时 antd 也会触发 onSelect（source 为 month/year），
          // 只有点日期格子才打开当日日报浮窗，避免选月份时弹窗。
          setCursor(date);
          if (info.source === 'date') setSelectedDate(date.format('YYYY-MM-DD'));
        }}
        onPanelChange={(date) => setCursor(date)}
        cellRender={(date, info) => (info.type === 'date'
          ? <DayCell day={dayMap.get(date.format('YYYY-MM-DD'))} />
          : info.originNode)}
      />
    </section>

    <Modal
      open={Boolean(selectedDate)}
      onCancel={() => setSelectedDate(null)}
      footer={null}
      width={900}
      className="oa-report-modal"
      title={selectedLabel
        ? <div className="oa-report-modal-title">
            <strong>{selectedLabel.format('YYYY年M月D日')}</strong>
            <span>{WEEKDAYS[selectedLabel.day()]} · {selectedDay?.count || 0} 条日报</span>
          </div>
        : '当日日报'}
    >
      {!selectedDay || selectedDay.count === 0 ? (
        <div className="oa-report-modal-empty">
          <DataEmpty title="这一天还没有日报" description="切换到其他日期查看" />
        </div>
      ) : (
        <div className="oa-report-modal-body">
          <div className="oa-report-summary">
            <div className="oa-report-summary-avatars">
              {dayPeople.slice(0, 6).map((p) => (
                <span key={p.id} className="oa-report-summary-avatar"
                  style={{ background: avatarColor(p.id) }} title={p.name}>{avatarText(p.name)}</span>
              ))}
              {dayPeople.length > 6 && (
                <span className="oa-report-summary-avatar is-more">+{dayPeople.length - 6}</span>
              )}
            </div>
            <span className="oa-report-summary-text">
              {dayPeople.length} 人提交 · 共 {selectedDay.count} 条
            </span>
            <div className="oa-report-summary-status">
              {(Object.keys(dayStatus) as ReportStatus[]).filter((k) => dayStatus[k] > 0).map((k) => (
                <span key={k} className={`oa-report-pill ${statusMeta[k].className}`}>
                  {statusMeta[k].label} {dayStatus[k]}
                </span>
              ))}
            </div>
          </div>

          <div className="oa-report-cards">
            {selectedDay.items.map((item) => <ReportCard key={item.id} item={item} time={time} />)}
          </div>
        </div>
      )}
    </Modal>
  </>;
}
