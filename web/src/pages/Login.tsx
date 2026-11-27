import { Form, Input, Button, Checkbox, App as AntApp } from 'antd';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { authApi } from '@/api/auth';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { useUserStore } from '@/store/user';

export default function Login() {
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const setAuth = useUserStore((s) => s.setAuth);
  const { message } = AntApp.useApp();

  const onFinish = async (v: { username: string; password: string }) => {
    setLoading(true);
    try {
      const tp = await authApi.login(v.username, v.password);
      setAuth(tp.access_token, tp.refresh_token, tp.user);
      message.success(`欢迎回来, ${tp.user.real_name || tp.user.username}`);
      nav(sp.get('redirect') || '/dashboard', { replace: true });
    } finally { setLoading(false); }
  };

  return (
    <div className="auth-page">
      <div className="auth-topbar">
        <Link to="/" className="auth-brand">
          <div className="auth-brand-logo">R</div>
          <span>rust_oa</span>
        </Link>
        <ThemeSwitcher />
      </div>
      <div className="auth-container">
        <div className="auth-form">
          <h2>登录</h2>
          <div className="auth-sub">
            还没有账号？<Link to="/register" className="auth-link">立即注册</Link>
          </div>
          <Form layout="vertical" onFinish={onFinish} autoComplete="off"
                initialValues={{ remember: true }}>
            <Form.Item name="username" label="用户名"
                       rules={[{ required: true, message: '请输入用户名' }]}>
              <Input size="large" placeholder="请输入用户名" />
            </Form.Item>
            <Form.Item name="password" label="密码"
                       rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password size="large" placeholder="至少 6 位" />
            </Form.Item>
            <Form.Item name="remember" valuePropName="checked" style={{ marginBottom: 16 }}>
              <Checkbox>记住登录状态</Checkbox>
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }}>
              <Button type="primary" htmlType="submit" block size="large"
                      loading={loading}>登录</Button>
            </Form.Item>
          </Form>
        </div>
      </div>
    </div>
  );
}
