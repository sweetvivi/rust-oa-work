import { useMemo, useState } from 'react';
import {
  App as AntApp, Button, Card, Drawer, Form, Input,
  InputNumber, Popconfirm, Select, Space, Table, Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ApartmentOutlined, DeleteOutlined, EditOutlined, IdcardOutlined, PlusOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  type Dept, organizationApi, type Position,
  type SaveDept, type SavePosition,
} from '@/api/organization';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import StatusDot from '@/components/StatusDot';
import { useUserStore } from '@/store/user';

type EditorKind = 'dept' | 'position';
type OrganizationForm = SaveDept & SavePosition;

interface OrgNode {
  key: string;
  kind: EditorKind;
  id: number;
  name: string;
  code: string;
  sort: number;
  status: number;
  leaderName: string | null;
  children?: OrgNode[];
  raw: Dept | Position;
}

function buildTree(departments: Dept[], positions: Position[]): OrgNode[] {
  const nodes = new Map<number, OrgNode>();
  departments.forEach((department) => {
    nodes.set(department.id, {
      key: `dept-${department.id}`,
      kind: 'dept',
      id: department.id,
      name: department.name,
      code: department.code,
      sort: department.sort,
      status: department.status,
      leaderName: department.leader_name,
      children: [],
      raw: department,
    });
  });
  const roots: OrgNode[] = [];
  nodes.forEach((node) => {
    const parent = nodes.get((node.raw as Dept).parent_id);
    if (parent) parent.children?.push(node);
    else roots.push(node);
  });
  const loose: OrgNode[] = [];
  positions.forEach((position) => {
    const node: OrgNode = {
      key: `pos-${position.id}`,
      kind: 'position',
      id: position.id,
      name: position.name,
      code: position.code,
      sort: position.sort,
      status: position.status,
      leaderName: null,
      raw: position,
    };
    const parent = position.dept_id ? nodes.get(position.dept_id) : undefined;
    if (parent) parent.children?.push(node);
    else loose.push(node);
  });
  const sortNodes = (list: OrgNode[]) => {
    list.sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === 'position' ? -1 : 1;
      return left.sort - right.sort || left.id - right.id;
    });
    list.forEach((node) => {
      if (node.children?.length) sortNodes(node.children);
      else delete node.children;
    });
  };
  sortNodes(roots);
  loose.sort((left, right) => left.sort - right.sort || left.id - right.id);
  return loose.length ? [...roots, ...loose] : roots;
}

function parentKeys(nodes: OrgNode[], keys: string[] = []): string[] {
  nodes.forEach((node) => {
    if (node.children?.length) {
      keys.push(node.key);
      parentKeys(node.children, keys);
    }
  });
  return keys;
}

export default function OrganizationPage() {
  const [kind, setKind] = useState<EditorKind>('dept');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<Dept | Position | null>(null);
  const [form] = Form.useForm<OrganizationForm>();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { message } = AntApp.useApp();
  const hasPerm = useUserStore((state) => state.hasPerm);

  const departments = useQuery({ queryKey: ['depts'], queryFn: organizationApi.depts });
  const positions = useQuery({ queryKey: ['positions'], queryFn: organizationApi.positions });
  const tree = useMemo(
    () => buildTree(departments.data || [], positions.data || []),
    [departments.data, positions.data],
  );
  const expandedKeys = useMemo(() => parentKeys(tree), [tree]);
  const refresh = (target: EditorKind) => {
    queryClient.invalidateQueries({ queryKey: [target === 'dept' ? 'depts' : 'positions'] });
    queryClient.invalidateQueries({ queryKey: ['dept-options'] });
    if (target === 'position') queryClient.invalidateQueries({ queryKey: ['roles'] });
  };

  const save = useMutation<unknown, Error, OrganizationForm>({
    mutationFn: (values) => {
      if (kind === 'dept') {
        return active
          ? organizationApi.updateDept(active.id, values)
          : organizationApi.createDept(values);
      }
      return active
        ? organizationApi.updatePosition(active.id, values)
        : organizationApi.createPosition(values);
    },
    onSuccess: () => {
      // 新建职位时后台会同步生成一个同名角色，但权限点是空的；
      // 这里直接把下一步告诉他，否则新职位分配下去后账号登录会是空菜单。
      if (kind === 'position' && !active) {
        message.success('职位已创建，还需到「角色与权限」为该职位勾选功能权限');
      } else {
        message.success(kind === 'dept' ? '部门已保存' : '部门职位已保存');
      }
      setOpen(false);
      refresh(kind);
    },
  });
  const removeDept = useMutation({
    mutationFn: organizationApi.deleteDept,
    onSuccess: () => {
      message.success('部门已删除');
      refresh('dept');
    },
  });
  const removePosition = useMutation({
    mutationFn: organizationApi.deletePosition,
    onSuccess: () => {
      message.success('职位已删除');
      refresh('position');
    },
  });

  const openEditor = (editorKind: EditorKind, row?: Dept | Position, presetDeptId?: number) => {
    setKind(editorKind);
    setActive(row || null);
    form.resetFields();
    if (row && editorKind === 'dept') {
      const department = row as Dept;
      form.setFieldsValue({
        code: department.code, name: department.name,
        parent_id: department.parent_id, sort: department.sort,
        leader_user_id: department.leader_user_id || undefined,
        status: department.status,
      });
    } else if (row && editorKind === 'position') {
      const position = row as Position;
      form.setFieldsValue({
        code: position.code, name: position.name,
        dept_id: position.dept_id || undefined, sort: position.sort,
        status: position.status, remark: position.remark || undefined,
      });
    } else {
      form.setFieldsValue({
        status: 1, sort: 0, parent_id: 0,
        dept_id: editorKind === 'position' ? presetDeptId : undefined,
      });
    }
    setOpen(true);
  };

  const columns: ColumnsType<OrgNode> = [
    { title: '名称', dataIndex: 'name', render: (value, row) => (
      <div className="entity-cell">
        <span className={`org-kind-icon ${row.kind === 'dept' ? 'org-kind-dept' : 'org-kind-pos'}`}>
          {row.kind === 'dept' ? <ApartmentOutlined /> : <IdcardOutlined />}
        </span>
        <div className="entity-copy">
          <strong>{value}</strong>
          <span>{row.kind === 'dept' ? '部门' : '职位'} · {row.code}</span>
        </div>
      </div>
    ) },
    { title: '负责人', dataIndex: 'leaderName', width: 120, render: (value, row) => (
      row.kind === 'dept' ? (value || '未指定') : '—'
    ) },
    { title: '排序', dataIndex: 'sort', width: 70 },
    { title: '状态', dataIndex: 'status', width: 90, render: (value) => (
      <StatusDot tone={value === 1 ? 'success' : 'neutral'} label={value === 1 ? '启用' : '禁用'} />
    ) },
    { title: '操作', width: 210, render: (_, row) => (
      <Space size={0}>
        {row.kind === 'dept' && hasPerm('position.write') && (
          <Tooltip title="在此部门下新增职位">
            <Button type="link" size="small" icon={<PlusOutlined />} onClick={() => openEditor('position', undefined, row.id)}>职位</Button>
          </Tooltip>
        )}
        {row.kind === 'position' && hasPerm('role.read') && (
          <Button type="link" size="small" onClick={() => navigate(`/system/roles?pos=${row.id}`)}>配置权限</Button>
        )}
        {((row.kind === 'dept' && hasPerm('dept.write')) || (row.kind === 'position' && hasPerm('position.write'))) && <>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEditor(row.kind, row.raw)} />
          <Popconfirm
            title={row.kind === 'dept' ? '删除此部门？' : '删除此职位？'}
            description={row.kind === 'dept' ? '需先移走下级部门、职位和用户' : '已分配该职位的用户会解除绑定，对应权限也会移除'}
            onConfirm={() => (row.kind === 'dept' ? removeDept : removePosition).mutate(row.id)}
          >
            <Button type="text" danger size="small" icon={<DeleteOutlined />} />
          </Popconfirm>
        </>}
      </Space>
    ) },
  ];

  return <>
    <PageHeader
      eyebrow="系统管理"
      title="组织架构"
      description="先新增部门，再在部门下新增职位。职位行的「配置权限」用来勾选菜单和数据范围。"
    />
    <Card className="org-tree" title={<Space><ApartmentOutlined />部门与职位</Space>} extra={(
      <Space>
        {hasPerm('dept.write') && (
          <Button size="small" icon={<PlusOutlined />} onClick={() => openEditor('dept')}>新增部门</Button>
        )}
        {hasPerm('position.write') && (
          <Button size="small" icon={<PlusOutlined />} onClick={() => openEditor('position')}>新增职位</Button>
        )}
      </Space>
    )}>
      <Table<OrgNode> rowKey="key" size="middle" loading={departments.isLoading || positions.isLoading}
        dataSource={tree} columns={columns} pagination={false}
        rowClassName={(row) => row.kind === 'dept' ? 'org-row-dept' : 'org-row-pos'}
        expandable={{ expandedRowKeys: expandedKeys, expandIcon: () => null, indentSize: 28 }}
        locale={{ emptyText: <DataEmpty title="暂无部门" description="先新增部门，再在部门下添加职位"
          action={hasPerm('dept.write') ? <Button type="primary" icon={<PlusOutlined />} onClick={() => openEditor('dept')}>新增部门</Button> : undefined} /> }} />
    </Card>

    <Drawer title={`${active ? '编辑' : '新增'}${kind === 'dept' ? '部门' : '部门职位'}`}
      width={480} open={open} onClose={() => setOpen(false)}
      extra={<Space><Button onClick={() => setOpen(false)}>取消</Button>
        <Button type="primary" loading={save.isPending} onClick={() => form.submit()}>保存</Button></Space>}>
      <Form form={form} layout="vertical" onFinish={(values) => save.mutate(values)}
        initialValues={{ status: 1, sort: 0, parent_id: 0 }}>
        <Space.Compact block>
          <Form.Item name="code" label="编码" style={{ flex: 1 }} rules={[{ required: true }]}>
            <Input placeholder="唯一英文编码" />
          </Form.Item>
          <Form.Item name="name" label="名称" style={{ flex: 1, marginLeft: 8 }} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
        </Space.Compact>
        {kind === 'dept' && <Form.Item name="parent_id" label="上级部门">
          <Select options={[{ value: 0, label: '顶级部门' }, ...(departments.data || [])
            .filter((item) => item.id !== active?.id).map((item) => ({ value: item.id, label: item.name }))]} />
        </Form.Item>}
        {kind === 'position' && (
          <Form.Item name="dept_id" label="归属部门" rules={[{ required: true, message: '职位必须归属部门' }]}
            extra="保存后挂在该部门下面，并出现在「角色与权限」中。">
            <Select showSearch optionFilterProp="label" placeholder="选择部门"
              options={(departments.data || []).map((item) => ({ value: item.id, label: item.name }))} />
          </Form.Item>
        )}
        <Space.Compact block>
          <Form.Item name="sort" label="排序" style={{ flex: 1 }}>
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="status" label="状态" style={{ flex: 1, marginLeft: 8 }}>
            <Select options={[{ value: 1, label: '启用' }, { value: 0, label: '禁用' }]} />
          </Form.Item>
        </Space.Compact>
        {kind === 'position' && <Form.Item name="remark" label="说明">
          <Input.TextArea rows={3} />
        </Form.Item>}
      </Form>
    </Drawer>
  </>;
}
