import { useState } from 'react';
import {
  Avatar, Button, DatePicker, Drawer, Form, Input, Popconfirm,
  Select, Space, Table, Tag, Tooltip, App as AntApp,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Customer, customerApi, SaveCustomerBody } from '@/api/customers';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import StatusDot from '@/components/StatusDot';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';

const statusMeta: Record<string, { label: string; tone: 'info' | 'warning' | 'success' | 'danger' }> = {
  potential: { label: '潜在客户', tone: 'info' },
  following: { label: '跟进中', tone: 'warning' },
  signed: { label: '已签约', tone: 'success' },
  lost: { label: '已流失', tone: 'danger' },
};
const levelColors: Record<string, string> = { A: 'red', B: 'orange', C: 'blue', D: 'default' };

export default function CustomersPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>();
  const [level, setLevel] = useState<string>();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form] = Form.useForm();
  const qc = useQueryClient();
  const { message } = AntApp.useApp();
  const hasPerm = useUserStore((s) => s.hasPerm);

  const query = useQuery({
    queryKey: ['customers', page, pageSize, keyword, status, level],
    queryFn: () => customerApi.list({ page, page_size: pageSize, keyword, status, level }),
  });
  const save = useMutation<unknown, Error, SaveCustomerBody>({
    mutationFn: (body: SaveCustomerBody) => editing
      ? customerApi.update(editing.id, body) : customerApi.create(body),
    onSuccess: () => {
      message.success(editing ? '客户信息已更新' : '客户已创建');
      setOpen(false); qc.invalidateQueries({ queryKey: ['customers'] });
    },
  });
  const remove = useMutation({
    mutationFn: customerApi.delete,
    onSuccess: () => { message.success('客户已删除'); qc.invalidateQueries({ queryKey: ['customers'] }); },
  });

  const showForm = (customer?: Customer) => {
    setEditing(customer || null);
    form.resetFields();
    if (customer) {
      form.setFieldsValue({
        ...customer,
        next_follow_at: customer.next_follow_at ? dayjs(customer.next_follow_at) : undefined,
      });
    } else {
      form.setFieldsValue({ level: 'C', status: 'following' });
    }
    setOpen(true);
  };
  const submit = (values: any) => save.mutate({
    ...values,
    next_follow_at: values.next_follow_at?.format('YYYY-MM-DD HH:mm:ss'),
  });

  const columns: ColumnsType<Customer> = [
    { title: '客户', dataIndex: 'name', width: 215, render: (value, row) => (
      <div className="entity-cell">
        <Avatar className="entity-avatar" shape="square">{String(value).slice(0, 1)}</Avatar>
        <div className="entity-copy"><strong>{value}</strong><span>{row.code}</span></div>
      </div>
    ) },
    { title: '级别', dataIndex: 'level', width: 76, render: (value) => <Tag color={levelColors[value]}>{value} 级</Tag> },
    { title: '状态', dataIndex: 'status', width: 110, render: (value) => {
      const meta = statusMeta[value] || { label: '其他状态', tone: 'info' as const };
      return <StatusDot label={meta.label} tone={meta.tone} />;
    } },

    { title: '行业 / 地区', width: 165, render: (_, row) => (
      <div className="entity-copy"><strong>{row.industry || '未设置行业'}</strong><span>{row.region || '未设置地区'}</span></div>
    ) },
    { title: '负责人', dataIndex: 'owner_name', width: 110, render: (value) => value || '—' },
    { title: '归属部门', dataIndex: 'dept_name', width: 115, render: (value) => value || '—' },
    { title: '下次跟进', dataIndex: 'next_follow_at', width: 155, render: (value) => value ? dayjs(value).format('YYYY-MM-DD HH:mm') : '—' },
    { title: '操作', key: 'actions', width: 110, fixed: 'right', render: (_, row) => (
      <Space size={2}>
        {hasPerm('customer.write') && <Tooltip title="编辑"><Button type="text" size="small" icon={<EditOutlined />} onClick={() => showForm(row)} /></Tooltip>}
        {hasPerm('customer.delete') && <Popconfirm title="删除此客户？" description="删除后无法恢复" onConfirm={() => remove.mutate(row.id)}>
          <Tooltip title="删除"><Button type="text" danger size="small" icon={<DeleteOutlined />} /></Tooltip>
        </Popconfirm>}
      </Space>
    ) },
  ];

  return (
    <>
      <PageHeader
        eyebrow="业务管理"
        title="客户管理"
        description="统一维护客户档案、归属负责人和后续跟进计划。"
        actions={hasPerm('customer.write') && <Button type="primary" icon={<PlusOutlined />} onClick={() => showForm()}>新增客户</Button>}
      />
      <TableShell toolbar={<>
        <div className="table-toolbar-left">
          <Input.Search allowClear placeholder="搜索客户名称、编号或行业" style={{ width: 260 }} onSearch={(v) => { setKeyword(v); setPage(1); }} />
          <Select allowClear placeholder="客户状态" style={{ width: 130 }} value={status} onChange={(v) => { setStatus(v); setPage(1); }}
            options={Object.entries(statusMeta).map(([value, meta]) => ({ value, label: meta.label }))} />
          <Select allowClear placeholder="客户级别" style={{ width: 120 }} value={level} onChange={(v) => { setLevel(v); setPage(1); }}
            options={['A','B','C','D'].map((value) => ({ value, label: `${value} 级` }))} />
        </div>
        <div className="table-toolbar-right">
          <span className="subtle-text">共 {query.data?.total || 0} 个客户</span>
          <Button icon={<ReloadOutlined />} onClick={() => query.refetch()}>刷新</Button>
        </div>
      </>}>

        <Table<Customer>
          rowKey="id" size="middle" loading={query.isLoading}
          dataSource={query.data?.items || []} columns={columns}
          scroll={{ x: 1056 }}
          locale={{ emptyText: <DataEmpty title="暂无客户" description="新增第一位客户后，档案会显示在这里" action={hasPerm('customer.write') ? <Button type="primary" onClick={() => showForm()}>新增客户</Button> : undefined} /> }}
          pagination={{ current: page, pageSize, total: query.data?.total || 0, showSizeChanger: true,
            showTotal: (total) => `共 ${total} 条`, onChange: (p, size) => { setPage(p); setPageSize(size); } }}
        />
      </TableShell>

      <Drawer title={editing ? '编辑客户' : '新增客户'} width={520} open={open} onClose={() => setOpen(false)}
        extra={<Space><Button onClick={() => setOpen(false)}>取消</Button><Button type="primary" loading={save.isPending} onClick={() => form.submit()}>保存</Button></Space>}>
        <Form form={form} layout="vertical" onFinish={submit}>
          <Form.Item name="name" label="客户名称" rules={[{ required: true, message: '请输入客户名称' }]}><Input placeholder="公司或组织名称" /></Form.Item>
          <Space.Compact block>
            <Form.Item name="level" label="客户级别" style={{ flex: 1 }}><Select options={['A','B','C','D'].map(v => ({ value: v, label: `${v} 级` }))} /></Form.Item>
            <Form.Item name="status" label="客户状态" style={{ flex: 1, marginLeft: 8 }}><Select options={Object.entries(statusMeta).map(([value, meta]) => ({ value, label: meta.label }))} /></Form.Item>
          </Space.Compact>
          <Space.Compact block>
            <Form.Item name="industry" label="所属行业" style={{ flex: 1 }}><Input placeholder="例如：软件服务" /></Form.Item>
            <Form.Item name="region" label="所在地区" style={{ flex: 1, marginLeft: 8 }}><Input placeholder="例如：上海" /></Form.Item>
          </Space.Compact>
          <Form.Item name="source" label="客户来源"><Input placeholder="转介绍、官网、活动等" /></Form.Item>
          <Form.Item name="next_follow_at" label="下次跟进时间"><DatePicker showTime style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="remark" label="备注"><Input.TextArea rows={4} maxLength={1000} showCount /></Form.Item>
        </Form>
      </Drawer>
    </>
  );
}
