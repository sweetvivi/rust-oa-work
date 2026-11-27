import { Tag } from 'antd';
import type { ProjectReport, ReportStatus, ReportTag } from '@/api/projects';

export const statusMeta: Record<ReportStatus, { label: string; className: string }> = {
  done: { label: '已完成', className: 'is-done' },
  in_progress: { label: '进行中', className: 'is-in_progress' },
  following: { label: '待跟进', className: 'is-following' },
};

/** 头像与项目标签色板：按 id 稳定取色，同一个人/项目颜色不变 */
const AVATAR_COLORS = ['#0969da', '#1a7f37', '#8250df', '#bc4c00', '#cf222e', '#1b7c83', '#6e7781', '#953800'];
const TAG_COLORS = ['#0969da', '#8250df', '#1a7f37', '#bc4c00', '#cf222e', '#1b7c83', '#6e7781', '#953800', '#0a7ea4'];

export const avatarColor = (id: number) => AVATAR_COLORS[Math.abs(id) % AVATAR_COLORS.length];
export const tagColor = (id: number) => TAG_COLORS[Math.abs(id) % TAG_COLORS.length];
export const avatarText = (name: string) => (name || '?').trim().slice(0, 1).toUpperCase();

export interface TimeTools {
  format: (value?: string | null, pattern?: string) => string;
}

export function ReportStatusPill({ status }: { status: ReportStatus | null }) {
  if (!status) return null;
  const meta = statusMeta[status];
  return <span className={`oa-report-pill ${meta.className}`}>{meta.label}</span>;
}

export function ReportTags({ tags }: { tags: ReportTag[] }) {
  if (tags.length === 0) return <Tag bordered={false}>未关联项目</Tag>;
  return <>{tags.map((tag) => (
    <Tag key={tag.id} color={tagColor(tag.id)} className="oa-report-tag">{tag.name}</Tag>
  ))}</>;
}

/** 日报卡片：头像 + 真实姓名 + 状态 + 项目标签 + 工作内容 */
export default function ReportCard({ item, time }: { item: ProjectReport; time: TimeTools }) {
  return (
    <article className={item.status ? `oa-report-card is-${item.status}` : 'oa-report-card'}>
      <header className="oa-report-card-head">
        <span className="oa-report-card-avatar" style={{ background: avatarColor(item.user_id) }}>
          {avatarText(item.user_name)}
        </span>
        <div className="oa-report-card-who">
          <strong>{item.user_name}</strong>
          <time>{time.format(item.created_at, 'HH:mm')}</time>
        </div>
        <ReportStatusPill status={item.status} />
      </header>
      <div className="oa-report-card-tags">
        <ReportTags tags={item.tags} />
      </div>
      <p className="oa-report-card-content">{item.content}</p>
    </article>
  );
}
