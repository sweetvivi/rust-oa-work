import { startTransition, useMemo, useState } from 'react';
import { Input, Modal } from 'antd';
import {
  ApiOutlined, BellOutlined, CalendarOutlined, DashboardOutlined, FormOutlined, IdcardOutlined, IssuesCloseOutlined, LineChartOutlined,
  FieldTimeOutlined, ProjectOutlined, RocketOutlined, AccountBookOutlined, PayCircleOutlined, SafetyCertificateOutlined, SearchOutlined, ShopOutlined, SoundOutlined,
  TeamOutlined, UserOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useUserStore } from '@/store/user';

const commands = [
  { label: '仪表盘', hint: '工作台与系统概览', path: '/dashboard', icon: <DashboardOutlined /> },
  { label: '平台运营', hint: '平台地址、协议和登录账号', path: '/ai/ops', permission: 'platform.ops', icon: <RocketOutlined /> },
  { label: '平台消耗', hint: '平台和供应商的消费汇总', path: '/ai/ops/finance', permission: 'platform.usage', icon: <AccountBookOutlined /> },
  { label: '供应商充值', hint: '记录供应商充值和确定信息', path: '/ai/ops/topup', permission: 'supplier.topup', icon: <PayCircleOutlined /> },
  { label: '供应商管理', hint: '账号、渠道密钥与倍率', path: '/ai/suppliers', permission: 'supplier.manage', icon: <ApiOutlined /> },
  { label: '客户管理', hint: '客户档案与跟进', path: '/customers', permission: 'customer.read', icon: <ShopOutlined /> },
  { label: '问题工单', hint: '提交与处理问题', path: '/tickets', permission: 'ticket.read', icon: <IssuesCloseOutlined /> },
  { label: '项目管理', hint: '负责人和项目进度', path: '/projects', permission: 'project.read', icon: <ProjectOutlined /> },
  { label: '日报查看', hint: '日历查看每日工作', path: '/projects/reports', permission: 'project.report.read', icon: <CalendarOutlined /> },
  { label: '日报发布', hint: '填写并提交今天的日报', path: '/projects/reports/publish', permission: 'project.report.write', icon: <FormOutlined /> },
  { label: '销售报表', hint: '多维销售分析', path: '/sales/reports', permission: 'sales.report.view', icon: <LineChartOutlined /> },
  { label: '用户管理', hint: '账号与组织归属', path: '/system/users', permission: 'user.read', icon: <UserOutlined /> },
  { label: '组织架构', hint: '部门与职位', path: '/system/organization', permission: 'dept.read', icon: <TeamOutlined /> },
  { label: '角色与权限', hint: 'RBAC 权限配置', path: '/system/roles', permission: 'role.read', icon: <SafetyCertificateOutlined /> },
  { label: '时间设置', hint: '全站显示时区', path: '/system/time', permission: 'role.write', icon: <FieldTimeOutlined /> },
  { label: '提示音', hint: '按消息类型设置频率', path: '/system/sound', permission: 'role.write', icon: <SoundOutlined /> },
  { label: '个人资料', hint: '修改姓名与联系方式', path: '/profile', icon: <IdcardOutlined /> },
  { label: '消息中心', hint: '工单与系统通知', path: '/notifications', icon: <BellOutlined /> },
];

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [keyword, setKeyword] = useState('');
  const navigate = useNavigate();
  // 依赖权限数据本身，而不是 store 上那个稳定的 hasPerm 函数引用：
  // 否则登录后 /auth/me 刷新权限时，命令面板的过滤结果不会更新。
  const permissions = useUserStore((state) => state.user?.permissions);
  const isSuper = useUserStore((state) => state.user?.is_super);
  const items = useMemo(() => {
    const key = keyword.trim().toLowerCase();
    const can = (code?: string) => !code || Boolean(isSuper) || (permissions || []).includes(code);
    return commands.filter((item) => can(item.permission)
      && (!key || `${item.label} ${item.hint}`.toLowerCase().includes(key)));
  }, [keyword, permissions, isSuper]);
  const go = (path: string) => {
    setKeyword('');
    onClose();
    startTransition(() => navigate(path));
  };

  return (
    <Modal
      open={open}
      onCancel={() => { setKeyword(''); onClose(); }}
      footer={null}
      closable={false}
      width={520}
      className="command-modal"
    >
      <Input
        autoFocus
        variant="borderless"
        prefix={<SearchOutlined />}
        placeholder="搜索页面或功能…"
        value={keyword}
        onChange={(event) => setKeyword(event.target.value)}
        onPressEnter={() => items[0] && go(items[0].path)}
      />
      <div className="command-list">
        {items.map((item) => (
          <button key={item.path} onClick={() => go(item.path)}>
            <span className="command-icon">{item.icon}</span>
            <span><strong>{item.label}</strong><small>{item.hint}</small></span>
            <kbd>↵</kbd>
          </button>
        ))}
        {!items.length && <div className="command-empty">没有匹配的功能</div>}
      </div>
      <div className="command-footer">按 Enter 打开首项 · Esc 关闭</div>
    </Modal>
  );
}
