import client, { req } from './client';
import type { Paged } from './channels';

/** 只有三个状态：进行中 → 待确认 → 已完成 */
export type TicketStatus = 'processing' | 'resolved' | 'closed';
export type TicketView = 'dept' | 'mine' | 'initiated' | 'confirm' | 'all';

export interface Ticket {
  id: number;
  ticket_no: string;
  title: string;
  description: string | null;
  category_id: number | null;
  category_name: string | null;
  priority: 'P0' | 'P1' | 'P2' | 'P3';
  status: TicketStatus;
  submitter_id: number;
  submitter_name: string | null;
  submit_dept_id: number | null;
  submit_dept_name: string | null;
  target_dept_id: number | null;
  target_dept_name: string | null;
  assist_dept_ids: string | null;
  assist_dept_names: string | null;
  /** 最新进展（处理人自由填写） */
  progress_label: string | null;
  progress_icon: string | null;
  progress_color: string | null;
  progress_at: string | null;
  participant_count: number;
  participant_names: string | null;
  sla_deadline: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  /** 当前用户能否直接参与（列表“参与处理”按钮） */
  can_join: boolean;
  /** 当前用户已参与次数，0 = 未参与 */
  my_actions: number;
}

export interface Participant {
  user_id: number;
  name: string | null;
  dept_id: number | null;
  dept_name: string | null;
  /** 0 表示已邀请但尚未处理 */
  action_count: number;
  first_at: string;
  last_at: string;
}

export interface TicketPerms {
  is_submitter: boolean;
  is_participant: boolean;
  can_handle: boolean;
  can_confirm: boolean;
  can_reopen: boolean;
  can_urge: boolean;
}

export type TicketDetailData = Ticket & { participants: Participant[]; perms: TicketPerms };

export interface TicketEvent {
  id: number;
  action: string;
  actor_id: number;
  actor_name: string | null;
  actor_dept_name: string | null;
  from_value: string | null;
  to_value: string | null;
  remark: string | null;
  title: string | null;
  icon: string | null;
  color: string | null;
  created_at: string;
}

export interface ProgressBody { label: string; content?: string; icon?: string; color?: string; }

export interface CreateTicketBody {
  title: string;
  description?: string;
  category_id?: number;
  priority?: string;
  submit_dept_id?: number;
  target_dept_id: number;
  assist_dept_ids?: number[];
}

export type TicketCounts = Record<TicketView, number>;

const post = (id: number, action: string, body: object = {}) =>
  req<{ ok: boolean }>(() => client.post(`/tickets/${id}/${action}`, body));

export const ticketApi = {
  list: (params: Record<string, unknown>) => req<Paged<Ticket>>(() => client.get('/tickets', { params })),
  counts: () => req<TicketCounts>(() => client.get('/tickets/counts')),
  categories: () => req<Array<{ id: number; name: string }>>(() => client.get('/tickets/categories')),
  userOptions: (keyword?: string) =>
    req<Array<{ id: number; name: string; dept_name: string | null }>>(() => client.get('/tickets/user-options', { params: { keyword } })),
  detail: (id: number) => req<TicketDetailData>(() => client.get(`/tickets/${id}`)),
  events: (id: number) => req<TicketEvent[]>(() => client.get(`/tickets/${id}/events`)),
  create: (body: CreateTicketBody) => req<{ id: number }>(() => client.post('/tickets', body)),
  join: (id: number) => post(id, 'join'),
  addProgress: (id: number, body: ProgressBody) => post(id, 'progress', body),
  complete: (id: number, content?: string) => post(id, 'complete', { content }),
  confirm: (id: number, content?: string) => post(id, 'confirm', { content }),
  reopen: (id: number, content: string) => post(id, 'reopen', { content }),
  comment: (id: number, content: string) => post(id, 'comment', { content }),
  urge: (id: number, content?: string) => post(id, 'urge', { content }),
  invite: (id: number, body: { dept_ids: number[]; user_ids: number[]; remark?: string }) =>
    req<{ added: number }>(() => client.post(`/tickets/${id}/invite`, body)),
};

export const ticketStatusMap: Record<TicketStatus, { label: string; tone: 'info' | 'warning' | 'success' }> = {
  processing: { label: '进行中', tone: 'info' },
  resolved: { label: '待确认', tone: 'warning' },
  closed: { label: '已完成', tone: 'success' },
};

export const priorityMap: Record<string, { label: string; color: string; sla: string }> = {
  P0: { label: '紧急', color: 'red', sla: '2 小时' },
  P1: { label: '高', color: 'orange', sla: '8 小时' },
  P2: { label: '中', color: 'blue', sla: '24 小时' },
  P3: { label: '低', color: 'default', sla: '3 天' },
};
