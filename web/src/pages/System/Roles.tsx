import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Button, Checkbox, Drawer, Select, Space, Table, Tabs, Tag, Tooltip, App as AntApp,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { SafetyCertificateOutlined, SettingOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, Role, roleApi } from '@/api/roles';
import { organizationApi } from '@/api/organization';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';
import { scopeLabels } from '@/utils/labels';

export default function RolesPage(){
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState<Role|null>(null);
  const [checked,setChecked]=useState<number[]>([]);
  const [activeTab,setActiveTab]=useState('permissions');
  const [dataScope,setDataScope]=useState('self');
  const [scopeDeptIds,setScopeDeptIds]=useState<number[]>([]);
  const {message}=AntApp.useApp();
  const qc=useQueryClient();
  const hasPerm=useUserStore(s=>s.hasPerm);
  const [params,setParams]=useSearchParams();
  const openedPos=useRef<string|null>(null);
  const roles=useQuery({
    queryKey:['roles'],queryFn:roleApi.list,staleTime:0,refetchOnMount:'always',
  });
  const permissions=useQuery({queryKey:['permissions'],queryFn:roleApi.permissions});
  const departments=useQuery({queryKey:['dept-options'],queryFn:organizationApi.deptOptions});
  const rows=useMemo(
    ()=>(roles.data||[]).filter(item=>item.code==='admin'||item.code.startsWith('pos_')),
    [roles.data],
  );
  const locked=active?.code==='admin';
  const groups=useMemo(()=>{
    const output:Record<string,Permission[]>={};
    for(const item of permissions.data||[])(output[item.group_name]||=[]).push(item);
    return output;
  },[permissions.data]);
  const save=useMutation({mutationFn:()=>Promise.all([
    roleApi.assign(active!.id,checked),
    roleApi.updateDataScope(active!.id,dataScope,dataScope==='custom'?scopeDeptIds:[]),
  ]),onSuccess:()=>{
    message.success('角色权限与数据范围已保存');setOpen(false);qc.invalidateQueries({queryKey:['roles']});
  }});
  const edit=async(role:Role)=>{
    setActive(role);setActiveTab('permissions');setDataScope(role.data_scope);setOpen(true);
    try{
      const [assigned,scopeDepartments]=await Promise.all([
        roleApi.assigned(role.id),roleApi.scopeDepartments(role.id),
      ]);
      setChecked(assigned);setScopeDeptIds(scopeDepartments);
    }catch{setChecked([]);setScopeDeptIds([]);}
  };
  useEffect(()=>{
    const pos=params.get('pos');
    if(!pos||!roles.data||openedPos.current===pos)return;
    const role=roles.data.find(item=>item.code===`pos_${pos}`);
    if(!role)return;
    openedPos.current=pos;
    edit(role);
    const next=new URLSearchParams(params);
    next.delete('pos');
    setParams(next,{replace:true});
  },[params,roles.data,setParams]);

  const columns:ColumnsType<Role>=[
    {title:'名称',dataIndex:'name',width:240,render:(v,row)=><div className="entity-cell"><span className="entity-avatar role-icon"><SafetyCertificateOutlined/></span><div className="entity-copy"><strong>{v}</strong><span>{row.code==='admin'?'固定，不可修改':(row.remark||'未归属部门')}</span></div></div>},
    {title:'来源',width:90,render:(_,row)=>row.code==='admin'?<Tag color="gold">固定</Tag>:<Tag color="blue">职位</Tag>},
    {title:'数据范围',dataIndex:'data_scope',width:160,render:v=><Tag>{scopeLabels[v]||v}</Tag>},
    {title:'权限点',dataIndex:'permission_count',width:120,render:(v,row)=>row.code==='admin'
      ? <Tag color="gold">{v} 项</Tag>
      : (v===0 ? <Tooltip title="新职位默认没有权限，点右侧「配置」勾选后才生效"><Tag color="warning">未配置</Tag></Tooltip> : `${v} 项`)},
    {title:'操作',width:110,fixed:'right',render:(_,row)=>hasPerm('role.write')
      ? <Button type="link" size="small" icon={<SettingOutlined />} onClick={() => edit(row)}>{row.code==='admin'?'查看':'配置'}</Button> : '—'},
  ];
  return <>
    <PageHeader eyebrow="系统管理" title="角色与权限" description="按职位配置。先在组织架构里新增部门、再在部门下新增职位，然后在这里给该职位勾菜单、设数据范围。用户只要分配这个职位。超级管理员固定拥有全部权限。"/>
    <TableShell toolbar={<><div className="table-toolbar-left"><span className="section-title">当前职位权限</span></div><div className="table-toolbar-right"><span className="subtle-text">打开本页即按最新职位刷新</span></div></>}>
      <Table<Role> rowKey="id" size="middle" loading={roles.isLoading} dataSource={rows} columns={columns} pagination={false}
        locale={{emptyText:<DataEmpty title="暂无职位权限" description="在组织架构中新增职位后，会自动出现在这里"/>}} scroll={{x:860}}/>
    </TableShell>

    <Drawer title={`${locked?'查看':'配置'} · ${active?.name||''}`} width={620} open={open} onClose={()=>setOpen(false)}
      extra={<Space><Button onClick={()=>setOpen(false)}>{locked?'关闭':'取消'}</Button>{!locked&&<Button type="primary" loading={save.isPending} onClick={()=>save.mutate()}>保存设置</Button>}</Space>}>
      <Tabs activeKey={activeTab} onChange={setActiveTab} items={[
        {key:'permissions',label:`功能权限 (${checked.length})`},
        {key:'data-scope',label:'数据范围'},
      ]}/>
      {activeTab==='permissions'&&<>
        <div className="permission-summary"><span>已选择</span><strong>{checked.length}</strong><span>项权限</span></div>
        {locked&&<div className="form-tip">超级管理员固定拥有全部功能权限，不能在这里修改。</div>}
        <Checkbox.Group value={checked} disabled={locked} onChange={v=>setChecked(v as number[])} style={{width:'100%'}}>
          <div className="permission-groups">
            {Object.entries(groups).map(([group,items])=><section className="permission-group" key={group}>
              <div className="permission-group-title"><strong>{group}</strong><span>{items.length} 项</span></div>
              <div className="permission-grid">{items.map(item=><Checkbox value={item.id} key={item.id}>
                <Tooltip title={item.remark || undefined} mouseEnterDelay={0.35} placement="topLeft">
                  <span className="permission-label"><strong>{item.name}</strong><small>{item.code}</small></span>
                </Tooltip>
              </Checkbox>)}</div>
            </section>)}
          </div>
        </Checkbox.Group>
      </>}
      {activeTab==='data-scope'&&<div className="data-scope-editor">
        <div className="drawer-intro"><strong>业务数据可见范围</strong><span>同时作用于客户、工单、项目和销售数据；功能权限仍需单独勾选。</span></div>
        <label>范围策略</label>
        <Select value={dataScope} onChange={setDataScope} disabled={locked}
          options={Object.entries(scopeLabels).map(([value,label])=>({value,label}))}/>
        {dataScope==='custom'&&<>
          <label>允许查看的部门</label>
          <Select mode="multiple" value={scopeDeptIds} onChange={setScopeDeptIds}
            placeholder="至少选择一个部门" showSearch optionFilterProp="label"
            options={(departments.data||[]).map(item=>({value:item.id,label:item.name}))}/>
        </>}
        <div className="form-tip">
          本部门及下级：能看自己所在部门，以及这些部门下面全部子部门的数据。仅本部门：只看自己直接所在的部门，不含下级。仅本人：只看自己提交、负责或参与的数据；工单另计本人所在部门提交或受理的单。超级管理员固定为全部数据。
        </div>
      </div>}
    </Drawer>
  </>;
}
