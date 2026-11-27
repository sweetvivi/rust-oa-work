import { useState } from 'react';
import { Alert, App as AntApp, Form, Input, Modal, Select } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import { organizationApi } from '@/api/organization';
import { type TicketDetailData, ticketApi } from '@/api/tickets';

interface Props { ticket: TicketDetailData; open: boolean; onClose: () => void; onDone: () => void; }
interface Values { dept_ids?: number[]; user_ids?: number[]; remark?: string; }

/** 邀请协助：可多部门、多人；已在工单中的不可重复选 */
export default function AssistModal({ ticket, open, onClose, onDone }: Props) {
  const [form] = Form.useForm<Values>();
  const { message } = AntApp.useApp();
  const [keyword, setKeyword] = useState('');
  const depts = useQuery({ queryKey: ['dept-options'], queryFn: organizationApi.deptOptions, enabled: open });
  const users = useQuery({ queryKey: ['ticket-user-options', keyword], queryFn: () => ticketApi.userOptions(keyword), enabled: open });
  const deptIn = new Set((ticket.assist_dept_ids || '').split(',').filter(Boolean).map(Number));
  if (ticket.target_dept_id) deptIn.add(ticket.target_dept_id);
  const userIn = new Set([ticket.submitter_id, ...ticket.participants.map((p) => p.user_id)]);

  const save = useMutation({
    mutationFn: (v: Values) => ticketApi.invite(ticket.id, { dept_ids: v.dept_ids || [], user_ids: v.user_ids || [], remark: v.remark }),
    onSuccess: (r) => { message.success(`已邀请 ${r.added} 个部门/人员协助`); form.resetFields(); onDone(); onClose(); },
  });

  return (
    <Modal title="邀请协助" open={open} onCancel={onClose} onOk={() => form.submit()}
      confirmLoading={save.isPending} okText="发送邀请" destroyOnClose>
      <Alert type="info" showIcon style={{ marginBottom: 16 }}
        message="被邀请的部门成员可以查看并参与处理；被邀请的人会出现在参与人名单中，开始处理后计为参与。" />
      <Form form={form} layout="vertical" onFinish={(v) => {
        if (!v.dept_ids?.length && !v.user_ids?.length) { message.warning('请至少选择一个部门或人员'); return; }
        save.mutate(v);
      }}>
        <Form.Item name="dept_ids" label="协助部门">
          <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="选择部门" loading={depts.isLoading}
            options={(depts.data || []).map((d) => ({ value: d.id, label: deptIn.has(d.id) ? `${d.name}（已参与）` : d.name, disabled: deptIn.has(d.id) }))} />
        </Form.Item>
        <Form.Item name="user_ids" label="协助人员">
          <Select mode="multiple" allowClear showSearch filterOption={false} onSearch={setKeyword}
            placeholder="输入姓名搜索" loading={users.isFetching}
            options={(users.data || []).map((u) => ({
              value: u.id, disabled: userIn.has(u.id),
              label: `${u.name}${u.dept_name ? ` · ${u.dept_name}` : ''}${userIn.has(u.id) ? '（已在工单中）' : ''}`,
            }))} />
        </Form.Item>
        <Form.Item name="remark" label="协助说明">
          <Input.TextArea rows={3} maxLength={500} showCount placeholder="需要对方配合什么" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
