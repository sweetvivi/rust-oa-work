import { useEffect } from 'react';
import {
  App as AntApp, AutoComplete, Button, Col, Drawer, Form, Input, InputNumber, Row, Select, Space, Switch, Typography,
} from 'antd';
import { MinusCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import { platformOptions } from '@/probe';
import {
  type GroupContact, type SaveSupplierBody, type Supplier, supplierApi,
} from '@/api/suppliers';

interface Props {
  open: boolean;
  initial: Supplier | null;
  onClose: () => void;
  onSuccess: () => void;
}

interface Values {
  name: string;
  balance?: number | null;
  base_url: string;
  platform: Supplier['platform'];
  username?: string;
  password?: string;
  contacts?: GroupContact[];
  contacts_remark?: string;
  rebate_username?: string;
  rebate_password?: string;
  remark?: string;
  use_proxy?: boolean;
  access_token?: string;
  refresh_token?: string;
}

const supplierPlatformOptions = [...platformOptions, { value: 'custom' as const, label: '自定义' }];
const CONTACT_PRESETS = ['微信', 'QQ', 'Telegram', '飞书', '钉钉'].map((value) => ({ value }));

export default function SupplierForm({ open, initial, onClose, onSuccess }: Props) {
  const [form] = Form.useForm<Values>();
  const { message } = AntApp.useApp();
  const isEdit = Boolean(initial);
  const platform = Form.useWatch('platform', form);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (initial) {
      form.setFieldsValue({
        name: initial.name,
        balance: initial.balance,
        base_url: initial.base_url,
        platform: initial.platform,
        username: initial.username,
        password: initial.password,
        contacts: initial.contacts,
        contacts_remark: initial.contacts_remark,
        rebate_username: initial.rebate_username,
        rebate_password: initial.rebate_password,
        remark: initial.remark,
        use_proxy: initial.use_proxy,
        access_token: initial.access_token,
        refresh_token: initial.refresh_token,
      });
    } else {
      form.setFieldsValue({ platform: 'newapi', use_proxy: false, contacts: [] });
    }
  }, [open, initial, form]);

  const save = useMutation({
    mutationFn: (values: Values) => {
      const body: SaveSupplierBody = {
        name: values.name,
        balance: values.balance ?? null,
        base_url: values.base_url,
        platform: values.platform,
        username: values.username || '',
        password: values.password,
        contacts: values.contacts || [],
        contacts_remark: values.contacts_remark || '',
        rebate_username: values.rebate_username || '',
        rebate_password: values.rebate_password,
        remark: values.remark || '',
        use_proxy: Boolean(values.use_proxy),
        ...(values.platform === 'su2api' || values.platform === 'su2api-token' ? {
          access_token: values.access_token || '',
          refresh_token: values.refresh_token || '',
        } : {}),
      };
      return isEdit ? supplierApi.update(initial!.id, body) : supplierApi.create(body);
    },
    onSuccess: () => {
      message.success(isEdit ? '供应商已保存' : '供应商已创建');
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
    <Drawer title={isEdit ? `编辑供应商 · ${initial?.name}` : '新增供应商'} open={open} onClose={onClose}
      width={760} destroyOnClose
      extra={<Space>
        <Button onClick={onClose}>取消</Button>
        <Button type="primary" loading={save.isPending} onClick={submit}>保存</Button>
      </Space>}>
      <Form form={form} layout="vertical" onFinish={(values) => save.mutate(values)}>
        <Typography.Title level={5} className="form-section-title">基本信息</Typography.Title>
        <Row gutter={12}>
          <Col span={24}>
            <Form.Item name="name" label="供应商名字" rules={[{ required: true, whitespace: true, message: '请输入名字' }, { max: 64 }]}>
              <Input placeholder="如：某某中转" />
            </Form.Item>
          </Col>
          <Col span={16}>
            <Form.Item name="base_url" label="基础地址" extra={platform === 'custom' ? '选填。自定义协议不连接这个地址' : '站点根地址，不要带 /v1'}
              rules={[{
                validator: (_, value) => {
                  const text = typeof value === 'string' ? value.trim() : '';
                  if (!text) return platform === 'custom' ? Promise.resolve() : Promise.reject(new Error('请输入地址'));
                  return /^https?:\/\//.test(text) ? Promise.resolve() : Promise.reject(new Error('需以 http:// 或 https:// 开头'));
                },
              }]}>
              <Input placeholder="https://api.example.com" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="platform" label="接口协议" extra={platform === 'custom' ? '只记录资料，余额和消耗由人工维护' : '探测时用哪套接口'} rules={[{ required: true }]}>
              <Select options={supplierPlatformOptions} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="balance" label={platform === 'newapi-yihong' ? '余额（积分）' : '余额（美元）'} extra={platform === 'custom' ? '人工填写' : '可手填，也可在详情里用账号刷新'}>
              <InputNumber min={0} step={0.1} precision={4} prefix="$" style={{ width: '100%' }} placeholder="可选" />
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
        {(platform === 'su2api' || platform === 'su2api-token') && (
          <Row gutter={12}>
            <Col span={24}>
              <Form.Item name="access_token" label="登录令牌 auth_token"
                extra="这个站的登录态不在 Cookie 里。浏览器打开站点，完成验证并登录后，按 F12 → Application → Local Storage → 该站点，复制 auth_token 粘贴到这里。">
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} placeholder="粘贴 auth_token" />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item name="refresh_token" label="刷新令牌 refresh_token"
                extra="可选，同一处 Local Storage 里的 refresh_token。auth_token 过期后用它换新令牌，不用再过人机验证。">
                <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} placeholder="粘贴 refresh_token" />
              </Form.Item>
            </Col>
          </Row>
        )}

        <Typography.Title level={5} className="form-section-title">联系方式</Typography.Title>
        <Form.Item name="contacts_remark" label="备注">
          <Input placeholder="例如：用公司微信号加上的" maxLength={200} />
        </Form.Item>
        <Form.List name="contacts">
          {(fields, { add, remove }) => (
            <div className="stack-list">
              {fields.map((field) => (
                <div className="stack-row" key={field.key}>
                  <Form.Item name={[field.name, 'label']} rules={[{ required: true, message: '填写名称' }]}>
                    <AutoComplete options={CONTACT_PRESETS} placeholder="微信 / QQ" />
                  </Form.Item>
                  <Form.Item name={[field.name, 'value']} rules={[{ required: true, whitespace: true, message: '填写内容' }]}>
                    <Input placeholder="号码或账号" />
                  </Form.Item>
                  <Form.Item name={[field.name, 'note']}>
                    <Input placeholder="备注" />
                  </Form.Item>
                  <Button type="text" icon={<MinusCircleOutlined />} aria-label="删除联系方式" onClick={() => remove(field.name)} />
                </div>
              ))}
              <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ label: '微信', value: '', note: '' })}>添加联系方式</Button>
            </div>
          )}
        </Form.List>
        <div className="subtle-text" style={{ margin: '8px 0 16px' }}>名称可以自己写，例如微信、QQ，可添加多个。</div>

        <Typography.Title level={5} className="form-section-title">返利账号</Typography.Title>
        <Row gutter={12}>
          <Col span={12}>
            <Form.Item name="rebate_username" label="返利用户名"><Input autoComplete="off" /></Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="rebate_password" label="返利密码">
              <Input autoComplete="off" />
            </Form.Item>
          </Col>
        </Row>

        <Typography.Title level={5} className="form-section-title">代理</Typography.Title>
        <Form.Item name="use_proxy" label="开启代理" valuePropName="checked"
          extra="使用供应商列表里「代理设置」中已启用的代理。拉取模型和探测倍率时会按顺序尝试。">
          <Switch />
        </Form.Item>

        <Form.Item name="remark" label="备注"><Input.TextArea rows={3} maxLength={1000} showCount /></Form.Item>
      </Form>
    </Drawer>
  );
}
