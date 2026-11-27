import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import MainLayout from './layouts/MainLayout';
import RequireAuth from './layouts/RequireAuth';
import RequirePerm from './layouts/RequirePerm';
import Login from './pages/Login';
import Register from './pages/Register';
import NotFound from './pages/NotFound';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const SuppliersPage = lazy(() => import('./pages/Suppliers/List'));
const SupplierDetailPage = lazy(() => import('./pages/Suppliers/Detail'));
const AiOpsPage = lazy(() => import('./pages/AiOps'));
const PlatformDetailPage = lazy(() => import('./pages/AiOps/Detail'));
const FinancePage = lazy(() => import('./pages/AiOps/Finance'));
const TopupPage = lazy(() => import('./pages/AiOps/Topup'));
const CustomersPage = lazy(() => import('./pages/Customers/List'));
const TicketsPage = lazy(() => import('./pages/Tickets/List'));
const ProjectsPage = lazy(() => import('./pages/Projects/List'));
const ProjectReportsPage = lazy(() => import('./pages/Projects/Reports'));
const PublishReportPage = lazy(() => import('./pages/Projects/Publish'));
const SalesReports = lazy(() => import('./pages/Sales/Reports'));
const UsersPage = lazy(() => import('./pages/System/Users'));
const RolesPage = lazy(() => import('./pages/System/Roles'));
const OrganizationPage = lazy(() => import('./pages/System/Organization'));
const TimeSettingsPage = lazy(() => import('./pages/System/Time'));
const SoundSettingsPage = lazy(() => import('./pages/System/Sound'));
const ProfilePage = lazy(() => import('./pages/Profile'));
const NotificationsPage = lazy(() => import('./pages/Notifications'));

/**
 * 业务路由的权限码与侧边菜单、命令面板保持一致；
 * 权限码写在这里，直接改地址栏访问也会被拦成 403，而不是先渲染页面再让接口 403。
 */
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route element={<RequireAuth><MainLayout /></RequireAuth>}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/customers" element={<RequirePerm code="customer.read"><CustomersPage /></RequirePerm>} />
        <Route path="/tickets" element={<RequirePerm code="ticket.read"><TicketsPage /></RequirePerm>} />
        <Route path="/projects" element={<RequirePerm code="project.read"><ProjectsPage /></RequirePerm>} />
        <Route path="/projects/reports" element={<RequirePerm code="project.report.read"><ProjectReportsPage /></RequirePerm>} />
        <Route path="/projects/reports/publish" element={<RequirePerm code="project.report.write"><PublishReportPage /></RequirePerm>} />
        <Route path="/sales/reports" element={<RequirePerm code="sales.report.view"><SalesReports /></RequirePerm>} />
        <Route path="/ai/ops" element={<RequirePerm code="platform.ops"><AiOpsPage /></RequirePerm>} />
        <Route path="/ai/ops/finance" element={<RequirePerm code="platform.usage"><FinancePage /></RequirePerm>} />
        <Route path="/ai/ops/topup" element={<RequirePerm code="supplier.topup"><TopupPage /></RequirePerm>} />
        <Route path="/ai/ops/:id" element={<RequirePerm code="platform.ops"><PlatformDetailPage /></RequirePerm>} />
        <Route path="/ai/suppliers" element={<RequirePerm code="supplier.manage"><SuppliersPage /></RequirePerm>} />
        <Route path="/ai/suppliers/:id" element={<RequirePerm code="supplier.manage"><SupplierDetailPage /></RequirePerm>} />
        {/* 旧的“全部渠道”入口已移除，统一从供应商进入 */}
        <Route path="/ai/channels" element={<Navigate to="/ai/suppliers" replace />} />
        <Route path="/system/users" element={<RequirePerm code="user.read"><UsersPage /></RequirePerm>} />
        <Route path="/system/organization" element={<RequirePerm code="dept.read"><OrganizationPage /></RequirePerm>} />
        <Route path="/system/roles" element={<RequirePerm code="role.read"><RolesPage /></RequirePerm>} />
        <Route path="/system/time" element={<RequirePerm code="role.write"><TimeSettingsPage /></RequirePerm>} />
        <Route path="/system/sound" element={<RequirePerm code="role.write"><SoundSettingsPage /></RequirePerm>} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
