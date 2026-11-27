import { deskList, deskReplace } from '@/api/desk';

export interface SupplierTopup {
  id: number;
  supplier_id: number;
  supplier_name: string;
  base_url: string;
  protocol: string;
  amount: number;
  remark: string;
  images: string[];
  submit_account: string;
  submit_at: string;
  confirm_account: string;
  confirm_at: string;
}

function normalize(row: Partial<SupplierTopup> | null | undefined): SupplierTopup | null {
  if (!row || typeof row.id !== 'number') return null;
  return {
    id: row.id,
    supplier_id: Number(row.supplier_id) || 0,
    supplier_name: row.supplier_name || '',
    base_url: row.base_url || '',
    protocol: row.protocol || '',
    amount: typeof row.amount === 'number' ? row.amount : 0,
    remark: row.remark || '',
    images: Array.isArray(row.images) ? row.images.filter((item) => typeof item === 'string' && item.startsWith('data:image/')) : [],
    submit_account: row.submit_account || '',
    submit_at: row.submit_at || '',
    confirm_account: row.confirm_account || '',
    confirm_at: row.confirm_at || '',
  };
}

async function readStored(): Promise<SupplierTopup[]> {
  return (await deskList<Partial<SupplierTopup>>('topups'))
    .map(normalize)
    .filter((row): row is SupplierTopup => Boolean(row));
}

async function writeAll(rows: SupplierTopup[]) {
  await deskReplace('topups', rows);
}

export const topupApi = {
  async list() {
    const rows = await readStored();
    return rows.sort((a, b) => b.submit_at.localeCompare(a.submit_at));
  },
  async create(body: Omit<SupplierTopup, 'id' | 'confirm_account' | 'confirm_at'>) {
    const rows = await readStored();
    const row: SupplierTopup = { ...body, id: Date.now(), confirm_account: '', confirm_at: '' };
    rows.push(row);
    await writeAll(rows);
    return row;
  },
  async update(id: number, body: Pick<SupplierTopup, 'supplier_id' | 'supplier_name' | 'base_url' | 'protocol' | 'amount' | 'remark' | 'images'>) {
    const rows = await readStored();
    const row = rows.find((item) => item.id === id);
    if (!row) throw new Error('充值记录不存在');
    row.supplier_id = body.supplier_id;
    row.supplier_name = body.supplier_name;
    row.base_url = body.base_url;
    row.protocol = body.protocol;
    row.amount = body.amount;
    row.remark = body.remark;
    row.images = body.images;
    await writeAll(rows);
    return row;
  },
  async confirm(id: number, account: string, at: string) {
    const rows = await readStored();
    const row = rows.find((item) => item.id === id);
    if (!row || row.confirm_at) return row ?? null;
    row.confirm_account = account;
    row.confirm_at = at;
    await writeAll(rows);
    return row;
  },
};
