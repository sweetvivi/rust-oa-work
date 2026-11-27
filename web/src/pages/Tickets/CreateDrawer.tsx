import { useEffect, useMemo, useState } from 'react';
import { App as AntApp, Button, Collapse, Drawer, Form, Input, Radio, Select, Space, Typography } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import { organizationApi } from '@/api/organization';
import { type CreateTicketBody, priorityMap, ticketApi } from '@/api/tickets';
import { useUserStore } from '@/store/user';

interface Props { open: boolean; onClose: () => void; onCreated: (id: number) => void; }

/** 发起工单：发起部门自动取主部门，只需选择发给哪个部门 */
export default function CreateDrawer({ open, onClose, onCreated }: Props) {
  const [form] = Form.useForm<CreateTicketBody>();
  const { message } = AntApp.useApp();
  const user = useUserStore((s) => s.user);
  const [switchDept, setSwitchDept] = useState(false);
  const targetDeptId = Form.useWatch('target_dept_id', form);
  const submitDeptId = Form.useWatch('submit_dept_id', form);
  const priority = Form.useWatch('priority', form) || 'P2';
  const depts = useQuery({ queryKey: ['dept-options'], queryFn: organizationApi.deptOptions, enabled: open });
  const categories = useQuery({ queryKey: ['ticket-categories'], queryFn: ticketApi.categories, enabled: open });

  const deptName = useMemo(() => new Map((depts.data || []).map((d) => [d.id, d.name])), [depts.data]);
  const myDepts = (depts.data || []).filter((d) => user?.dept_ids.includes(d.id));
  const defaultDept = user?.primary_dept_id || user?.dept_ids[0];

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue({ priority: 'P2', submit_dept_id: defaultDept });
    setSwitchDept(false);
  }, [open, form, defaultDept]);

  const create = useMutation({
    mutationFn: ticketApi.create,
    onSuccess: (r) => { message.success('工单已发起，处理部门会收到通知'); onCreated(r.id); },
  });

  return (
    <Drawer title="发起工单" width={560} open={open} onClose={onClose} destroyOnClose
      extra={<Space><Button onClick={onClose}>取消</Button>
        <Button type="primary" loading={create.isPending} disabled={!defaultDept} onClick={() => form.submit()}>发起</Button></Space>}>
      <Form form={form} layout="vertical" onFinish={(v) => create.mutate(v)}>
        <div className="ticket-origin">
          {defaultDept ? <>
            <span>以</span><strong>{deptName.get(submitDeptId!) || '—'}</strong><span>名义发起</span>
            {myDepts.length > 1 && !switchDept && <Button type="link" size="small" onClick={() => setSwitchDept(true)}>切换部门</Button>}
          </> : <Typography.Text type="danger">你还没有所属部门，请联系管理员在用户管理中分配部门</Typography.Text>}
        </div>
        <Form.Item name="submit_dept_id" hidden={!switchDept} label="发起部门">
          <Select options={myDepts.map((d) => ({ value: d.id, label: d.name }))} />
        </Form.Item>
        <Form.Item name="target_dept_id" label="发给哪个部门" rules={[{ required: true, message: '请选择处理部门' }]}>
          <Select showSearch optionFilterProp="label" placeholder="选择处理部门" loading={depts.isLoading}
            options={(depts.data || []).map((d) => ({ value: d.id, label: d.name }))}
            onChange={(v) => form.setFieldValue('assist_dept_ids',
              ((form.getFieldValue('assist_dept_ids') as number[]) || []).filter((d) => d !== v))} />
        </Form.Item>
        <Form.Item name="title" label="问题标题" rules={[{ required: true, whitespace: true, message: '请输入标题' }, { max: 120 }]}>
          <Input placeholder="一句话说明遇到了什么问题" />
        </Form.Item>
        <Form.Item name="priority" label="紧急程度" extra={`期望在 ${priorityMap[priority]?.sla} 内处理`}>
          <Radio.Group optionType="button" buttonStyle="solid"
            options={Object.entries(priorityMap).map(([value, m]) => ({ value, label: m.label }))} />
        </Form.Item>
        <Form.Item name="description" label="问题描述">
          <Input.TextArea rows={6} maxLength={5000} showCount placeholder="现象、影响范围、期望结果" />
        </Form.Item>
        <Collapse ghost size="small" items={[{ key: 'more', label: '更多选项（分类、协助部门）', children: <>
          <Form.Item name="category_id" label="问题分类">
            <Select allowClear options={(categories.data || []).map((c) => ({ value: c.id, label: c.name }))} />
          </Form.Item>
          <Form.Item name="assist_dept_ids" label="协助部门" extra="可多选，协助部门成员也能参与处理">
            <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="需要配合的部门"
              options={(depts.data || []).filter((d) => d.id !== targetDeptId).map((d) => ({ value: d.id, label: d.name }))} />
          </Form.Item>
        </> }]} />
      </Form>
    </Drawer>
  );
}
