import { useMemo, useState } from 'react';
import {
  App as AntApp, Avatar, Button, Drawer, Form, Input, Popconfirm,
  Select, Space, Spin, Table, Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DeleteOutlined, EditOutlined, PlusOutlined, ReloadOutlined, UserOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppTime } from '@/utils/time';
import { organizationApi } from '@/api/organization';
import { type SaveUserBody, type UserDetail, type UserItem, userApi } from '@/api/users';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import StatusDot from '@/components/StatusDot';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';

export default function UsersPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [keyword, setKeyword] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<UserItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [form] = Form.useForm<SaveUserBody>();
  const selectedDeptIds = Form.useWatch('dept_ids', form) || [];
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const currentUser = useUserStore((state) => state.user);
  const hasPerm = useUserStore((state) => state.hasPerm);
  const { format } = useAppTime();

  const users = useQuery({
    queryKey: ['users', page, pageSize, keyword],
    queryFn: () => userApi.list({ page, page_size: pageSize, keyword }),
  });
  const departments = useQuery({ queryKey: ['dept-options'], queryFn: organizationApi.deptOptions });
  const positions = useQuery({ queryKey: ['positions'], queryFn: organizationApi.positions });

  const availablePositions = useMemo(() => (positions.data || []).filter((item) => (
    item.dept_id != null && selectedDeptIds.includes(item.dept_id)
  )), [positions.data, selectedDeptIds]);

  const save = useMutation<unknown, Error, SaveUserBody>({
    mutationFn: (body) => active ? userApi.update(active.id, body) : userApi.create(body),
    onSuccess: () => {
      message.success(active ? '用户与组织关系已更新' : '用户已创建');
      setOpen(false);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['user-options'] });
    },
  });
  const remove = useMutation({
    mutationFn: userApi.delete,
    onSuccess: () => {
      message.success('用户已删除');
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const openCreate = () => {
    setActive(null);
    form.resetFields();
    form.setFieldsValue({
      status: 1, dept_ids: [], position_ids: [], role_ids: [], real_name: '',
    });
    setOpen(true);
  };
  const openEdit = async (row: UserItem) => {
    setActive(row);
    setOpen(true);
    setDetailLoading(true);
    try {
      const detail: UserDetail = await userApi.get(row.id);
      form.setFieldsValue({
        real_name: detail.real_name, email: detail.email || undefined,
        phone: detail.phone || undefined, primary_dept_id: detail.primary_dept_id || undefined,
        status: detail.status, dept_ids: detail.dept_ids,
        position_ids: detail.position_ids, role_ids: [], password: undefined,
      });
    } finally { setDetailLoading(false); }
  };

  const changeDepartments = (deptIds: number[]) => {
    form.setFieldValue('dept_ids', deptIds);
    const primary = form.getFieldValue('primary_dept_id');
    if (!primary || !deptIds.includes(primary)) {
      form.setFieldValue('primary_dept_id', deptIds[0]);
    }
    const validPositionIds = (form.getFieldValue('position_ids') || []).filter((id: number) => {
      const position = positions.data?.find((item) => item.id === id);
      return position?.dept_id != null && deptIds.includes(position.dept_id);
    });
    form.setFieldValue('position_ids', validPositionIds);
  };

  const columns: ColumnsType<UserItem> = [
    { title: '用户', dataIndex: 'real_name', width: 210, render: (value, row) => (
      <div className="entity-cell"><Avatar className="entity-avatar" icon={<UserOutlined />} />
        <div className="entity-copy"><strong>{value || row.username}</strong><span>@{row.username}</span></div>
      </div>
    ) },
    { title: '联系方式', width: 220, render: (_, row) => (
      <div className="entity-copy"><strong>{row.email || '未设置邮箱'}</strong><span>{row.phone || '未设置手机'}</span></div>
    ) },
    { title: '主部门', dataIndex: 'primary_dept_name', width: 125, render: (value) => value || '未分配' },
    { title: '职位', dataIndex: 'role_names', width: 180, render: (value) => value || '未分配' },
    { title: '状态', dataIndex: 'status', width: 85, render: (value) => (
      <StatusDot tone={value === 1 ? 'success' : 'neutral'} label={value === 1 ? '启用' : '禁用'} />
    ) },
    { title: '创建时间', dataIndex: 'created_at', width: 150,
      render: (value) => format(value) },
    { title: '操作', width: 95, fixed: 'right', render: (_, row) => <Space size={0}>
      {hasPerm('user.write') && <Tooltip title="编辑组织与权限">
        <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} />
      </Tooltip>}
      {hasPerm('user.delete') && row.id !== currentUser?.user_id && row.username !== 's1hai001' && (
        <Popconfirm title="删除此用户？" onConfirm={() => remove.mutate(row.id)}>
          <Tooltip title="删除"><Button type="text" danger size="small" icon={<DeleteOutlined />} /></Tooltip>
        </Popconfirm>
      )}
    </Space> },
  ];

  return <>
    <PageHeader eyebrow="系统管理" title="用户管理"
      description="维护账号，并为用户分配主部门、多部门、部门职位和角色。"
      actions={hasPerm('user.write') && (
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新增用户</Button>
      )} />
    <TableShell toolbar={<>
      <div className="table-toolbar-left">
        <Input.Search allowClear placeholder="搜索用户名、姓名或联系方式" style={{ width: 280 }}
          onSearch={(value) => { setKeyword(value); setPage(1); }} />
      </div>
      <div className="table-toolbar-right">
        <span className="subtle-text">共 {users.data?.total || 0} 个用户</span>
        <Button icon={<ReloadOutlined />} onClick={() => users.refetch()}>刷新</Button>
      </div>
    </>}>
      <Table<UserItem> rowKey="id" size="middle" loading={users.isLoading}
        dataSource={users.data?.items || []} columns={columns} scroll={{ x: 1065 }}
        locale={{ emptyText: <DataEmpty title="暂无用户" description="创建后可配置组织与角色"
          action={hasPerm('user.write') ? <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新增用户</Button> : undefined} /> }}
        pagination={{ current: page, pageSize, total: users.data?.total || 0,
          showSizeChanger: true, showTotal: (total) => `共 ${total} 条`,
          onChange: (nextPage, size) => { setPage(nextPage); setPageSize(size); } }} />
    </TableShell>

    <Drawer title={active ? `编辑用户 · ${active.real_name || active.username}` : '新增用户'}
      width={560} open={open} onClose={() => setOpen(false)}
      extra={<Space><Button onClick={() => setOpen(false)}>取消</Button>
        <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>保存</Button></Space>}>
      <Spin spinning={detailLoading}>
        <Form form={form} layout="vertical" onFinish={(values) => save.mutate(values)}>
          {!active && <Form.Item name="username" label="用户名"
            rules={[{ required: true }, { min: 3, message: '用户名至少 3 位' }]}>
            <Input placeholder="字母、数字、下划线或点" />
          </Form.Item>}
          <Space.Compact block>
            <Form.Item name="real_name" label="真实姓名" style={{ flex: 1 }} rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="status" label="账号状态" style={{ width: 150, marginLeft: 8 }}>
              <Select disabled={active?.username === 's1hai001'}
                options={[{ value: 1, label: '启用' }, { value: 0, label: '禁用' }]} />
            </Form.Item>
          </Space.Compact>

          <Form.Item name="password" label={active ? '重置密码' : '初始密码'}
            extra={active ? '留空表示保持原密码' : undefined}
            rules={active ? [{ min: 6, message: '密码至少 6 位' }] : [{ required: true }, { min: 6 }]}>
            <Input.Password />
          </Form.Item>
          <Space.Compact block>
            <Form.Item name="email" label="邮箱" style={{ flex: 1 }} rules={[{ type: 'email' }]}>
              <Input />
            </Form.Item>
            <Form.Item name="phone" label="手机号" style={{ flex: 1, marginLeft: 8 }}>
              <Input />
            </Form.Item>
          </Space.Compact>
          <Form.Item name="dept_ids" label="所属部门" rules={[{ required: true, message: '至少选择一个部门' }]}
            extra="支持多部门；工单和项目权限将结合所属部门计算">
            <Select mode="multiple" showSearch optionFilterProp="label" onChange={changeDepartments}
              options={(departments.data || []).map((item) => ({ value: item.id, label: item.name }))} />
          </Form.Item>
          <Form.Item name="primary_dept_id" label="主部门" rules={[{ required: true, message: '请选择主部门' }]}>
            <Select options={(departments.data || []).filter((item) => selectedDeptIds.includes(item.id))
              .map((item) => ({ value: item.id, label: item.name }))} />
          </Form.Item>
          <Form.Item name="position_ids" label="部门职位"
            extra="菜单和数据范围都在「角色与权限」里按职位配置。一个人有多个职位时，菜单取并集，数据范围取最大的那个。">
            <Select mode="multiple" showSearch optionFilterProp="label"
              options={availablePositions.map((item) => ({
                value: item.id,
                label: item.dept_name ? `${item.name} · ${item.dept_name}` : item.name,
              }))} />
          </Form.Item>
          <div className="form-tip">保存后，职位上的菜单和数据范围会在用户下一次请求时生效。超级管理员固定拥有全部权限。</div>
        </Form>
      </Spin>
    </Drawer>
  </>;
}
