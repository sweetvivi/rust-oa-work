import { useEffect } from 'react';
import { App as AntApp, Button, Drawer, Form, Input, Space, Switch } from 'antd';
import { MinusCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import { type ChannelKey, type SupplierChannel, supplierApi, uid } from '@/api/suppliers';

interface Props {
  open: boolean;
  supplierId: number;
  initial: SupplierChannel | null;
  onClose: () => void;
  onSaved: () => void;
}

interface Values {
  name: string;
  remark?: string;
  keys: ChannelKey[];
}

export default function ChannelDrawer({ open, supplierId, initial, onClose, onSaved }: Props) {
  const [form] = Form.useForm<Values>();
  const { message } = AntApp.useApp();
  const isEdit = Boolean(initial);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (initial) {
      form.setFieldsValue({ name: initial.name, remark: initial.remark, keys: initial.keys });
    } else {
      form.setFieldsValue({ keys: [{ id: uid('k'), name: '密钥 1', secret: '', enabled: true }] });
    }
  }, [open, initial, form]);

  const save = useMutation({
    mutationFn: (values: Values) => supplierApi.saveChannel(supplierId, {
      id: initial?.id || uid('c'),
      name: values.name,
      remark: values.remark || '',
      keys: values.keys || [],
      group_name: initial?.group_name ?? null,
      group_ratio: initial?.group_ratio ?? null,
      models: initial?.models ?? [],
      models_at: initial?.models_at ?? null,
      ratios_at: initial?.ratios_at ?? null,
    }),
    onSuccess: () => {
      message.success(isEdit ? '渠道已保存' : '渠道已添加');
      onSaved();
    },
  });

  const submit = async () => {
    const values = await form.validateFields();
    if (!values.keys?.some((key) => key.secret?.trim())) {
      message.warning('至少填写一个密钥');
      return;
    }
    save.mutate(values);
  };

  return (
    <Drawer title={isEdit ? `编辑渠道 · ${initial?.name}` : '新增渠道'} open={open} onClose={onClose}
      width={640} destroyOnClose
      extra={<Space>
        <Button onClick={onClose}>取消</Button>
        <Button type="primary" loading={save.isPending} onClick={submit}>保存</Button>
      </Space>}>
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="渠道名称" rules={[{ required: true, whitespace: true, message: '请输入渠道名称' }]}>
          <Input placeholder="如：默认分组 / 备用密钥" />
        </Form.Item>
        <div className="form-section-title">密钥</div>
        <Form.List name="keys">
          {(fields, { add, remove }) => (
            <div className="stack-list">
              {fields.map((field, index) => (
                <div className="key-row" key={field.key}>
                  <Form.Item name={[field.name, 'name']}>
                    <Input placeholder={`密钥 ${index + 1}`} aria-label="密钥名称" />
                  </Form.Item>
                  <Form.Item name={[field.name, 'secret']} rules={[{ required: true, whitespace: true, message: '填写密钥' }]}>
                    <Input.Password placeholder="sk-..." autoComplete="new-password" aria-label="密钥" />
                  </Form.Item>
                  <Form.Item name={[field.name, 'enabled']} valuePropName="checked">
                    <Switch checkedChildren="启用" unCheckedChildren="停用" />
                  </Form.Item>
                  <Button type="text" icon={<MinusCircleOutlined />} aria-label="删除密钥"
                    disabled={fields.length === 1} onClick={() => remove(field.name)} />
                </div>
              ))}
              <Button type="dashed" icon={<PlusOutlined />}
                onClick={() => add({ id: uid('k'), name: `密钥 ${fields.length + 1}`, secret: '', enabled: true })}>添加密钥</Button>
            </div>
          )}
        </Form.List>
        <Form.Item name="remark" label="备注" style={{ marginTop: 16 }}>
          <Input.TextArea rows={3} maxLength={500} showCount />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
