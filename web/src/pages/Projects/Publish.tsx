import { useMemo, useState } from 'react';
import {
  Button, Drawer, Form, Input, Modal, Select, Space, Table, App as AntApp,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { FormOutlined, SendOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { projectReportApi, type ProjectReport, type ReportStatus } from '@/api/projects';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import ReportCard, { ReportStatusPill, ReportTags } from './ReportCard';
import { useUserStore } from '@/store/user';
import { useAppTime } from '@/utils/time';

const statusOptions = [
  { value: 'done', label: '已完成' },
  { value: 'in_progress', label: '进行中' },
  { value: 'following', label: '待跟进' },
];

/**
 * 日报发布：独立页面，表单与原来的填写日报抽屉完全一致
 * （项目标签 / 日期 / 姓名 / 完成状态 / 工作内容）。
 */
export default function PublishReportPage() {
  const [form] = Form.useForm();
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [detail, setDetail] = useState<ProjectReport | null>(null);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { message } = AntApp.useApp();
  const user = useUserStore((s) => s.user);
  const time = useAppTime();

  const meta = useQuery({
    queryKey: ['project-report-meta'],
    queryFn: projectReportApi.meta,
    staleTime: 30_000,
  });
  const projects = useQuery({
    queryKey: ['project-report-options'],
    queryFn: projectReportApi.projectOptions,
  });
  const projectOptions = useMemo(
    () => (projects.data || []).map((p) => ({ value: p.id, label: `${p.name} · ${p.project_no}` })),
    [projects.data],
  );
  const mine = useQuery({
    queryKey: ['my-reports', page, pageSize],
    queryFn: () => projectReportApi.mine({ page, page_size: pageSize }),
  });

  const create = useMutation({
    mutationFn: projectReportApi.create,
    onSuccess: (res) => {
      message.success(`日报已提交（${res.report_date}）`);
      form.resetFields();
      setOpen(false);
      qc.invalidateQueries({ queryKey: ['project-report-calendar'] });
      setPage(1);
      qc.invalidateQueries({ queryKey: ['my-reports'] });
    },
  });

  const submit = (v: { project_ids: number[]; content: string; status?: ReportStatus }) => {
    create.mutate({ project_ids: v.project_ids, content: v.content, status: v.status || undefined });
  };

  const columns: ColumnsType<ProjectReport> = [
    {
      title: '日期', dataIndex: 'report_date', width: 108,
      render: (v: string, row) => (
        <div className="entity-copy">
          <strong>{v}</strong>
          <span>{time.format(row.created_at, 'HH:mm')}</span>
        </div>
      ),
    },
    { title: '状态', dataIndex: 'status', width: 92,
      render: (v: ReportStatus | null) => (v ? <ReportStatusPill status={v} /> : '—') },
    { title: '项目标签', dataIndex: 'tags', width: 150, render: (tags) => <ReportTags tags={tags} /> },
    {
      title: '工作内容', dataIndex: 'content',
      render: (v: string) => (
        <div className="oa-my-reports-content" title={v}>{v}</div>
      ),
    },
    { title: '', width: 56, render: (_, row) => <Button type="link" size="small" onClick={() => setDetail(row)}>查看</Button> },
  ];

  return <>
    <PageHeader eyebrow="业务管理" title="日报发布" description="在这里发布今天的日报，并在下方查看自己提交过的记录。"
      actions={<Space>
        <Button onClick={() => navigate('/projects/reports')}>查看日报</Button>
        <Button type="primary" icon={<FormOutlined />} onClick={() => setOpen(true)}>发布日报</Button>
      </Space>} />

    <Drawer title="发布日报" width={540} open={open} onClose={() => setOpen(false)}
      extra={<Space>
        <Button onClick={() => setOpen(false)}>取消</Button>
        <Button type="primary" icon={<SendOutlined />} loading={create.isPending} onClick={() => form.submit()}>
          提交日报
        </Button>
      </Space>}>
      <Form form={form} layout="vertical" onFinish={submit}>
        <Form.Item name="project_ids" label="项目标签" rules={[{ required: true, message: '请选择日报关联的项目' }]}
          extra="选中的项目只作为标签挂在日报上，仍然只发布一条日报">
          <Select mode="multiple" allowClear showSearch optionFilterProp="label" maxTagCount="responsive"
            placeholder="选择项目，可多选" options={projectOptions} />
        </Form.Item>
        <Space.Compact block>
          <Form.Item label="日期" style={{ flex: 1 }}>
            <Input disabled value={meta.data?.today || '加载中…'} />
          </Form.Item>
          <Form.Item label="姓名" style={{ flex: 1, marginLeft: 8 }}>
            <Input disabled value={meta.data?.user_name || user?.real_name || user?.username || ''} />
          </Form.Item>
        </Space.Compact>
        <Form.Item name="status" label="完成状态" extra="可选项，用于标记这项工作当前的进展">
          <Select allowClear placeholder="不填则视为未标记" options={statusOptions} />
        </Form.Item>
        <Form.Item name="content" label="工作内容" rules={[{ required: true, message: '请填写今天的工作内容' }]}>
          <Input.TextArea rows={7} maxLength={2000} showCount placeholder="例如：完成客户管理模块的列表筛选，联调接口并修复 2 个问题。" />
        </Form.Item>
      </Form>
    </Drawer>

    <section className="oa-my-reports">
      <div className="oa-my-reports-head">
        <strong>我的日报</strong>
        <span>共 {mine.data?.total || 0} 条</span>
      </div>
      <Table<ProjectReport> rowKey="id" size="middle" loading={mine.isLoading}
        dataSource={mine.data?.items || []} columns={columns}
        locale={{ emptyText: <DataEmpty title="还没有提交过日报" description="点击右上角「发布日报」填写并提交，日报会出现在这里" /> }}
        pagination={{
          current: page, pageSize, total: mine.data?.total || 0,
          showSizeChanger: false, size: 'small',
          onChange: (p, s) => { setPage(p); setPageSize(s); },
        }} />
    </section>

    <Modal open={Boolean(detail)} onCancel={() => setDetail(null)} footer={null} width={560}
      title={detail ? `${detail.report_date} · ${detail.user_name}` : '日报详情'}>
      {detail && <ReportCard item={detail} time={time} />}
    </Modal>
  </>;
}
