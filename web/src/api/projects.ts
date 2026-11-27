import client, { req } from './client';
import type { Paged } from './channels';

export interface Project {
  id: number;
  project_no: string;
  name: string;
  customer_id: number | null;
  customer_name: string | null;
  dept_id: number | null;
  dept_name: string | null;
  submitter_id: number;
  submitter_name: string | null;
  manager_id: number | null;
  manager_name: string | null;
  status: string;
  progress: number;
  plan_start_at: string | null;
  plan_end_at: string | null;
  budget: number | null;
  remark: string | null;
  created_at: string;
}

export interface CreateProjectBody {
  name: string;
  customer_id?: number;
  dept_id?: number;
  manager_id?: number;
  status?: string;
  progress?: number;
  plan_start_at?: string;
  plan_end_at?: string;
  budget?: number;
  remark?: string;
}

export const projectApi = {
  list: (params: Record<string, unknown>) =>
    req<Paged<Project>>(() => client.get('/projects', { params })),
  create: (body: CreateProjectBody) =>
    req<{ id: number }>(() => client.post('/projects', body)),
  updateProgress: (id: number, progress: number, content?: string) =>
    req<{ ok: boolean }>(() => client.post(`/projects/${id}/progress`, { progress, content })),
};

/* ---------------- 项目日报（标签模型 + 日历视图） ---------------- */

export type ReportStatus = 'done' | 'in_progress' | 'following';

/** 挂在日报上的项目标签 */
export interface ReportTag {
  id: number;
  name: string;
  project_no: string;
}

/** 日报页专用项目选项（只需要日报查看权限） */
export interface ReportProjectOption {
  id: number;
  name: string;
  project_no: string;
}

export interface ProjectReport {
  id: number;
  user_id: number;
  user_name: string;
  report_date: string;
  status: ReportStatus | null;
  content: string;
  created_at: string;
  tags: ReportTag[];
}

export interface ReportQuery {
  /** 月份 YYYY-MM */
  month?: string;
  /** 精确到某一天 YYYY-MM-DD */
  date?: string;
  /** 按项目标签筛选，逗号分隔的项目 id */
  project_ids?: string;
  keyword?: string;
  mine?: boolean;
}

export interface CreateReportBody {
  /** 选中的项目只作为标签，只生成一条日报 */
  project_ids: number[];
  content: string;
  status?: ReportStatus;
}

export interface ReportMeta {
  /** 服务端按系统时区算出的当天日期 */
  today: string;
  user_name: string;
}

export interface ReportDay {
  date: string;
  count: number;
  items: ProjectReport[];
}

/** 日历数据：某个月按日期分组的日报 */
export interface ReportCalendar {
  month: string;
  total: number;
  days: ReportDay[];
}

export const projectReportApi = {
  calendar: (params: ReportQuery) =>
    req<ReportCalendar>(() => client.get('/projects/reports', { params })),
  meta: () => req<ReportMeta>(() => client.get('/projects/reports/meta')),
  projectOptions: () => req<ReportProjectOption[]>(() => client.get('/projects/reports/projects')),
  mine: (params: { page?: number; page_size?: number }) =>
    req<Paged<ProjectReport>>(() => client.get('/projects/reports/mine', { params })),
  create: (body: CreateReportBody) =>
    req<{ id: number; report_date: string }>(() => client.post('/projects/reports', body)),
};
