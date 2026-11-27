import type { ReactNode } from 'react';
import {
  AuditOutlined, CheckCircleOutlined, ClockCircleOutlined, CustomerServiceOutlined,
  FileTextOutlined, FlagOutlined, MessageOutlined, PhoneOutlined, RocketOutlined,
  SearchOutlined, SyncOutlined, TeamOutlined, ToolOutlined, UserOutlined,
  UserSwitchOutlined, WarningOutlined, SwapOutlined, PlusCircleOutlined,
} from '@ant-design/icons';

/** 自定义进度可选图标（key 与后端白名单一致） */
export const progressIcons: Record<string, { label: string; icon: ReactNode }> = {
  flag: { label: '里程碑', icon: <FlagOutlined /> },
  check: { label: '完成', icon: <CheckCircleOutlined /> },
  clock: { label: '等待', icon: <ClockCircleOutlined /> },
  tool: { label: '处理', icon: <ToolOutlined /> },
  message: { label: '沟通', icon: <MessageOutlined /> },
  phone: { label: '电话', icon: <PhoneOutlined /> },
  search: { label: '排查', icon: <SearchOutlined /> },
  warning: { label: '风险', icon: <WarningOutlined /> },
  rocket: { label: '上线', icon: <RocketOutlined /> },
  user: { label: '人员', icon: <UserOutlined /> },
  file: { label: '文档', icon: <FileTextOutlined /> },
  sync: { label: '进行中', icon: <SyncOutlined /> },
};

/** 可选颜色（key 与后端白名单一致） */
export const progressColors: Record<string, string> = {
  blue: '#1677ff', green: '#52c41a', orange: '#fa8c16', red: '#f5222d',
  purple: '#722ed1', gray: '#8c8c8c', cyan: '#13c2c2', gold: '#faad14',
};

/** 常用自定义状态：一键填入名称、图标与颜色 */
export const progressPresets = [
  { label: '排查中', icon: 'search', color: 'blue' },
  { label: '处理中', icon: 'sync', color: 'blue' },
  { label: '等待反馈', icon: 'clock', color: 'orange' },
  { label: '已联系对方', icon: 'phone', color: 'cyan' },
  { label: '修复中', icon: 'tool', color: 'purple' },
  { label: '待验证', icon: 'flag', color: 'gold' },
  { label: '存在风险', icon: 'warning', color: 'red' },
];

/** 系统事件默认图标 */
export const systemEventIcons: Record<string, { icon: ReactNode; color: string }> = {
  create: { icon: <PlusCircleOutlined />, color: 'gray' },
  status_change: { icon: <SwapOutlined />, color: 'blue' },
  assign: { icon: <UserSwitchOutlined />, color: 'cyan' },
  assist_invite: { icon: <TeamOutlined />, color: 'purple' },
  join: { icon: <UserSwitchOutlined />, color: 'cyan' },
  complete: { icon: <CheckCircleOutlined />, color: 'gold' },
  confirm: { icon: <CheckCircleOutlined />, color: 'green' },
  reopen: { icon: <WarningOutlined />, color: 'red' },
  urge: { icon: <ClockCircleOutlined />, color: 'orange' },
  comment: { icon: <MessageOutlined />, color: 'gray' },
  transfer: { icon: <AuditOutlined />, color: 'orange' },
  service: { icon: <CustomerServiceOutlined />, color: 'blue' },
};
