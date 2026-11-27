// 选中商机后点「入公海」，抓真实请求
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9542;
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-r-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0; this.pending = new Map(); this.events = [];
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
      if (m.method) this.events.push(m);
    });
  }
  send(method, params = {}) { const id = (this.id += 1); return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.value; }
  take() { const q = this.events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request); this.events = []; return q; }
}
async function cdpUrl() {
  for (let i = 0; i < 200; i += 1) {
    try { const res = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (res.ok) { const l = await res.json(); const p = l.find((t) => t.type === 'page'); if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl; } } catch { }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}

const child = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1440,1000', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

try {
  const cdp = new Cdp(await cdpUrl());
  await cdp.ready;
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
  await cdp.send('Page.navigate', { url: BASE + 'login' }); await sleep(2200);
  const lr = await fetch(BASE + 'api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: (process.env.OA_TEST_PASS || '') }) });
  const lj = await lr.json();
  await cdp.eval(`localStorage.setItem('rust_oa_auth', JSON.stringify({ state: { token: ${JSON.stringify(lj.data.access_token)}, refreshToken: ${JSON.stringify(lj.data.refresh_token)}, user: ${JSON.stringify(JSON.stringify(lj.data.user))} }, version: 0 })); true`);

  await cdp.send('Page.navigate', { url: BASE + 'opportunities' });
  await sleep(4000);
  cdp.take();

  // 表格内容
  const rows = await cdp.eval(`(() => [...document.querySelectorAll('.ant-table-tbody tr.ant-table-row')].map(r => [...r.children].map(c => (c.innerText||'').trim().slice(0,20))))()`);
  console.log('=== 商机列表 ===');
  rows.forEach((r, i) => console.log(`  ${i}: ${JSON.stringify(r)}`));

  // 勾选第一行
  const checked = await cdp.eval(`(() => {
    const cb = document.querySelector('.ant-table-tbody tr.ant-table-row input[type=checkbox]');
    if (!cb) return 'no-checkbox';
    cb.click(); return cb.checked;
  })()`);
  await sleep(800);

  // 点「入公海」
  const clicked = await cdp.eval(`(() => {
    const b = [...document.querySelectorAll('button')].find(x => (x.innerText||'').trim() === '入公海');
    if (!b) return false; b.click(); return true;
  })()`);
  await sleep(1500);

  const reqs1 = cdp.take().filter((r) => r.url.includes('/api/opportunit'));
  console.log(`\n=== 勾选(${checked}) + 点「入公海」(${clicked}) 后的请求 ===`);
  reqs1.forEach((r) => console.log('  ', r.method, r.url.replace(BASE, '/'), r.postData ? 'body=' + String(r.postData).slice(0, 120) : ''));

  // 可能弹确认
  const modal = await cdp.eval(`(() => {
    const m = document.querySelector('.ant-modal-content, .ant-popconfirm');
    if (!m) return null;
    return { text: (m.innerText || '').slice(0, 150), btns: [...m.querySelectorAll('button')].map(b => (b.innerText||'').trim()) };
  })()`);
  console.log('  确认弹层:', JSON.stringify(modal));

  if (modal) {
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('.ant-modal button, .ant-popconfirm button')].find(x => /确定|确认|是/.test(x.innerText||'')); b && b.click(); return !!b; })()`);
    await sleep(2000);
    const reqs2 = cdp.take().filter((r) => r.url.includes('/api/opportunit'));
    console.log('  确认后请求:');
    reqs2.forEach((r) => console.log('    ', r.method, r.url.replace(BASE, '/'), r.postData ? 'body=' + String(r.postData).slice(0, 120) : ''));
  }

  // 结果核对：公海池
  const me = lj.data.access_token;
  const pool = await (await fetch(BASE + 'api/opportunities/pool', { headers: { Authorization: 'Bearer ' + me } })).json();
  const pl = pool.data?.items || pool.data || [];
  console.log(`\n  公海池现在 ${pl.length} 条: ${pl.map((x) => '#' + x.id).join(',')}`);

  cdp.ws.close();
} finally {
  child.kill(); await sleep(500);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { }
}
