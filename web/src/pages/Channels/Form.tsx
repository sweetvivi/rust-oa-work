import { useEffect, useState } from 'react';
import {
  Alert, App as AntApp, Button, Col, Drawer, Form, Input, InputNumber, Row, Select, Space, Steps,
} from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import { userApi } from '@/api/users';
import { supplierApi } from '@/api/suppliers';
import { Channel, channelApi, CreateChannelBody } from '@/api/channels';
import ModelEditor, { type ModelRow, newRow, toModelInputs } from './ModelEditor';

interface Props {
  open: boolean;
  initial: Channel | null;
  /** 从供应商详情进入时预选供应商 */
  defaultSupplierId?: number;
  onClose: () => void;
  onSuccess: (result: { id: number; created: boolean; models: number }) => void;
}

type FormValues = Omit<CreateChannelBody, 'api_key' | 'models' | 'model_rows'> & { api_key?: string };

const TYPE_OPTS = [
  { label: 'OpenAI 兼容', value: 'openai' }, { label: 'Anthropic', value: 'anthropic' },
  { label: 'Gemini', value: 'gemini' }, { label: 'Azure OpenAI', value: 'azure' }, { label: '自定义', value: 'custom' },
];
const CATEGORY_OPTS = [
  { label: '代理', value: 'proxy' }, { label: '官方', value: 'official' },
  { label: '自建', value: 'self_built' }, { label: '测试', value: 'test' },
];

export default function ChannelForm({ open, initial, defaultSupplierId, onClose, onSuccess }: Props) {
  const [form] = Form.useForm<FormValues>();
  const { message } = AntApp.useApp();
  const [step, setStep] = useState(0);
  const [rows, setRows] = useState<ModelRow[]>([]);
  const isEdit = Boolean(initial);
  const rate = Form.useWatch('rate_multiplier', form) ?? 1;
  const baseUrl = Form.useWatch('base_url', form);
  const apiKey = Form.useWatch('api_key', form);
  const type = Form.useWatch('type', form);

  const users = useQuery({ queryKey: ['user-options'], queryFn: () => userApi.list({ page: 1, page_size: 100 }), enabled: open });
  const suppliers = useQuery({ queryKey: ['supplier-options'], queryFn: supplierApi.options, enabled: open });
  const models = useQuery({
    queryKey: ['channel-models', initial?.id], queryFn: () => channelApi.models(initial!.id), enabled: open && isEdit,
  });

  useEffect(() => {
    if (!open) return;
    setStep(0);
    if (initial) {
      form.setFieldsValue({
        supplier_id: initial.supplier_id ?? undefined, name: initial.name, type: initial.type,
        category: initial.category, base_url: initial.base_url, group_tag: initial.group_tag,
        priority: initial.priority, weight: initial.weight, rate_multiplier: initial.rate_multiplier,
        test_model: initial.test_model ?? undefined, owner_user_id: initial.owner_user_id ?? undefined,
        remark: initial.remark ?? undefined, api_key: '',
      });
      setRows([]);
    } else {
      form.resetFields();
      form.setFieldsValue({
        supplier_id: defaultSupplierId, type: 'openai', category: 'proxy', group_tag: 'default',
        rate_multiplier: 1, priority: 0, weight: 0,
      });
      setRows([]);
    }
  }, [open, initial, defaultSupplierId, form]);

  // 编辑时载入已有模型
  useEffect(() => {
    if (open && isEdit && models.data) {
      setRows(models.data.map((m) => newRow(m.model_name, {
        upstream_model: m.upstream_model || '', model_ratio: m.model_ratio,
        completion_ratio: m.completion_ratio, status: m.status, remark: m.remark,
      })));
    }
  }, [open, isEdit, models.data]);

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const model_rows = toModelInputs(rows);
      const body: CreateChannelBody = { ...values, api_key: values.api_key || '', model_rows };
      if (isEdit) { await channelApi.update(initial!.id, body); return initial!.id; }
      return (await channelApi.create(body)).id;
    },
    onSuccess: (id) => {
      message.success(isEdit ? '渠道已保存' : '渠道已创建');
      onSuccess({ id, created: !isEdit, models: toModelInputs(rows).length });
    },
  });

  const submit = async () => {
    try {
      await form.validateFields();
    } catch (err) {
      // 跳到第一个出错字段所在的步骤
      const first = (err as { errorFields?: Array<{ name: string[] }> }).errorFields?.[0]?.name?.[0];
      setStep(stepFields.findIndex((fields) => fields.includes(first as keyof FormValues)) === 1 ? 1 : 0);
      return;
    }
    const names = rows.map((r) => r.model_name.trim()).filter(Boolean);
    if (rows.some((r) => !r.model_name.trim())) {
      setStep(2); message.warning('存在未填写名称的模型行，请填写或删除'); return;
    }
    if (new Set(names).size !== names.length) {
      setStep(2); message.warning('存在重复的模型名，请检查'); return;
    }
    form.submit();
  };

  const modelOptions = rows.filter((r) => r.model_name.trim() && r.status === 1)
    .map((r) => ({ value: r.model_name.trim(), label: r.model_name.trim() }));
  const canFetch = Boolean(baseUrl && (apiKey || isEdit));

  const basic = <>
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item name="supplier_id" label="所属供应商" rules={[{ required: true, message: '请选择供应商' }]}>
          <Select showSearch optionFilterProp="label" placeholder="选择供应商" loading={suppliers.isLoading}
            options={(suppliers.data || []).map((s) => ({ value: s.id, label: s.name }))} />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="name" label="渠道名称" rules={[{ required: true, whitespace: true, message: '请输入渠道名称' }]}>
          <Input placeholder="如：主力线路 / 备用线路-香港" />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="type" label="接口类型" rules={[{ required: true }]}><Select options={TYPE_OPTS} /></Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item name="category" label="分类" rules={[{ required: true }]}><Select options={CATEGORY_OPTS} /></Form.Item>
      </Col>
      <Col span={24}>
        <Form.Item name="base_url" label="Base URL" extra="不含 /v1，例如 https://api.openai.com"
          rules={[{ required: true, message: '请输入 Base URL' }, { pattern: /^https?:\/\//, message: '需以 http:// 或 https:// 开头' }]}>
          <Input placeholder="https://api.example.com" />
        </Form.Item>
      </Col>
      <Col span={24}>
        <Form.Item name="api_key" label={isEdit ? 'API Key（留空表示不更换）' : 'API Key'}
          rules={isEdit ? [] : [{ required: true, message: '请输入 API Key' }]}>
          <Input.Password placeholder="服务端 AES-GCM 加密存储，不会回显" autoComplete="new-password" />
        </Form.Item>
      </Col>
    </Row>
  </>;

  const billing = <>
    <Alert type="info" showIcon style={{ marginBottom: 16 }}
      message="渠道倍率作用于该渠道下的所有模型，实际倍率 = 渠道倍率 × 模型倍率。" />
    <Row gutter={12}>
      <Col span={8}>
        <Form.Item name="rate_multiplier" label="渠道倍率" extra="作用于渠道内全部模型"
          rules={[{ required: true }]}>
          <InputNumber min={0} max={1000} step={0.1} precision={4} addonAfter="×" style={{ width: '100%' }} />
        </Form.Item>
      </Col>
      <Col span={8}><Form.Item name="priority" label="优先级" extra="越大越优先"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
      <Col span={8}><Form.Item name="weight" label="权重" extra="同优先级内分流"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
      <Col span={12}><Form.Item name="group_tag" label="渠道分组"><Input placeholder="default" /></Form.Item></Col>
      <Col span={12}>
        <Form.Item name="owner_user_id" label="技术维护人" extra="负责渠道可用性，接收运营状态通知">
          <Select allowClear showSearch optionFilterProp="label" placeholder="选择维护人"
            options={(users.data?.items || []).map((u) => ({ value: u.id, label: u.real_name || u.username }))} />
        </Form.Item>
      </Col>
      <Col span={24}><Form.Item name="remark" label="备注"><Input.TextArea rows={2} maxLength={500} /></Form.Item></Col>
    </Row>
  </>;

  const stepFields: Array<Array<keyof FormValues>> = [
    ['supplier_id', 'name', 'type', 'category', 'base_url', 'api_key'],
    ['rate_multiplier', 'priority', 'weight'],
    [],
  ];
  const next = async () => {
    try { await form.validateFields(stepFields[step] as string[]); setStep(step + 1); } catch { /* 表单已标红 */ }
  };
  const isLast = step === 2;

  const modelsTab = <>
    <Alert type="info" showIcon style={{ marginBottom: 12 }}
      message={`实际倍率 = 渠道倍率（${rate}×）× 模型倍率。上游模型留空表示与调用名相同。`} />
    <ModelEditor value={rows} onChange={setRows} channelRate={Number(rate) || 0} canFetch={canFetch}
      fetchParams={() => ({
        channel_id: initial?.id, type, base_url: baseUrl, api_key: apiKey || undefined,
      })} />
    <Form.Item name="test_model" label="测试模型" style={{ marginTop: 16, maxWidth: 360 }}
      extra="渠道探测默认使用的模型；留空时使用第一个启用的模型">
      <Select allowClear showSearch placeholder="从已配置模型中选择" options={modelOptions} />
    </Form.Item>
  </>;

  const saveButton = <Button type="primary" loading={save.isPending} disabled={isEdit && models.isFetching}
    onClick={submit}>{isEdit ? '保存' : '创建渠道'}</Button>;
  return (
    <Drawer title={isEdit ? `编辑渠道 · ${initial?.name}` : '新增渠道'} open={open} onClose={onClose}
      width={960} destroyOnClose
      extra={<Space><Button onClick={onClose}>取消</Button>{isEdit && saveButton}</Space>}
      footer={<div className="wizard-footer">
        <Button disabled={step === 0} onClick={() => setStep(step - 1)}>上一步</Button>
        <Space>
          {!isLast && <Button type="primary" onClick={next}>下一步：{['计费与调度', '模型配置'][step]}</Button>}
          {isLast && !isEdit && saveButton}
        </Space>
      </div>}>
      {/* 编辑时可直接点步骤跳转；新增时按顺序填写 */}
      <Steps className="wizard-steps" size="small" current={step}
        onChange={isEdit ? setStep : undefined}
        items={[
          { title: '连接信息', description: '供应商、地址、密钥' },
          { title: '计费与调度', description: '渠道倍率、优先级' },
          { title: `模型配置（${rows.length}）`, description: '添加模型、模型倍率' },
        ]} />
      <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)} preserve>
        <div hidden={step !== 0}>{basic}</div>
        <div hidden={step !== 1}>{billing}</div>
        <div hidden={step !== 2}>{modelsTab}</div>
      </Form>
    </Drawer>
  );
}
