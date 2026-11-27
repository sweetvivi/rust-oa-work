import { Form, Input, Button, App as AntApp } from 'antd';
import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { authApi, RegisterBody } from '@/api/auth';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { useUserStore } from '@/store/user';

interface FormValues extends RegisterBody { confirm: string; }

export default function Register() {
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();
  const setAuth = useUserStore((s) => s.setAuth);
  const { message } = AntApp.useApp();

  const onFinish = async (v: FormValues) => {
    setLoading(true);
    try {
      const { confirm: _c, ...body } = v;
      const tp = await authApi.register(body);
      setAuth(tp.access_token, tp.refresh_token, tp.user);
      message.success(`注册成功, 欢迎 ${tp.user.real_name}`);
      nav('/dashboard', { replace: true });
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
          <h2>创建账号</h2>
          <div className="auth-sub">
            已有账号？<Link to="/login" className="auth-link">返回登录</Link>
          </div>
          <Form layout="vertical" onFinish={onFinish} autoComplete="off">
            <Form.Item name="username" label="用户名"
              rules={[
                { required: true, message: '请输入用户名' },
                { min: 3, message: '至少 3 个字符' },
                { pattern: /^[A-Za-z0-9_.]+$/, message: '仅字母/数字/下划线/点' },
              ]}>
              <Input size="large" placeholder="登录用, 后续不可修改" />
            </Form.Item>
            <Form.Item name="real_name" label="真实姓名"
              rules={[{ required: true, message: '请输入真实姓名' }]}>
              <Input size="large" />
            </Form.Item>
            <Form.Item name="password" label="密码"
              rules={[{ required: true, message: '请输入密码' }, { min: 6, message: '至少 6 位' }]}>
              <Input.Password size="large" />
            </Form.Item>
            <Form.Item name="confirm" label="确认密码" dependencies={['password']}
              rules={[
                { required: true, message: '请再次输入密码' },
                ({ getFieldValue }) => ({
                  validator: (_, v) => (!v || getFieldValue('password') === v)
                    ? Promise.resolve() : Promise.reject(new Error('两次密码不一致')),
                }),
              ]}>
              <Input.Password size="large" />
            </Form.Item>
            <Form.Item name="email" label="邮箱 (可选)"
              rules={[{ type: 'email', message: '邮箱格式不正确' }]}>
              <Input size="large" />
            </Form.Item>
            <Form.Item name="phone" label="手机号 (可选)">
              <Input size="large" />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }}>
              <Button type="primary" htmlType="submit" block size="large"
                      loading={loading}>注册并登录</Button>
            </Form.Item>
          </Form>
        </div>
      </div>
    </div>
  );
}
