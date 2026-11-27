import { useEffect } from 'react';
import { Alert, App as AntApp, Form, Input, Modal, Radio } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type Channel, type OpsStatus, channelApi, opsStatusMap } from '@/api/channels';

const hints: Record<OpsStatus, string> = {
  draft: '尚未对业务开放，仅渠道管理可见。',
  trial: '小范围试用，观察稳定性。',
  online: '正式上线。',
  paused: '临时停止对外提供，可随时恢复上线。',
  offline: '长期下线，保留配置与日志。',
};

interface Props { channel: Channel | null; onClose: () => void; }

/** 设置渠道运营状态（需 ai_ops.manage） */
export default function OpsStatusModal({ channel, onClose }: Props) {
  const [form] = Form.useForm<{ ops_status: OpsStatus; note?: string }>();
  const status = Form.useWatch('ops_status', form);
  const { message } = AntApp.useApp();
  const qc = useQueryClient();
  useEffect(() => {
    if (channel) form.setFieldsValue({ ops_status: channel.ops_status, note: channel.ops_note || '' });
  }, [channel, form]);
  const save = useMutation({
    mutationFn: (v: { ops_status: OpsStatus; note?: string }) => channelApi.setOpsStatus(channel!.id, v.ops_status, v.note),
    onSuccess: () => {
      message.success('运营状态已更新');
      qc.invalidateQueries({ queryKey: ['channels'] });
      qc.invalidateQueries({ queryKey: ['ops-channels'] });
      qc.invalidateQueries({ queryKey: ['channel-maint-logs'] });
      onClose();
    },
  });
  const offline = channel && channel.status !== 1 && status === 'online';
  return (
    <Modal title={`运营状态 · ${channel?.name || ''}`} open={Boolean(channel)} onCancel={onClose}
      onOk={() => form.submit()} confirmLoading={save.isPending} okText="保存" destroyOnClose>
      <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
        <Form.Item name="ops_status" label="运营状态" rules={[{ required: true }]}>
          <Radio.Group optionType="button" buttonStyle="solid"
            options={Object.entries(opsStatusMap).map(([value, m]) => ({ value, label: m.label }))} />
        </Form.Item>
        {status && <Alert type="info" showIcon message={hints[status]} style={{ marginBottom: 12 }} />}
        {offline && <Alert type="warning" showIcon style={{ marginBottom: 12 }}
          message="该渠道当前技术状态不是“启用”。" />}
        <Form.Item name="note" label="运营说明" extra="例如适用场景、限额、注意事项">
          <Input.TextArea rows={3} maxLength={500} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}
