import client, { req } from './client';

export interface GroupValue { key: string; value: string; }
export interface ReportRow {
  id: string;
  groups: GroupValue[];
  order_count: number;
  amount: number;
  cost: number;
  profit: number;
}
export interface SalesOrder {
  id: number;
  order_no: string;
  customer_name: string | null;
  owner_name: string | null;
  dept_name: string | null;
  product_line: string | null;
  amount: number;
  cost: number;
  profit: number;
  pay_status: string;
  sign_date: string;
}
export interface CreateOrderBody {
  customer_id?: number;
  owner_user_id?: number;
  dept_id?: number;
  product_line?: string;
  amount: number;
  cost?: number;
  pay_status?: string;
  sign_date: string;
  remark?: string;
}

export const salesApi = {
  report: (body: { group_by: string[]; start_date?: string; end_date?: string }) =>
    req<ReportRow[]>(() => client.post('/sales/reports', body)),
  orders: () => req<SalesOrder[]>(() => client.get('/sales/orders')),
  createOrder: (body: CreateOrderBody) =>
    req<{ id: number }>(() => client.post('/sales/orders', body)),
};
