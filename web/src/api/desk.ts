import client, { req } from './client';

/** 服务器上的一份业务资料。换电脑登录同一个账号也能看到。 */
export async function deskList<T>(bucket: string): Promise<T[]> {
  const data = await req<{ items: T[] }>(() => client.get(`/ai/desk/${bucket}`, { timeout: 120_000 }));
  return Array.isArray(data?.items) ? data.items : [];
}

export async function deskReplace<T>(bucket: string, items: T[]): Promise<void> {
  await req(() => client.put(`/ai/desk/${bucket}`, { items }, { timeout: 120_000 }));
}

export async function deskUpsert<T>(bucket: string, id: string, doc: T): Promise<T> {
  return req<T>(() => client.put(`/ai/desk/${bucket}/${id}`, doc, { timeout: 120_000 }));
}
