import { useEffect } from 'react';
import { Alert, App as AntApp, Form, Modal, Select } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type OpsAccess, opsApi } from '@/api/channels';
import { organizationApi } from '@/api/organization';

/** 配置哪些部门 / 职位可以查看平台运营 */
export default function AccessModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm<OpsAccess>();
  const { message } = AntApp.useApp();
  const qc = useQueryClient();
  const access = useQuery({ queryKey: ['ops-access'], queryFn: opsApi.access, enabled: open });
  const depts = useQuery({ queryKey: ['dept-options'], queryFn: organizationApi.deptOptions, enabled: open });
  const positions = useQuery({ queryKey: ['positions'], queryFn: organizationApi.positions, enabled: open });
  useEffect(() => { if (access.data) form.setFieldsValue(access.data); }, [access.data, form]);
  const save = useMutation({
    mutationFn: (v: OpsAccess) => opsApi.saveAccess({ dept_ids: v.dept_ids || [], position_ids: v.position_ids || [] }),
    onSuccess: () => {
      message.success('平台运营可见范围已保存');
      qc.invalidateQueries({ queryKey: ['ops-access'] });
      qc.invalidateQueries({ queryKey: ['ops-me'] });
      onClose();
    },
  });
  return (
    <Modal title="平台运营可见范围" open={open} onCancel={onClose} onOk={() => form.submit()}
      confirmLoading={save.isPending} okText="保存" width={560}>
      <Alert type="info" showIcon style={{ marginBottom: 16 }}
        message="满足任一条件即可查看：属于所选部门，或担任所选职位。拥有“平台运营查看/管理”权限的角色始终可见。" />
      <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v)}>
        <Form.Item name="dept_ids" label="授权部门">
          <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="选择部门"
            loading={depts.isLoading}
            options={(depts.data || []).map((d) => ({ value: d.id, label: d.name }))} />
        </Form.Item>
        <Form.Item name="position_ids" label="授权职位">
          <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="选择职位"
            loading={positions.isLoading}
            options={(positions.data || []).map((p) => ({
              value: p.id, label: p.dept_name ? `${p.name}（${p.dept_name}）` : p.name,
            }))} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
