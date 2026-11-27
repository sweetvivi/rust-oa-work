import { useMemo, useState } from 'react';
import {
  Alert, Avatar, Button, Card, Col, Dropdown, Input, Pagination, Popover, Row,
  Segmented, Select, Space, Spin, Table, Tag, Tooltip, App as AntApp,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  AppstoreOutlined, BarsOutlined, ContactsOutlined, DeleteOutlined, EditOutlined, EyeOutlined,
  MoreOutlined, PlusOutlined, ReloadOutlined, RocketOutlined, ThunderboltOutlined, UserOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppTime } from '@/utils/time';
import { channelApi, Channel, TestResult, opsStatusMap, parseModels } from '@/api/channels';
import DataEmpty from '@/components/DataEmpty';
import PageHeader from '@/components/PageHeader';
import StatusDot from '@/components/StatusDot';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';
import { Link } from 'react-router-dom';
import { supplierApi } from '@/api/suppliers';
import ChannelDetail from './Detail';
import ChannelForm from './Form';
import ModelManager from './ModelManager';
import ModelPanel from './ModelPanel';
import OpsStatusModal from './OpsStatusModal';

export const statusMap:Record<number,{label:string;tone:'success'|'neutral'|'danger'|'info'}>={
  1:{label:'启用',tone:'success'},0:{label:'已禁用',tone:'neutral'},
  2:{label:'自动禁用',tone:'danger'},3:{label:'测试中',tone:'info'},
};
export const categories:Record<string,string>={proxy:'代理',official:'官方',self_built:'自建',test:'测试'};
export const categoryColors:Record<string,string>={proxy:'blue',official:'gold',self_built:'purple',test:'default'};
const VIEW_KEY='rust_oa_channel_view';

/** 响应延迟的语义色 class；浅色/暗色分别由 styles.css 的 .oa-num-* 接管 */
export function latencyTone(v:number){return v<1500?'oa-num-good':v<5000?'oa-num-warn':'oa-num-bad';}
export function successRate(tests:number,success:number){return tests?Math.round(success/tests*100):null;}

interface ChannelsPageProps{
  /** 嵌入供应商详情时固定供应商 */
  supplierId?:number;
  embedded?:boolean;
}

export default function ChannelsPage({supplierId,embedded=false}:ChannelsPageProps={}){
  const [supplierFilter,setSupplierFilter]=useState<number>();
  const effectiveSupplier=supplierId??supplierFilter;
  const [keyword,setKeyword]=useState('');
  const [status,setStatus]=useState<number>();
  const [type,setType]=useState<string>();
  const [opsStatus,setOpsStatus]=useState<string>();
  const [page,setPage]=useState(1);
  const [pageSize,setPageSize]=useState(20);
  const [view,setView]=useState<'list'|'grid'>(()=>localStorage.getItem(VIEW_KEY)==='grid'?'grid':'list');
  const [editing,setEditing]=useState<Channel|null>(null);
  const [formOpen,setFormOpen]=useState(false);
  const [detail,setDetail]=useState<Channel|null>(null);
  const [opsTarget,setOpsTarget]=useState<Channel|null>(null);
  const [modelTarget,setModelTarget]=useState<Channel|null>(null);
  const {message,modal}=AntApp.useApp();
  const qc=useQueryClient();
  const hasPerm=useUserStore(s=>s.hasPerm);
  const {format}=useAppTime();
  const canWrite=hasPerm('ai_channel.sensitive_write');
  const canOps=hasPerm('ai_ops.manage');

  const query=useQuery({queryKey:['channels',page,pageSize,keyword,opsStatus,effectiveSupplier],queryFn:()=>channelApi.list({page,page_size:pageSize,keyword:keyword||undefined,ops_status:opsStatus,supplier_id:effectiveSupplier})});
  const supplierOptions=useQuery({queryKey:['supplier-options'],queryFn:supplierApi.options,enabled:!supplierId});
  const testStatus=useQuery({queryKey:['channel-test-status'],queryFn:channelApi.testStatus,refetchInterval:5000});
  const rows=useMemo(()=>(query.data?.items||[]).filter(r=>(status===undefined||r.status===status)&&(!type||r.type===type)),[query.data,status,type]);
  const refresh=()=>{qc.invalidateQueries({queryKey:['channels']});qc.invalidateQueries({queryKey:['suppliers']});qc.invalidateQueries({queryKey:['supplier']});qc.invalidateQueries({queryKey:['channel-models']});qc.invalidateQueries({queryKey:['channel-test-logs']});qc.invalidateQueries({queryKey:['channel-maint-logs']});};
  const testOne=useMutation({mutationFn:(id:number)=>channelApi.testOne(id),onSuccess:(r:TestResult)=>{
    modal.info({title:r.success?'渠道探测通过':'渠道探测失败',content:<div className="probe-result">
      <StatusDot label={r.success?'连接正常':'连接失败'} tone={r.success?'success':'danger'}/>
      <div><span>响应时间</span><strong>{r.latency_ms} ms</strong></div>
      <div><span>HTTP 状态</span><strong>{r.http_status||'—'}</strong></div>
      {!r.success&&<pre>{r.message}</pre>}
    </div>});refresh();
  }});
  const testAll=useMutation({mutationFn:channelApi.testAll,onSuccess:r=>{
    message.success(`已提交 ${r.enqueued} 个渠道的探测任务`);qc.invalidateQueries({queryKey:['channel-test-status']});
  }});
  const remove=useMutation({mutationFn:channelApi.delete,onSuccess:()=>{message.success('渠道已删除');refresh();}});
  const toggle=useMutation({mutationFn:(r:Channel)=>channelApi.update(r.id,{status:r.status===1?0:1}),onSuccess:()=>{
    message.success('渠道状态已更新');refresh();
  }});
  const types=Array.from(new Set((query.data?.items||[]).map(x=>x.type)));
  const switchView=(v:'list'|'grid')=>{setView(v);localStorage.setItem(VIEW_KEY,v);};
  const openEdit=(r:Channel)=>{setEditing(r);setFormOpen(true);};

  // 列表与宫格共用的操作菜单
  const moreItems=(r:Channel)=>[
    {key:'models',icon:<AppstoreOutlined/>,label:'模型配置',onClick:()=>setModelTarget(r)},
    {key:'detail',icon:<EyeOutlined/>,label:'详情与日志',onClick:()=>setDetail(r)},
    ...(canOps?[{key:'ops',icon:<RocketOutlined/>,label:'运营状态',onClick:()=>setOpsTarget(r)}]:[]),
    ...(canWrite?[
      {key:'edit',icon:<EditOutlined/>,label:'编辑',onClick:()=>openEdit(r)},
      {key:'toggle',label:r.status===1?'停用':'启用',onClick:()=>toggle.mutate(r)},
      {type:'divider' as const},
      {key:'delete',icon:<DeleteOutlined/>,danger:true,label:'删除',onClick:()=>modal.confirm({
        title:`删除渠道「${r.name}」？`,okButtonProps:{danger:true},onOk:()=>remove.mutateAsync(r.id)})},
    ]:[]),
  ];
  const opsTag=(r:Channel)=>{const m=opsStatusMap[r.ops_status]||opsStatusMap.draft;
    return canOps?<Tag color={m.color} className="clickable-tag" onClick={()=>setOpsTarget(r)}>{m.label}</Tag>:<Tag color={m.color}>{m.label}</Tag>;};

  const columns:ColumnsType<Channel>=[
    {title:'渠道',dataIndex:'name',width:250,render:(v,r)=><button className="entity-link entity-cell" onClick={()=>setDetail(r)}><Avatar shape="square" className="entity-avatar">{String(v).slice(0,1)}</Avatar><div className="entity-copy"><strong>{v}</strong><span>{r.base_url}</span></div></button>},
    ...(supplierId?[]:[{title:'供应商',width:140,render:(_:unknown,r:Channel)=>r.supplier_id
      ?<Link to={`/ai/suppliers/${r.supplier_id}`}>{r.supplier_name||`#${r.supplier_id}`}</Link>:<span className="subtle-text">未分配</span>}]),
    {title:'类型 / 分类',width:150,render:(_,r)=><Space size={4}><Tag>{r.type}</Tag><Tag color={categoryColors[r.category]}>{categories[r.category]||r.category}</Tag></Space>},
    {title:'模型',width:120,render:(_,r)=><Button size="small" type={r.model_total?'default':'primary'} ghost={!r.model_total}
      icon={<AppstoreOutlined/>} onClick={()=>setModelTarget(r)}>{r.model_total?`${r.model_count} / ${r.model_total} 个`:'设置模型'}</Button>},
    {title:'状态',dataIndex:'status',width:105,render:(v,r)=>{const m=statusMap[v]||{label:'其他',tone:'neutral' as const};return <Space size={6}><StatusDot label={m.label} tone={m.tone}/>{r.fail_count>0&&<Tag color="red">{r.fail_count} 次</Tag>}</Space>;}},
    {title:'运营',width:90,render:(_,r)=>opsTag(r)},
    {title:'调度',width:145,render:(_,r)=><div className="entity-copy"><strong>倍率 {r.rate_multiplier}× · 优先级 {r.priority}</strong><span>权重 {r.weight} · {r.group_tag}</span></div>},
    {title:'响应 / 24h',width:120,render:(_,r)=>{const rate=successRate(r.tests_24h,r.success_24h);return <div className="entity-copy">
      <strong className={r.response_time_ms>0?latencyTone(r.response_time_ms):undefined}>{r.response_time_ms>0?`${r.response_time_ms} ms`:'—'}</strong>
      <span>{rate===null?'24h 无测试':`成功率 ${rate}% · ${r.tests_24h} 次`}</span></div>;}},
    {title:'最近探测',dataIndex:'test_time',width:120,render:v=>v?format(v,'MM-DD HH:mm'):'从未探测'},
    {title:'维护人',width:125,render:(_,r)=><div className="entity-cell"><Avatar size={26} icon={<UserOutlined/>}/><div className="entity-copy"><strong>{r.owner_name||'未指定'}</strong>{r.contact_name&&<span>{r.contact_name}</span>}</div></div>},
    {title:'联系',width:64,render:(_,r)=>renderContact(r)},
    {title:'操作',width:96,fixed:'right',render:(_,r)=><Space size={0}>
      <Tooltip title="立即探测"><Button type="text" size="small" icon={<ThunderboltOutlined/>} loading={testOne.isPending&&testOne.variables===r.id} onClick={()=>testOne.mutate(r.id)}/></Tooltip>
      <Dropdown trigger={['click']} menu={{items:moreItems(r)}}><Button type="text" size="small" icon={<MoreOutlined/>}/></Dropdown>
    </Space>},
  ];

  const grid=<Spin spinning={query.isLoading}>
    {rows.length===0&&!query.isLoading?<DataEmpty title="暂无渠道" description="调整筛选条件或新增渠道"/>:
    <Row gutter={[12,12]}>{rows.map(r=>{const m=statusMap[r.status]||statusMap[0];const models=parseModels(r.models);const rate=successRate(r.tests_24h,r.success_24h);
      return <Col key={r.id} xs={24} sm={12} xl={8} xxl={6}>
        <Card size="small" className="channel-card" hoverable onClick={()=>setDetail(r)}
          actions={[
            <Tooltip key="t" title="立即探测"><Button type="text" size="small" icon={<ThunderboltOutlined/>} loading={testOne.isPending&&testOne.variables===r.id} onClick={e=>{e.stopPropagation();testOne.mutate(r.id);}}/></Tooltip>,
            <Tooltip key="md" title="模型配置"><Button type="text" size="small" icon={<AppstoreOutlined/>} onClick={e=>{e.stopPropagation();setModelTarget(r);}}>{r.model_total?`${r.model_count} 个`:'设置'}</Button></Tooltip>,
            <span key="c" onClick={e=>e.stopPropagation()}>{renderContact(r)}</span>,
            <span key="m" onClick={e=>e.stopPropagation()}><Dropdown trigger={['click']} menu={{items:moreItems(r)}}><Button type="text" size="small" icon={<MoreOutlined/>}/></Dropdown></span>,
          ]}>
          <div className="channel-card-head">
            <Avatar shape="square" className="entity-avatar">{r.name.slice(0,1)}</Avatar>
            <div className="entity-copy"><strong>{r.name}</strong><span>{supplierId?'':`${r.supplier_name||'未分配'} · `}{r.type} · {categories[r.category]||r.category} · {r.model_count} 个模型</span></div>
            <span onClick={e=>e.stopPropagation()}>{opsTag(r)}</span>
          </div>
          <div className="channel-card-stats">
            <div><span>状态</span><StatusDot label={m.label} tone={m.tone}/></div>
            <div><span>响应</span><strong className={r.response_time_ms>0?latencyTone(r.response_time_ms):undefined}>{r.response_time_ms>0?`${r.response_time_ms} ms`:'—'}</strong></div>
            <div><span>倍率</span><strong>{r.rate_multiplier}×</strong></div>
            <div><span>24h 成功</span><strong>{rate===null?'—':`${rate}%`}</strong></div>
          </div>
          <div className="channel-card-models">{models.slice(0,4).map(x=><Tag key={x}>{x}</Tag>)}{models.length>4&&<Tag>+{models.length-4}</Tag>}{!models.length&&<span className="subtle-text">未配置模型</span>}</div>
          <div className="channel-card-foot"><UserOutlined/> {r.owner_name||'未指定维护人'}<span>{r.test_time?format(r.test_time,'MM-DD HH:mm'):'从未探测'}</span></div>
        </Card></Col>;})}</Row>}
    <div className="grid-pagination"><Pagination current={page} pageSize={pageSize} total={query.data?.total||0} showSizeChanger onChange={(p,s)=>{setPage(p);setPageSize(s);}}/></div>
  </Spin>;

  const headerActions=<Space><Button icon={<ThunderboltOutlined/>} loading={testAll.isPending||testStatus.data?.running} onClick={()=>testAll.mutate()}>{testStatus.data?.running?'探测进行中':'批量探测'}</Button>
    {canWrite&&<Button type="primary" icon={<PlusOutlined/>} onClick={()=>{setEditing(null);setFormOpen(true);}}>新增渠道</Button>}</Space>;
  return <>
    {embedded
      ?<div className="embedded-head"><strong>渠道（{query.data?.total||0}）</strong>{headerActions}</div>
      :<PageHeader eyebrow="AI 供应商" title="全部渠道" description="跨供应商查看所有渠道；渠道下配置模型与倍率，展开行可查看模型。"
        actions={headerActions}/>}
    {testStatus.data?.running&&<Alert style={{marginBottom:12}} type="info" showIcon message="批量渠道探测正在后台执行，结果会自动刷新"/>}
    <TableShell toolbar={<><div className="table-toolbar-left">
      <Input.Search allowClear placeholder="搜索名称、地址或分组" style={{width:220}} onSearch={v=>{setKeyword(v);setPage(1);}}/>
      {!supplierId&&<Select allowClear showSearch optionFilterProp="label" placeholder="供应商" style={{width:150}} value={supplierFilter}
        onChange={v=>{setSupplierFilter(v);setPage(1);}} options={(supplierOptions.data||[]).map(s=>({value:s.id,label:s.name}))}/>}
      <Select allowClear placeholder="技术状态" style={{width:115}} value={status} onChange={setStatus} options={Object.entries(statusMap).map(([v,m])=>({value:Number(v),label:m.label}))}/>
      <Select allowClear placeholder="运营状态" style={{width:115}} value={opsStatus} onChange={v=>{setOpsStatus(v);setPage(1);}} options={Object.entries(opsStatusMap).map(([v,m])=>({value:v,label:m.label}))}/>
      <Select allowClear placeholder="渠道类型" style={{width:115}} value={type} onChange={setType} options={types.map(value=>({value,label:value}))}/>
    </div><div className="table-toolbar-right"><span className="subtle-text">共 {query.data?.total||0} 个渠道</span>
      <Segmented value={view} onChange={v=>switchView(v as 'list'|'grid')} options={[
        {value:'list',icon:<BarsOutlined/>,title:'列表'},{value:'grid',icon:<AppstoreOutlined/>,title:'宫格'}]}/>
      <Button icon={<ReloadOutlined/>} onClick={()=>query.refetch()}>刷新</Button></div></>}>
      {view==='grid'?grid:
      <Table<Channel> rowKey="id" size="middle" loading={query.isLoading} dataSource={rows} columns={columns} scroll={{x:1525}}
        expandable={{expandedRowRender:r=><ModelPanel channel={r} onEdit={canWrite?()=>setModelTarget(r):undefined}/>,rowExpandable:()=>true}}
        locale={{emptyText:<DataEmpty title="这个供应商还没有渠道" description="渠道 = 一组接口地址 + 密钥。新增渠道时依次填写：连接信息 → 渠道倍率 → 模型"
          action={canWrite?<Button type="primary" icon={<PlusOutlined/>} onClick={()=>{setEditing(null);setFormOpen(true);}}>新增第一个渠道</Button>:undefined}/>}}
        pagination={{current:page,pageSize,total:query.data?.total||0,showSizeChanger:true,showTotal:t=>`共 ${t} 条`,onChange:(p,s)=>{setPage(p);setPageSize(s);}}}/>}
    </TableShell>
    <ChannelForm open={formOpen} initial={editing} defaultSupplierId={effectiveSupplier} onClose={()=>setFormOpen(false)} onSuccess={async(res)=>{
      setFormOpen(false);refresh();
      // 新建但没配模型：引导直接去配置
      if(res.created&&res.models===0){
        const fresh=await channelApi.get(res.id);
        modal.confirm({title:'渠道已创建，现在配置模型吗？',content:'渠道下需要配置模型后才能测试和上线。',okText:'配置模型',cancelText:'稍后',onOk:()=>setModelTarget(fresh)});
      }
    }}/>
    <ModelManager channel={modelTarget} onClose={()=>setModelTarget(null)}/>
    <ChannelDetail channel={detail?(query.data?.items.find(r=>r.id===detail.id)||detail):null} onClose={()=>setDetail(null)} testing={testOne.isPending} onTest={id=>testOne.mutate(id)}/>
    <OpsStatusModal channel={opsTarget} onClose={()=>setOpsTarget(null)}/>
  </>;
}

export function renderContact(channel:{contact_name:string|null;contact_phone:string|null;contact_email:string|null;contact_wechat:string|null}){
  const items=[['姓名',channel.contact_name],['电话',channel.contact_phone],['邮箱',channel.contact_email],['微信',channel.contact_wechat]].filter(([,v])=>v);
  if(!items.length)return <span className="subtle-text">—</span>;
  return <Popover title="联系方式" content={<div className="contact-list">{items.map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>}>
    <Button type="text" size="small" icon={<ContactsOutlined/>}/>
  </Popover>;
}
