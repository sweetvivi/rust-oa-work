import { useMemo, useState } from 'react';
import {
  Button, DatePicker, Drawer, Form, Input, InputNumber, Modal,
  Progress, Select, Slider, Space, Table, Tag, App as AntApp,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { customerApi } from '@/api/customers';
import { organizationApi } from '@/api/organization';
import { CreateProjectBody, Project, projectApi } from '@/api/projects';
import { userApi } from '@/api/users';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import StatusDot from '@/components/StatusDot';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';
import { scopeLabel } from '@/utils/labels';

const statusMeta: Record<string,{label:string;tone:'neutral'|'info'|'warning'|'success'|'danger'}> = {
  draft:{label:'草稿',tone:'neutral'}, planning:{label:'规划中',tone:'neutral'},
  pending:{label:'待启动',tone:'warning'},
  in_progress:{label:'进行中',tone:'info'}, paused:{label:'已暂停',tone:'warning'},
  done:{label:'已完成',tone:'success'}, cancelled:{label:'已取消',tone:'danger'},
};

/** 未知状态值不要直接把英文枚举渲染给用户 */
const statusOf = (value: string) => statusMeta[value] || { label: '其他状态', tone: 'neutral' as const };

export default function ProjectsPage() {
  const [page,setPage]=useState(1);
  const [pageSize,setPageSize]=useState(20);
  const [keyword,setKeyword]=useState('');
  const [status,setStatus]=useState<string>();
  const [open,setOpen]=useState(false);
  const [progressOpen,setProgressOpen]=useState(false);
  const [active,setActive]=useState<Project|null>(null);
  const [progress,setProgress]=useState(0);
  const [form]=Form.useForm();
  const qc=useQueryClient();
  const {message}=AntApp.useApp();
  const hasPerm=useUserStore(s=>s.hasPerm);
  const user=useUserStore(s=>s.user);

  const query=useQuery({queryKey:['projects',page,pageSize,keyword,status],queryFn:()=>projectApi.list({page,page_size:pageSize,keyword,status})});
  const users=useQuery({queryKey:['user-options'],queryFn:()=>userApi.list({page:1,page_size:100}),enabled:hasPerm('user.read')});
  const customers=useQuery({queryKey:['customer-options'],queryFn:()=>customerApi.list({page:1,page_size:100}),enabled:hasPerm('customer.read')});
  const departments=useQuery({queryKey:['dept-options'],queryFn:organizationApi.deptOptions});
  const allowedDepartments=useMemo(()=>{
    const all=departments.data||[];
    if(user?.is_super||user?.data_scope==='all')return all;
    const ids=user?.scope_dept_ids||user?.dept_ids||[];
    return all.filter(item=>ids.includes(item.id));
  },[departments.data,user]);

  const create=useMutation({mutationFn:projectApi.create,onSuccess:()=>{
    message.success('项目已创建');setOpen(false);form.resetFields();qc.invalidateQueries({queryKey:['projects']});
  }});
  const updateProgress=useMutation({mutationFn:()=>projectApi.updateProgress(active!.id,progress),onSuccess:()=>{
    message.success('项目进度已更新');setProgressOpen(false);qc.invalidateQueries({queryKey:['projects']});
  }});
  const openCreate=()=>{
    form.resetFields();
    form.setFieldsValue({status:'pending',progress:0,dept_id:user?.primary_dept_id||allowedDepartments[0]?.id});
    setOpen(true);
  };
  const submit=(v:any)=>{
    const range=v.plan_range;
    const body:CreateProjectBody={...v,plan_range:undefined,
      plan_start_at:range?.[0]?.format('YYYY-MM-DD'),plan_end_at:range?.[1]?.format('YYYY-MM-DD')};
    create.mutate(body);
  };
  const columns:ColumnsType<Project>=[
    {title:'项目',dataIndex:'name',width:250,render:(v,row)=><div className="entity-copy"><strong>{v}</strong><span>{row.project_no}{row.customer_name?` · ${row.customer_name}`:''}</span></div>},
    {title:'状态',dataIndex:'status',width:90,render:v=>{const m=statusOf(v);return <StatusDot label={m.label} tone={m.tone}/>;}},
    // 提交人与经办人合并成一列双行，避免两列各占 110px 把表格撑出横向滚动
    {title:'经办 / 提交',width:150,render:(_,r)=><div className="entity-copy">
      <strong>{r.manager_name||'待指定'}</strong><span>提交：{r.submitter_name||'—'}</span>
    </div>},
    {title:'归属部门',dataIndex:'dept_name',width:100,render:v=>v||'—'},
    {title:'项目周期',width:185,render:(_,r)=>r.plan_start_at||r.plan_end_at
      ?`${r.plan_start_at||'—'} 至 ${r.plan_end_at||'—'}`:'未设置'},
    {title:'项目进度',dataIndex:'progress',width:175,render:v=><Progress percent={v} size="small" status={v===100?'success':'active'}/>},
    {title:'操作',width:110,fixed:'right',render:(_,r)=>hasPerm('project.update_progress')
      ?<Button type="link" size="small" icon={<EditOutlined/>} onClick={()=>{setActive(r);setProgress(r.progress);setProgressOpen(true);}}>更新进度</Button>:'—'},
  ];

  return <>
    <PageHeader eyebrow="业务管理" title="项目管理" description="按角色权限和归属部门查看项目；本人提交、经办或参与的项目始终可见。"
      actions={<Space><Tag>{scopeLabel(user?.data_scope)} 数据范围</Tag>{hasPerm('project.write')&&<Button type="primary" icon={<PlusOutlined/>} onClick={openCreate}>创建项目</Button>}</Space>}/>
    <TableShell toolbar={<><div className="table-toolbar-left">
      <Input.Search allowClear placeholder="搜索项目名称或编号" style={{width:250}} onSearch={v=>{setKeyword(v);setPage(1);}}/>
      <Select allowClear placeholder="项目状态" style={{width:130}} value={status} onChange={v=>{setStatus(v);setPage(1);}}
        options={Object.entries(statusMeta).map(([value,m])=>({value,label:m.label}))}/>
    </div><div className="table-toolbar-right"><span className="subtle-text">共 {query.data?.total||0} 个项目</span><Button icon={<ReloadOutlined/>} onClick={()=>query.refetch()}>刷新</Button></div></>}>

      <Table<Project> rowKey="id" size="middle" loading={query.isLoading} dataSource={query.data?.items||[]} columns={columns} scroll={{x:1060}}
        locale={{emptyText:<DataEmpty title="暂无项目" description="创建项目后即可跟踪负责人和进度" action={hasPerm('project.write')?<Button type="primary" onClick={openCreate}>创建项目</Button>:undefined}/>}}
        pagination={{current:page,pageSize,total:query.data?.total||0,showSizeChanger:true,showTotal:t=>`共 ${t} 条`,onChange:(p,s)=>{setPage(p);setPageSize(s);}}}/>
    </TableShell>

    <Drawer title="创建项目" width={540} open={open} onClose={()=>setOpen(false)}
      extra={<Space><Button onClick={()=>setOpen(false)}>取消</Button><Button type="primary" loading={create.isPending} onClick={()=>form.submit()}>保存</Button></Space>}>
      <Form form={form} layout="vertical" initialValues={{status:'pending',progress:0}} onFinish={submit}>
        <Form.Item name="name" label="项目名称" rules={[{required:true,message:'请输入项目名称'}]}><Input/></Form.Item>
        <Space.Compact block>
          <Form.Item name="customer_id" label="关联客户" style={{flex:1}}><Select allowClear showSearch optionFilterProp="label" options={(customers.data?.items||[]).map(c=>({value:c.id,label:c.name}))}/></Form.Item>
          <Form.Item name="manager_id" label="经办人" style={{flex:1,marginLeft:8}}><Select allowClear showSearch optionFilterProp="label" options={(users.data?.items||[]).map(u=>({value:u.id,label:u.real_name||u.username}))}/></Form.Item>
        </Space.Compact>
        <Form.Item name="dept_id" label="归属部门" rules={[{required:true,message:'请选择项目归属部门'}]}
          extra="项目数据可见性将按此部门和角色数据范围计算">
          <Select showSearch optionFilterProp="label" placeholder="选择归属部门"
            options={allowedDepartments.map(item=>({value:item.id,label:item.name}))}/>
        </Form.Item>
        <Space.Compact block>
          <Form.Item name="status" label="项目状态" style={{flex:1}}><Select options={Object.entries(statusMeta).map(([value,m])=>({value,label:m.label}))}/></Form.Item>
          <Form.Item name="budget" label="项目预算" style={{flex:1,marginLeft:8}}><InputNumber min={0} precision={2} style={{width:'100%'}} prefix="¥"/></Form.Item>
        </Space.Compact>
        <Form.Item name="plan_range" label="计划周期"><DatePicker.RangePicker style={{width:'100%'}}/></Form.Item>
        <Form.Item name="remark" label="项目说明"><Input.TextArea rows={5} maxLength={2000} showCount/></Form.Item>
      </Form>
    </Drawer>

    <Modal title={`更新进度 · ${active?.name||''}`} open={progressOpen} onCancel={()=>setProgressOpen(false)}
      okText="保存" confirmLoading={updateProgress.isPending} onOk={()=>updateProgress.mutate()}>
      <div style={{padding:'20px 8px 8px'}}><Slider min={0} max={100} value={progress} onChange={setProgress}/>
        <InputNumber min={0} max={100} value={progress} onChange={v=>setProgress(v||0)} addonAfter="%" style={{width:140}}/></div>
    </Modal>
  </>;
}
