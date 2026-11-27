import { PropsWithChildren } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useUserStore } from '@/store/user';

/** 路由守卫：未登录跳到 /login，带上回跳参数 */
export default function RequireAuth({ children }: PropsWithChildren) {
  const token = useUserStore((s) => s.token);
  const loc = useLocation();
  if (!token) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(loc.pathname)}`} replace />;
  }
  return <>{children}</>;
}
