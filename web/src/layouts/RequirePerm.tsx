import { PropsWithChildren } from 'react';
import { Button, Result } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useUserStore } from '@/store/user';

interface RequirePermProps {
  /** 需要的功能权限码，例如 customer.read。不传表示任何登录用户都可访问 */
  code?: string;
}

/**
 * 路由级权限守卫。
 *
 * 菜单和命令面板都会按权限隐藏入口，但直接改地址栏仍能进页面——之前只能靠
 * 后端返回 403 让页面报一串错误。这里在渲染前就拦下来，给一个明确的 403 页。
 *
 * 权限数据来自 store 的 user.permissions（登录后由 /auth/me 刷新），
 * 因此依赖的是数据本身而不是 hasPerm 函数引用，权限变化会立即生效。
 */
export default function RequirePerm({ code, children }: PropsWithChildren<RequirePermProps>) {
  const navigate = useNavigate();
  const permissions = useUserStore((state) => state.user?.permissions);
  const isSuper = useUserStore((state) => state.user?.is_super);

  const allowed = !code || Boolean(isSuper) || (permissions || []).includes(code);
  if (allowed) return <>{children}</>;

  return (
    <Result
      status="403"
      title="403"
      subTitle={`当前账号没有访问该页面的权限${code ? `（需要 ${code}）` : ''}，请联系管理员在「角色与权限」里为你的职位勾选。`}
      extra={
        <Button type="primary" onClick={() => navigate('/dashboard')}>
          返回仪表盘
        </Button>
      }
    />
  );
}
