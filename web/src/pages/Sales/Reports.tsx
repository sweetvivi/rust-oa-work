import { useMemo, useState } from 'react';
import {
  Button, Card, Col, DatePicker, Drawer, Form, Input, InputNumber,
  Row, Select, Space, Table, Tabs, Tag, App as AntApp,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DollarOutlined, DownloadOutlined, LineChartOutlined,
  PlusOutlined, RiseOutlined, ShoppingCartOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs, { Dayjs } from 'dayjs';
import { customerApi } from '@/api/customers';
import { CreateOrderBody, ReportRow, SalesOrder, salesApi } from '@/api/sales';
import { userApi } from '@/api/users';
import DataEmpty from '@/components/DataEmpty';
import MetricCard from '@/components/MetricCard';
import PageHeader from '@/components/PageHeader';
import TableShell from '@/components/TableShell';
import { useUserStore } from '@/store/user';

const groupOptions = [
  { label: '部门', value: 'dept' }, { label: '销售人员', value: 'owner' },
  { label: '产品线', value: 'product_line' }, { label: '月份', value: 'month' },
];
const groupLabels = Object.fromEntries(groupOptions.map(x => [x.value, x.label]));
const payOptions = [
  { value: 'unpaid', label: '未回款' }, { value: 'partial', label: '部分回款' },
  { value: 'paid', label: '已回款' }, { value: 'refunded', label: '已退款' },
];
const money = (value: number) => `¥${Number(value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`;

export default function SalesReports() {
  const [groupBy, setGroupBy] = useState<string[]>(['dept', 'month']);
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().subtract(5, 'month').startOf('month'), dayjs().endOf('month')]);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('report');
  const [form] = Form.useForm();
  const qc = useQueryClient();
  const { message } = AntApp.useApp();
  const hasPerm = useUserStore(s => s.hasPerm);

  const report=useQuery({queryKey:['sales-report',groupBy,range[0].format('YYYY-MM-DD'),range[1].format('YYYY-MM-DD')],
    queryFn:()=>salesApi.report({group_by:groupBy,start_date:range[0].format('YYYY-MM-DD'),end_date:range[1].format('YYYY-MM-DD')}),enabled:groupBy.length>0});
  const orders=useQuery({queryKey:['sales-orders'],queryFn:salesApi.orders,enabled:tab==='orders'});
  const customers=useQuery({queryKey:['customer-options'],queryFn:()=>customerApi.list({page:1,page_size:100}),enabled:open&&hasPerm('customer.read')});
  const users=useQuery({queryKey:['user-options'],queryFn:()=>userApi.list({page:1,page_size:100}),enabled:open&&hasPerm('user.read')});
  const create=useMutation({mutationFn:salesApi.createOrder,onSuccess:()=>{
    message.success('销售订单已录入');setOpen(false);form.resetFields();
    qc.invalidateQueries({queryKey:['sales-report']});qc.invalidateQueries({queryKey:['sales-orders']});
  }});
  const totals=useMemo(()=>(report.data||[]).reduce((a,r)=>({count:a.count+r.order_count,amount:a.amount+r.amount,cost:a.cost+r.cost,profit:a.profit+r.profit}),{count:0,amount:0,cost:0,profit:0}),[report.data]);
  // 多维分组会重复汇总吗？SQL 每行互斥，因此可安全求和。
  const reportColumns:ColumnsType<ReportRow>=[
    ...groupBy.map((key,index)=>({title:groupLabels[key]||key,key,dataIndex:key,width:150,
      render:(_:unknown,row:ReportRow)=>row.groups[index]?.value||'—'})),
    {title:'订单数',dataIndex:'order_count',width:100,align:'right' as const},
    {title:'销售额',dataIndex:'amount',width:150,align:'right' as const,render:(v:number)=><strong>{money(v)}</strong>},
    {title:'成本',dataIndex:'cost',width:140,align:'right' as const,render:money},
    {title:'利润',dataIndex:'profit',width:150,align:'right' as const,render:(v:number)=><span className={v>=0?'oa-num-good':'oa-num-bad'}>{money(v)}</span>},
  ];
  const orderColumns:ColumnsType<SalesOrder>=[
    {title:'订单号',dataIndex:'order_no',width:150},
    {title:'客户',dataIndex:'customer_name',width:160,render:v=>v||'—'},
    {title:'销售人员',dataIndex:'owner_name',width:110,render:v=>v||'—'},
    {title:'产品线',dataIndex:'product_line',width:120,render:v=>v||'未分类'},
    {title:'成交日期',dataIndex:'sign_date',width:110},
    {title:'销售额',dataIndex:'amount',align:'right',render:money},
    {title:'利润',dataIndex:'profit',align:'right',render:(v:number)=><span className={v>=0?'oa-num-good':'oa-num-bad'}>{money(v)}</span>},
    {title:'回款状态',dataIndex:'pay_status',width:100,render:v=><Tag>{payOptions.find(x=>x.value===v)?.label||v}</Tag>},
  ];

  const exportCsv=()=>{
    const headers=[...groupBy.map(k=>groupLabels[k]),'订单数','销售额','成本','利润'];
    const rows=(report.data||[]).map(r=>[...r.groups.map(g=>g.value),r.order_count,r.amount,r.cost,r.profit]);
    const csv='\ufeff'+[headers,...rows].map(row=>row.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`销售报表-${dayjs().format('YYYYMMDD')}.csv`;a.click();URL.revokeObjectURL(url);
  };
  const submit=(v:any)=>{const{sign_date,...rest}=v;create.mutate({...rest,sign_date:sign_date.format('YYYY-MM-DD')} as CreateOrderBody);};

  return <>
    <PageHeader eyebrow="数据分析" title="销售报表" description="按部门、销售人员、产品线和月份进行多级组合分析。"
      actions={<Space>{hasPerm('sales.order.write')&&<Button icon={<PlusOutlined/>} onClick={()=>setOpen(true)}>录入订单</Button>}
        <Button type="primary" icon={<DownloadOutlined/>} disabled={!report.data?.length} onClick={exportCsv}>导出 CSV</Button></Space>}/>
    <Row gutter={[14,14]}>
      <Col xs={24} sm={12} xl={6}><MetricCard title="订单数" value={totals.count} icon={<ShoppingCartOutlined/>} note="当前筛选范围"/></Col>
      <Col xs={24} sm={12} xl={6}><MetricCard title="销售额" value={money(totals.amount)} icon={<DollarOutlined/>} tone="blue" note="已签订单总额"/></Col>
      <Col xs={24} sm={12} xl={6}><MetricCard title="销售成本" value={money(totals.cost)} icon={<LineChartOutlined/>} tone="orange" note="当前订单成本"/></Col>
      <Col xs={24} sm={12} xl={6}><MetricCard title="销售利润" value={money(totals.profit)} icon={<RiseOutlined/>} tone="green" note="销售额减成本"/></Col>
    </Row>
    <Card style={{marginTop:14}} styles={{body:{padding:0}}}>
      <div className="report-filter">
        <div><span className="subtle-text">分组维度</span><Select mode="multiple" maxCount={3} value={groupBy} onChange={setGroupBy} options={groupOptions} style={{minWidth:280}}/></div>
        <div><span className="subtle-text">统计周期</span><DatePicker.RangePicker value={range} onChange={v=>v&&setRange(v as [Dayjs,Dayjs])}/></div>
      </div>
      <Tabs activeKey={tab} onChange={setTab} className="report-tabs" items={[{key:'report',label:'分组报表'},{key:'orders',label:'订单明细'}]}/>
      {tab==='report'?<Table<ReportRow> rowKey="id" loading={report.isLoading} dataSource={report.data||[]} columns={reportColumns} pagination={false}
        locale={{emptyText:<DataEmpty title="暂无报表数据" description="录入订单或调整统计周期后再查看"/>}} scroll={{x:700}}/>
        :<Table<SalesOrder> rowKey="id" loading={orders.isLoading} dataSource={orders.data||[]} columns={orderColumns} pagination={{pageSize:20}} scroll={{x:900}}
          locale={{emptyText:<DataEmpty title="暂无销售订单" description="录入第一笔销售订单后会显示在这里"/>}}/>}
    </Card>

    <Drawer title="录入销售订单" width={520} open={open} onClose={()=>setOpen(false)}
      extra={<Space><Button onClick={()=>setOpen(false)}>取消</Button><Button type="primary" loading={create.isPending} onClick={()=>form.submit()}>保存</Button></Space>}>
      <Form form={form} layout="vertical" initialValues={{pay_status:'unpaid',sign_date:dayjs(),cost:0}} onFinish={submit}>
        <Space.Compact block>
          <Form.Item name="customer_id" label="客户" style={{flex:1}}><Select allowClear showSearch optionFilterProp="label" options={(customers.data?.items||[]).map(c=>({value:c.id,label:c.name}))}/></Form.Item>
          <Form.Item name="owner_user_id" label="销售人员" style={{flex:1,marginLeft:8}}><Select allowClear showSearch optionFilterProp="label" options={(users.data?.items||[]).map(u=>({value:u.id,label:u.real_name||u.username}))}/></Form.Item>
        </Space.Compact>
        <Form.Item name="product_line" label="产品线"><Input placeholder="例如：企业版订阅"/></Form.Item>
        <Space.Compact block>
          <Form.Item name="amount" label="销售金额" style={{flex:1}} rules={[{required:true,message:'请输入金额'}]}><InputNumber min={0} precision={2} prefix="¥" style={{width:'100%'}}/></Form.Item>
          <Form.Item name="cost" label="成本" style={{flex:1,marginLeft:8}}><InputNumber min={0} precision={2} prefix="¥" style={{width:'100%'}}/></Form.Item>
        </Space.Compact>
        <Space.Compact block>
          <Form.Item name="pay_status" label="回款状态" style={{flex:1}}><Select options={payOptions}/></Form.Item>
          <Form.Item name="sign_date" label="成交日期" style={{flex:1,marginLeft:8}} rules={[{required:true}]}><DatePicker style={{width:'100%'}}/></Form.Item>
        </Space.Compact>
        <Form.Item name="remark" label="备注"><Input.TextArea rows={4} maxLength={1000} showCount/></Form.Item>
      </Form>
    </Drawer>
  </>;
}
