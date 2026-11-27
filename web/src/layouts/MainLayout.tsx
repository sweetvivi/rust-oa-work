import { startTransition, Suspense, useEffect, useMemo, useState } from 'react';
import {
  Avatar, Button, Drawer, Dropdown, Grid, Layout, Menu,
  Space, Spin, Tag, Tooltip, Typography,
} from 'antd';
import {
  ApiOutlined, BellOutlined, CalendarOutlined, DashboardOutlined, DownOutlined, FormOutlined,
  IssuesCloseOutlined, LineChartOutlined, LogoutOutlined, MenuOutlined,
  MenuFoldOutlined, MenuUnfoldOutlined, ProjectOutlined, UnorderedListOutlined,
  SearchOutlined, SettingOutlined, ShopOutlined, TeamOutlined, UserOutlined,
  SafetyCertificateOutlined, IdcardOutlined, RocketOutlined, AccountBookOutlined, PayCircleOutlined, FieldTimeOutlined, SoundOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { authApi } from '@/api/auth';
import { settingsApi } from '@/api/settings';
import { useTimeStore } from '@/utils/time';
import { applySoundSettings } from '@/utils/notifySound';
import NotificationBell from '@/components/NotificationBell';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import AppLogo from '@/components/AppLogo';
import CommandPalette from '@/components/CommandPalette';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { useUserStore } from '@/store/user';

const { Header, Sider, Content } = Layout;

const menuItems = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: '仪表盘' },
  { key: '/ai/ops', icon: <RocketOutlined />, label: '平台运营', permission: 'platform.ops' },
  { key: '/ai/ops/finance', icon: <AccountBookOutlined />, label: '平台消耗', permission: 'platform.usage' },
  { key: '/ai/ops/topup', icon: <PayCircleOutlined />, label: '供应商充值', permission: 'supplier.topup' },
  { key: '/ai/suppliers', icon: <ApiOutlined />, label: '供应商管理', permission: 'supplier.manage' },
  { key: '/customers', icon: <ShopOutlined />, label: '客户管理', permission: 'customer.read' },
  { key: '/tickets', icon: <IssuesCloseOutlined />, label: '问题工单', permission: 'ticket.read' },
  {
    key: 'project-group', icon: <ProjectOutlined />, label: '项目管理',
    children: [
      { key: '/projects', icon: <UnorderedListOutlined />, label: '项目列表', permission: 'project.read' },
      { key: '/projects/reports', icon: <CalendarOutlined />, label: '日报查看', permission: 'project.report.read' },
      { key: '/projects/reports/publish', icon: <FormOutlined />, label: '日报发布', permission: 'project.report.write' },
    ],
  },
  { key: '/sales/reports', icon: <LineChartOutlined />, label: '销售报表', permission: 'sales.report.view' },
  {
    key: 'system', icon: <SettingOutlined />, label: '系统管理',
    children: [
      { key: '/system/users', icon: <UserOutlined />, label: '用户管理', permission: 'user.read' },
      { key: '/system/organization', icon: <TeamOutlined />, label: '组织架构', permission: 'dept.read' },
      { key: '/system/roles', icon: <SafetyCertificateOutlined />, label: '角色与权限', permission: 'role.read' },
      { key: '/system/time', icon: <FieldTimeOutlined />, label: '时间设置', permission: 'role.write' },
      { key: '/system/sound', icon: <SoundOutlined />, label: '提示音', permission: 'role.write' },
    ],
  },
];

const routeMeta: Record<string, { section: string; title: string }> = {
  '/dashboard': { section: '工作台', title: '仪表盘' },
  '/customers': { section: '业务管理', title: '客户管理' },
  '/tickets': { section: '业务管理', title: '问题工单' },
  '/projects': { section: '业务管理', title: '项目管理' },
  '/projects/reports': { section: '业务管理', title: '日报查看' },
  '/projects/reports/publish': { section: '业务管理', title: '日报发布' },
  '/sales/reports': { section: '数据分析', title: '销售报表' },
  '/ai/ops': { section: '平台运营', title: '平台运营' },
  '/ai/ops/finance': { section: '平台运营', title: '平台消耗' },
  '/ai/ops/topup': { section: '平台运营', title: '供应商充值' },
  '/ai/suppliers': { section: '供应商', title: '供应商管理' },
  '/system/users': { section: '系统管理', title: '用户管理' },
  '/system/organization': { section: '系统管理', title: '组织架构' },
  '/system/roles': { section: '系统管理', title: '角色与权限' },
  '/system/time': { section: '系统管理', title: '时间设置' },
  '/system/sound': { section: '系统管理', title: '提示音' },
  '/profile': { section: '个人中心', title: '个人资料' },
  '/notifications': { section: '个人中心', title: '消息中心' },
};

/** 详情页高亮所属菜单 */
const navKey = (path: string) => {
  if (path.startsWith('/ai/suppliers/')) return '/ai/suppliers';
  if (path === '/ai/ops/finance') return '/ai/ops/finance';
  if (path === '/ai/ops/topup') return '/ai/ops/topup';
  if (path.startsWith('/ai/ops')) return '/ai/ops';
  return path;
};

interface SideNavProps {
  collapsed?: boolean;
  selectedKey: string;
  onNavigate: (path: string) => void;
}

function SideNav({ collapsed = false, selectedKey, onNavigate }: SideNavProps) {
  // 依赖必须是"会变的权限数据"本身：hasPerm 是 store 上的稳定函数引用，
  // 用它做 useMemo 依赖会导致登录后 me() 刷新权限时菜单不重算（永远停在登录时的旧权限）。
  const permissions = useUserStore((state) => state.user?.permissions);
  const isSuper = useUserStore((state) => state.user?.is_super);
  const visibleItems = useMemo(() => {
    const can = (code?: string) => !code || Boolean(isSuper) || (permissions || []).includes(code);
    return menuItems
      .map((item: any) => item.children
        ? { ...item, children: item.children.filter((child: any) => can(child.permission)) }
        : item)
      .filter((item: any) => {
        if (item.children) return item.children.length > 0;
        return can(item.permission);
      })
      .map(({ permission: _permission, ...rest }: any) => rest);
  }, [permissions, isSuper]);
  return (
    <div className="oa-side-inner">
      <AppLogo collapsed={collapsed} />
      <div className="oa-menu-scroll">
        <Menu
          mode="inline"
          inlineCollapsed={collapsed}
          selectedKeys={[selectedKey]}
          defaultOpenKeys={['project-group', 'system']}
          items={visibleItems}
          onClick={({ key }) => onNavigate(key)}
        />
      </div>
      {!collapsed && <div className="oa-sidebar-version">rust_oa · v0.1.0</div>}
    </div>
  );
}

export default function MainLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const screens = Grid.useBreakpoint();
  const isDesktop = Boolean(screens.lg);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { user, clear, setAuth } = useUserStore();
  useEffect(() => {
    let alive = true;
    const { token, refreshToken, user: current } = useUserStore.getState();
    if (!token || !refreshToken || !current) return;
    authApi.me().then((fresh) => {
      if (!alive) return;
      setAuth(token, refreshToken, { ...current, permissions: fresh.permissions, is_super: fresh.is_super, role_codes: fresh.role_codes });
    }).catch(() => {});
    return () => { alive = false; };
  }, [setAuth]);
  const setTimezone = useTimeStore((state) => state.setTimezone);
  const timezone = useQuery({ queryKey: ['app-timezone'], queryFn: settingsApi.timezone, staleTime: 60_000 });
  useEffect(() => {
    if (timezone.data?.timezone) setTimezone(timezone.data.timezone);
  }, [timezone.data, setTimezone]);
  const sounds = useQuery({ queryKey: ['notify-sounds'], queryFn: settingsApi.notifySounds, staleTime: 60_000 });
  useEffect(() => {
    if (sounds.data) applySoundSettings(sounds.data);
  }, [sounds.data]);
  const meta = useMemo(
    () => routeMeta[location.pathname]
      || (location.pathname.startsWith('/ai/suppliers/') ? { section: '供应商', title: '供应商详情' } : null)
      || (location.pathname.startsWith('/ai/ops/') ? { section: '平台运营', title: '平台详情' } : null)
      || { section: 'rust_oa', title: '页面' },
    [location.pathname],
  );

  const go = (path: string) => {
    setMobileOpen(false);
    startTransition(() => navigate(path));
  };
  const logout = () => {
    clear();
    navigate('/login');
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Layout className="oa-layout">
      {isDesktop && (
        <Sider
          width={232}
          collapsedWidth={72}
          collapsed={collapsed}
          trigger={null}
          theme="light"
          className="oa-sider"
        >
          <SideNav collapsed={collapsed} selectedKey={navKey(location.pathname)} onNavigate={go} />
        </Sider>
      )}
      <Drawer
        className="oa-mobile-drawer"
        width={280}
        placement="left"
        open={!isDesktop && mobileOpen}
        onClose={() => setMobileOpen(false)}
        closable={false}
        styles={{ body: { padding: 0 } }}
      >
        <SideNav selectedKey={navKey(location.pathname)} onNavigate={go} />
      </Drawer>

      <Layout className="oa-main-layout">
        <Header className="oa-header">
          <div className="oa-header-left">
            <Tooltip title={isDesktop ? (collapsed ? '展开侧栏' : '收起侧栏') : '打开菜单'}>
              <Button
                type="text"
                className="oa-icon-button"
                icon={isDesktop
                  ? (collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />)
                  : <MenuOutlined />}
                onClick={() => isDesktop ? setCollapsed(!collapsed) : setMobileOpen(true)}
              />
            </Tooltip>
            <div className="oa-route-title">
              <span>{meta.section}</span>
              <strong>{meta.title}</strong>
            </div>
          </div>

          <div className="oa-header-actions">
            <Button className="oa-global-search" icon={<SearchOutlined />} onClick={() => setSearchOpen(true)}>
              搜索
              <kbd>Ctrl K</kbd>
            </Button>
            <ThemeSwitcher />
            <NotificationBell />
            {user?.is_super && <Tag className="role-tag">超级管理员</Tag>}
            <Dropdown
              trigger={['click']}
              menu={{ items: [
                { key: 'account', disabled: true, label: user?.username || '账号' },
                { type: 'divider' },
                { key: 'profile', icon: <IdcardOutlined />, label: '个人资料', onClick: () => go('/profile') },
                { key: 'notifications', icon: <BellOutlined />, label: '消息中心', onClick: () => go('/notifications') },
                { type: 'divider' },
                { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: logout },
              ] }}
            >
              <Space className="oa-user-trigger" size={8}>
                <Avatar size={30} className="oa-avatar" icon={<UserOutlined />} />
                <span className="oa-user-copy">
                  <Typography.Text strong>{user?.real_name || user?.username}</Typography.Text>
                  <small>{user?.role_codes?.[0] || 'user'}</small>
                </span>
                <DownOutlined className="oa-user-arrow" />
              </Space>
            </Dropdown>
          </div>
        </Header>
        <Content className="oa-content">
          <main className="oa-content-inner">
            <Suspense fallback={<div className="route-loading"><Spin size="large" /></div>}>
              <Outlet />
            </Suspense>
          </main>
        </Content>
        <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      </Layout>
    </Layout>
  );
}
