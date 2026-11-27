// 抓前端的真实请求参数：日报审查页的 dept 调用、汇总页点「查看明细」
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9540;
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-p-' + Date.now());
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

  // ---------- A. 日报审查页 ----------
  cdp.take();
  await cdp.send('Page.navigate', { url: BASE + 'daily/review' });
  await sleep(3800);
  const reqA = cdp.take().filter((r) => r.url.includes('/api/daily'));
  console.log('=== A. /daily/review 页发出的 /api/daily 请求 ===');
  reqA.forEach((r) => console.log('  ', r.method, r.url.replace(BASE, '/')));

  const pageA = await cdp.eval(`(() => {
    const heads = [...document.querySelectorAll('.ant-table-thead th')].map(e => (e.innerText||'').trim()).filter(Boolean);
    const rows = [...document.querySelectorAll('.ant-table-tbody tr.ant-table-row')].slice(0,3).map(r => [...r.children].map(c => (c.innerText||'').trim()).join(' | '));
    const selects = [...document.querySelectorAll('.ant-select-selector')].map(e => (e.innerText||'').trim());
    return { heads, rows, selects, title: document.querySelector('.page-title,h1,h2')?.innerText || '' };
  })()`);
  console.log('  标题:', pageA?.title);
  console.log('  表头:', JSON.stringify(pageA?.heads));
  console.log('  前3行:', JSON.stringify(pageA?.rows, null, 0));
  console.log('  下拉:', JSON.stringify(pageA?.selects));

  // ---------- B. 部门汇总页 + 点查看明细 ----------
  cdp.take();
  await cdp.send('Page.navigate', { url: BASE + 'summaries' });
  await sleep(3500);
  const reqB1 = cdp.take().filter((r) => r.url.includes('/api/summaries'));
  console.log('\n=== B1. /summaries 初次加载 ===');
  reqB1.forEach((r) => console.log('  ', r.method, r.url.replace(BASE, '/')));

  // 周期切换控件：看有哪些选项
  const cycle = await cdp.eval(`(() => {
    const tabs = [...document.querySelectorAll('.ant-radio-group label, .ant-segmented-item, .ant-tabs-tab')].map(e => (e.innerText||'').trim()).filter(Boolean);
    return tabs;
  })()`);
  console.log('  周期控件:', JSON.stringify(cycle));

  // 点第一行「查看明细」
  const clicked = await cdp.eval(`(() => {
    const btn = [...document.querySelectorAll('button, a')].find(b => /查看明细/.test(b.innerText || ''));
    if (!btn) return false;
    btn.click(); return true;
  })()`);
  await sleep(2500);
  const reqB2 = cdp.take().filter((r) => r.url.includes('/api/summaries'));
  console.log('\n=== B2. 点「查看明细」后的请求（clicked=' + clicked + '）===');
  reqB2.forEach((r) => console.log('  ', r.method, r.url.replace(BASE, '/')));

  const detailPage = await cdp.eval(`(() => {
    const heads = [...document.querySelectorAll('.ant-table-thead th')].map(e => (e.innerText||'').trim()).filter(Boolean);
    const rows = [...document.querySelectorAll('.ant-table-tbody tr.ant-table-row')].slice(0,5).map(r => [...r.children].map(c => (c.innerText||'').trim()).join(' | '));
    const drawer = document.querySelector('.ant-drawer-title, .ant-modal-title')?.innerText || '';
    return { heads, rows, drawer, url: location.pathname };
  })()`);
  console.log('  弹层标题:', detailPage?.drawer, ' 路由:', detailPage?.url);
  console.log('  表头:', JSON.stringify(detailPage?.heads));
  console.log('  前5行:', JSON.stringify(detailPage?.rows, null, 0));

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'r3-summaries-detail.png'), Buffer.from(shot.data, 'base64'));
  console.log('\n  截图: r3-summaries-detail.png');

  cdp.ws.close();
} finally {
  child.kill(); await sleep(500);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { }
}
