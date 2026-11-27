import { useEffect } from 'react';
import { App as AntApp, Button, Col, Drawer, Form, Input, Row, Select, Space, Switch, Typography } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { platformOptions } from '@/probe';
import { type PlatformSite, type SavePlatformBody, platformApi } from '@/api/platforms';

interface Props {
  open: boolean;
  initial: PlatformSite | null;
  onClose: () => void;
  onSuccess: () => void;
}

interface Values {
  name: string;
  base_url: string;
  protocol: PlatformSite['protocol'];
  username?: string;
  password?: string;
  use_proxy?: boolean;
  access_token?: string;
  refresh_token?: string;
}

export default function PlatformForm({ open, initial, onClose, onSuccess }: Props) {
  const [form] = Form.useForm<Values>();
  const { message } = AntApp.useApp();
  const isEdit = Boolean(initial);
  const protocol = Form.useWatch('protocol', form);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (initial) {
      form.setFieldsValue({
        name: initial.name,
        base_url: initial.base_url,
        protocol: initial.protocol,
        username: initial.username,
        password: initial.password,
        use_proxy: initial.use_proxy,
        access_token: initial.access_token,
        refresh_token: initial.refresh_token,
      });
    } else {
      form.setFieldsValue({ protocol: 'newapi', use_proxy: false });
    }
  }, [open, initial, form]);

  const save = useMutation({
    mutationFn: (values: Values) => {
      const body: SavePlatformBody = {
        name: values.name,
        base_url: values.base_url,
        protocol: values.protocol,
        username: values.username || '',
        password: values.password,
        use_proxy: Boolean(values.use_proxy),
        ...(values.protocol === 'su2api' || values.protocol === 'su2api-token' ? {
          access_token: values.access_token || '',
          refresh_token: values.refresh_token || '',
        } : {}),
      };
      return isEdit ? platformApi.update(initial!.id, body) : platformApi.create(body);
    },
    onSuccess: () => {
      message.success(isEdit ? '平台已保存' : '平台已添加');
      onSuccess();
    },
    onError: (err) => message.error(err instanceof Error ? err.message : '保存失败'),
  });

  const submit = async () => {
    try {
      await form.validateFields();
      form.submit();
    } catch (err) {
      const first = (err as { errorFields?: Array<{ name: (string | number)[]; errors: string[] }> }).errorFields?.[0];
      if (first?.name) form.scrollToField(first.name);
      message.warning(first?.errors?.[0] || '请先补全必填项');
    }
  };

  return (
    <Drawer title={isEdit ? `编辑平台 · ${initial?.name}` : '新增平台'} open={open} onClose={onClose}
      width={640} destroyOnClose
      extra={<Space>
        <Button onClick={onClose}>取消</Button>
        <Button type="primary" loading={save.isPending} onClick={submit}>保存</Button>
      </Space>}>
      <Form form={form} layout="vertical" onFinish={(values) => save.mutate(values)}>
        <Typography.Title level={5} className="form-section-title">基本信息</Typography.Title>
        <Row gutter={12}>
          <Col span={24}>
            <Form.Item name="name" label="平台名字" rules={[{ required: true, whitespace: true, message: '请输入平台名字' }, { max: 64 }]}>
              <Input placeholder="如：极光" />
            </Form.Item>
          </Col>
          <Col span={16}>
            <Form.Item name="base_url" label="基础地址" extra="站点根地址，不要带 /v1"
              rules={[{ required: true, message: '请输入地址' }, { pattern: /^https?:\/\//, message: '需以 http:// 或 https:// 开头' }]}>
              <Input placeholder="https://api.example.com" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="protocol" label="协议" rules={[{ required: true, message: '请选择协议' }]}>
              <Select options={platformOptions} />
            </Form.Item>
          </Col>
        </Row>

        <Typography.Title level={5} className="form-section-title">登录账号</Typography.Title>
        <Row gutter={12}>
          <Col span={12}>
            <Form.Item name="username" label="用户名"><Input autoComplete="off" placeholder="站点登录名" /></Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="password" label="密码">
              <Input autoComplete="off" placeholder="站点登录密码" />
            </Form.Item>
          </Col>
        </Row>
        {(protocol === 'su2api' || protocol === 'su2api-token') && (
          <Row gutter={12}>
            <Col span={24}>
              <Form.Item name="access_token" label="登录令牌 auth_token"
                extra="登录态在站点的 Local Storage 里。登录后按 F12 → Application → Local Storage，复制 auth_token。">
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} placeholder="粘贴 auth_token" />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item name="refresh_token" label="刷新令牌 refresh_token"
                extra="可选。auth_token 过期后用它换新令牌。">
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} placeholder="粘贴 refresh_token" />
              </Form.Item>
            </Col>
          </Row>
        )}

        <Typography.Title level={5} className="form-section-title">代理</Typography.Title>
        <Form.Item name="use_proxy" label="开启代理" valuePropName="checked"
          extra="使用「代理设置」里已启用的代理。">
          <Switch />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
