import { startTransition } from 'react';
import { Alert, Card, Col, Row, Space, Tag } from 'antd';
import { ApiOutlined, IssuesCloseOutlined, ProjectOutlined, ShopOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { channelApi } from '@/api/channels';
import { customerApi } from '@/api/customers';
import { ticketApi } from '@/api/tickets';
import { projectApi } from '@/api/projects';
import AnnouncementBoard from '@/components/AnnouncementBoard';
import MetricCard from '@/components/MetricCard';
import PageHeader from '@/components/PageHeader';
import StatusDot from '@/components/StatusDot';
import { useUserStore } from '@/store/user';
import { scopeLabel } from '@/utils/labels';

const quickActions = [
  { title: '新增客户', note: '录入客户档案与联系人', path: '/customers', icon: <ShopOutlined />, permission: 'customer.write' },
  { title: '提交工单', note: '提交内部问题并设置优先级', path: '/tickets', icon: <IssuesCloseOutlined />, permission: 'ticket.write' },
  { title: '创建项目', note: '登记提交人、经办人与进度', path: '/projects', icon: <ProjectOutlined />, permission: 'project.write' },
  { title: '管理供应商', note: '账号、渠道密钥与倍率', path: '/ai/suppliers', icon: <ApiOutlined />, permission: 'supplier.manage' },
];

export default function Dashboard() {
  const navigate = useNavigate();
  const user = useUserStore((s) => s.user);
  const hasPerm = useUserStore((s) => s.hasPerm);
  const canReadChannel = Boolean(user?.is_super || user?.permissions?.includes('ai_channel.read'));
  const canReadCustomer = hasPerm('customer.read');
  const canReadTicket = hasPerm('ticket.read');
  const canReadProject = hasPerm('project.read');
  const noPermission = !user?.is_super && (user?.permissions?.length ?? 0) === 0;
  const scopeText = scopeLabel(user?.data_scope);
  const channels = useQuery({
    queryKey: ['dashboard-channels'],
    queryFn: () => channelApi.list({ page: 1, page_size: 100 }),
    enabled: canReadChannel,
  });
  const probe = useQuery({
    queryKey: ['channel-test-status'],
    queryFn: () => channelApi.testStatus(),
    enabled: canReadChannel,
    refetchInterval: 5000,
  });
  // 没有对应权限就不要发请求：否则每个接口都会 403，拦截器挨个弹红色 toast。
  const customers = useQuery({
    queryKey: ['dashboard-customers'],
    queryFn: () => customerApi.list({ page: 1, page_size: 1 }),
    enabled: canReadCustomer,
  });
  const tickets = useQuery({
    queryKey: ['dashboard-tickets'],
    queryFn: () => ticketApi.list({ page: 1, page_size: 1, status: 'open' }),
    enabled: canReadTicket,
  });
  const projects = useQuery({
    queryKey: ['dashboard-projects'],
    queryFn: () => projectApi.list({ page: 1, page_size: 1, status: 'in_progress' }),
    enabled: canReadProject,
  });
  const enabledChannels = channels.data?.items.filter((item) => item.status === 1).length || 0;
  const healthyRate = channels.data?.total
    ? Math.round((enabledChannels / channels.data.total) * 100)
    : 0;

  return (
    <>
      <PageHeader
        eyebrow="工作台"
        title={`你好，${user?.real_name || user?.username || '用户'}`}
        description="这里汇总今日待办、业务数据和系统运行状态。"
        actions={<Tag>{scopeText} 数据范围</Tag>}
      />

      {noPermission && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 14 }}
          message="当前账号还没有任何功能权限"
          description={
            <span>
              系统权限按「职位」下发：请让管理员在
              <strong> 组织架构 </strong>里把你的职位归属到部门，再到
              <strong> 角色与权限 </strong>给该职位勾选功能权限。
              配置完成后刷新本页即可看到菜单，无需重新登录。
            </span>
          }
        />
      )}

      <Row gutter={[14, 14]}>
        <Col xs={24} sm={12} xl={6}>
          <MetricCard title="待处理工单" value={canReadTicket ? (tickets.data?.total || 0) : '—'} icon={<IssuesCloseOutlined />} tone="orange" note={canReadTicket ? '当前仍处于待处理状态' : '当前职位无工单查看权限'} />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <MetricCard title="客户总数" value={canReadCustomer ? (customers.data?.total || 0) : '—'} icon={<ShopOutlined />} tone="blue" note={canReadCustomer ? '当前数据范围内的客户' : '当前职位无客户查看权限'} />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <MetricCard title="进行中项目" value={canReadProject ? (projects.data?.total || 0) : '—'} icon={<ProjectOutlined />} tone="green" note={canReadProject ? '当前处于进行中的项目' : '当前职位无项目查看权限'} />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <MetricCard
            title="可用 AI 渠道"
            value={canReadChannel ? enabledChannels : '—'}
            suffix={canReadChannel && channels.data?.total ? `/ ${channels.data.total}` : undefined}
            icon={<ApiOutlined />}
            tone="violet"
            note={canReadChannel ? `当前可用率 ${healthyRate}%` : '当前角色无渠道查看权限'}
          />
        </Col>
      </Row>

      <Row gutter={[14, 14]} style={{ marginTop: 14 }}>
        <Col xs={24} xl={15}>
          <Card title="快捷操作" extra={<span className="subtle-text">常用业务入口</span>}>
            <div className="quick-action-grid">
              {quickActions.filter((item) => hasPerm(item.permission)).map((item) => (
                <button className="quick-action" key={item.path} onClick={() => startTransition(() => navigate(item.path))}>
                  <span className="quick-action-icon">{item.icon}</span>
                  <span className="quick-action-copy"><strong>{item.title}</strong><span>{item.note}</span></span>
                </button>
              ))}
            </div>
          </Card>
        </Col>

        <Col xs={24} xl={9}>
          <Card title="系统状态" extra={<StatusDot tone="success" label="运行正常" />}>
            <div className="system-status-list">
              <div className="system-status-item">
                <span>后端 API</span><StatusDot tone="success" label="已连接" />
              </div>
              <div className="system-status-item">
                <span>本地数据库</span><StatusDot tone="success" label="SQLite" />
              </div>
              <div className="system-status-item">
                <span>渠道探测任务</span>
                <StatusDot tone={probe.data?.running ? 'info' : 'neutral'} label={probe.data?.running ? '执行中' : '空闲'} />
              </div>
              <div className="system-status-item">
                <span>登录角色</span>
                <Space size={4}>{(user?.role_codes || ['user']).map((role) => <Tag key={role}>{role}</Tag>)}</Space>
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      <AnnouncementBoard />
    </>
  );
}
