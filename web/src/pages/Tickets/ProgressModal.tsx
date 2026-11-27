import { App as AntApp, Form, Input, Modal, Space, Tag, Tooltip } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { type ProgressBody, ticketApi } from '@/api/tickets';
import { progressColors, progressIcons, progressPresets } from './progressIcons';

interface Props { ticketId: number; open: boolean; onClose: () => void; onDone: () => void; }

/** 自定义进度：状态名、进度内容、图标与颜色 */
export default function ProgressModal({ ticketId, open, onClose, onDone }: Props) {
  const [form] = Form.useForm<ProgressBody>();
  const icon = Form.useWatch('icon', form) || 'flag';
  const color = Form.useWatch('color', form) || 'blue';
  const label = Form.useWatch('label', form);
  const { message } = AntApp.useApp();
  const save = useMutation({
    mutationFn: (v: ProgressBody) => ticketApi.addProgress(ticketId, v),
    onSuccess: () => { message.success('进度已记录'); form.resetFields(); onDone(); onClose(); },
  });
  const pick = (name: 'icon' | 'color', value: string) => form.setFieldValue(name, value);

  return (
    <Modal title="添加处理进度" open={open} onCancel={onClose} onOk={() => form.submit()}
      confirmLoading={save.isPending} okText="记录进度" width={560} destroyOnClose>
      <Form form={form} layout="vertical" initialValues={{ icon: 'flag', color: 'blue' }}
        onFinish={(v) => save.mutate(v)}>
        <div className="progress-presets">
          {progressPresets.map((p) => (
            <Tag key={p.label} className="clickable-tag" color={p.color === 'gray' ? 'default' : p.color}
              icon={progressIcons[p.icon].icon}
              onClick={() => form.setFieldsValue({ label: p.label, icon: p.icon, color: p.color })}>{p.label}</Tag>
          ))}
        </div>
        <Form.Item name="label" label="进度状态" extra="自定义状态名，如：排查中、等待厂商回复"
          rules={[{ required: true, whitespace: true, message: '请输入进度状态' }, { max: 20, message: '最多 20 字' }]}>
          <Input placeholder="自定义状态名" maxLength={20} showCount />
        </Form.Item>
        <Form.Item name="content" label="进度内容" rules={[{ max: 2000 }]}>
          <Input.TextArea rows={4} maxLength={2000} showCount placeholder="说明本次处理了什么、下一步计划、需要谁配合" />
        </Form.Item>
        <Form.Item name="icon" label="图标" hidden><Input /></Form.Item>
        <Form.Item name="color" label="颜色" hidden><Input /></Form.Item>
        <div className="progress-picker">
          <span>图标</span>
          <Space wrap size={6}>{Object.entries(progressIcons).map(([key, meta]) => (
            <Tooltip key={key} title={meta.label}>
              <button type="button" aria-label={meta.label} aria-pressed={icon === key}
                className={icon === key ? 'icon-choice active' : 'icon-choice'}
                style={icon === key ? { color: progressColors[color], borderColor: progressColors[color] } : undefined}
                onClick={() => pick('icon', key)}>{meta.icon}</button>
            </Tooltip>))}</Space>
        </div>
        <div className="progress-picker">
          <span>颜色</span>
          <Space wrap size={6}>{Object.entries(progressColors).map(([key, hex]) => (
            <button key={key} type="button" aria-label={key} aria-pressed={color === key}
              className={color === key ? 'color-choice active' : 'color-choice'}
              style={{ background: hex }} onClick={() => pick('color', key)} />))}</Space>
        </div>
        <div className="progress-preview">
          <span>预览</span>
          <Tag color={color === 'gray' ? 'default' : color} icon={progressIcons[icon]?.icon}>{label || '进度状态'}</Tag>
        </div>
      </Form>
    </Modal>
  );
}
