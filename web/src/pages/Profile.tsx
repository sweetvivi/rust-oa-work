import { useEffect } from 'react';
import { App as AntApp, Button, Card, Col, Descriptions, Form, Input, Row, Space, Tag } from 'antd';
import { MailOutlined, PhoneOutlined, SaveOutlined, UserOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppTime } from '@/utils/time';
import { authApi, type UpdateProfileBody } from '@/api/auth';
import PageHeader from '@/components/PageHeader';
import { useUserStore } from '@/store/user';

export default function ProfilePage() {
  const [form] = Form.useForm<UpdateProfileBody>();
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: authApi.profile });
  const { format } = useAppTime();

  useEffect(() => {
    if (profile.data) {
      form.setFieldsValue({
        real_name: profile.data.real_name,
        email: profile.data.email || '',
        phone: profile.data.phone || '',
      });
    }
  }, [profile.data, form]);

  const save = useMutation({
    mutationFn: authApi.updateProfile,
    onSuccess: (data) => {
      message.success('个人资料已保存');
      queryClient.setQueryData(['profile'], data);
      // 同步顶部栏显示的姓名
      const { user, token, refreshToken, setAuth } = useUserStore.getState();
      if (user && token && refreshToken) setAuth(token, refreshToken, { ...user, real_name: data.real_name });
    },
  });

  const data = profile.data;
  return <>
    <PageHeader eyebrow="个人中心" title="个人资料" description="维护你的姓名和联系方式，部门、职位、角色由管理员分配。" />
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={14}>
        <Card title="基本信息" loading={profile.isLoading}>
          <Form form={form} layout="vertical" onFinish={(values) => save.mutate(values)} style={{ maxWidth: 480 }}>
            <Form.Item name="real_name" label="姓名"
              rules={[{ required: true, whitespace: true, message: '请输入姓名' }, { max: 32, message: '最多 32 个字符' }]}>
              <Input prefix={<UserOutlined />} placeholder="真实姓名" autoComplete="name" />
            </Form.Item>
            <Form.Item name="phone" label="手机号"
              rules={[{ pattern: /^[\d+\- ]{5,24}$/, message: '请输入正确的手机号或座机号' }]}>
              <Input prefix={<PhoneOutlined />} placeholder="例如 138 0000 0000" autoComplete="tel" />
            </Form.Item>
            <Form.Item name="email" label="邮箱" rules={[{ type: 'email', message: '邮箱格式不正确' }]}>
              <Input prefix={<MailOutlined />} placeholder="name@example.com" autoComplete="email" />
            </Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={save.isPending}>保存修改</Button>
              <Button onClick={() => data && form.setFieldsValue({
                real_name: data.real_name, email: data.email || '', phone: data.phone || '',
              })}>重置</Button>
            </Space>
          </Form>
        </Card>
      </Col>
      <Col xs={24} lg={10}>
        <Card title="账号与组织" loading={profile.isLoading}>
          <Descriptions column={1} size="small">
            <Descriptions.Item label="登录账号">{data?.username}</Descriptions.Item>
            <Descriptions.Item label="主部门">{data?.primary_dept_name || '未分配'}</Descriptions.Item>
            <Descriptions.Item label="所属部门">
              {data?.dept_names.length ? data.dept_names.map((name) => <Tag key={name}>{name}</Tag>) : '未分配'}
            </Descriptions.Item>
            <Descriptions.Item label="职位">
              {data?.position_names.length ? data.position_names.map((name) => <Tag key={name}>{name}</Tag>) : '未分配'}
            </Descriptions.Item>
            <Descriptions.Item label="角色">{data?.role_names || '—'}</Descriptions.Item>
            <Descriptions.Item label="注册时间">
              {format(data?.created_at)}
            </Descriptions.Item>
          </Descriptions>
        </Card>
      </Col>
    </Row>
  </>;
}
