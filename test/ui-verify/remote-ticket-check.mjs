// 打开工单详情，检查「参与处理」按钮是否重复
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9440);
const API = 'http://127.0.0.1:12323/api';
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const USER = process.env.USER_NAME || 'demo_user';
async function waitCdp() {
  for (let i = 0; i < 200; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (r.ok) { const l = await r.json(); const p = l.find((t) => t.type === 'page'); if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl; } } catch { }
    await sleep(200);
  }
  throw new Error('CDP 未就绪');
}
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.pending = new Map();
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', () => res()); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } });
  }
  send(method, params = {}) { const id = (this.id += 1); return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(e) { const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 200) }; return r.result?.value; }
  async shot(n) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); }
}
const lr = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: (process.env.OA_TEST_PASS || '') }) });
const lj = await lr.json();
const proc = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new Cdp(await waitCdp());
await cdp.ready;
await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp.send('Page.navigate', { url: BASE + 'login' });
await sleep(1800);
await cdp.eval(`localStorage.setItem('rust_oa_auth', ${JSON.stringify(JSON.stringify({ state: { token: lj.data.access_token, refreshToken: lj.data.refresh_token, user: lj.data.user }, version: 0 }))}); true`);
await cdp.send('Page.navigate', { url: BASE + 'tickets' });
await sleep(3200);

// 点第一行进入详情
const opened = await cdp.eval(`(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const row = document.querySelector('.ant-table-tbody tr.ant-table-row');
  if (!row) return 'no-row';
  const target = row.querySelector('a, .ticket-title, strong, .ant-table-cell div');
  (target || row).click();
  row.querySelector('.ant-table-cell')?.click();
  // 兜底：直接点标题文字
  const t = [...document.querySelectorAll('td *')].find(el => el.children.length === 0 && /\[测试\]|T[0-9A-F]{8}/.test(el.innerText || ''));
  t?.click();
  await sleep(2500);
  const btns = [...document.querySelectorAll('button')].map(b => (b.innerText || '').replace(/\\s+/g, '')).filter(Boolean);
  return { count: btns.filter(t => t.includes('参与处理')).length, btns: btns.slice(0, 14), drawer: !!document.querySelector('.ant-drawer-open') };
})()`);
console.log('用户:', USER, '结果:', JSON.stringify(opened, null, 1));
await cdp.shot(`ticket-detail-${USER}.png`);
await cdp.send('Browser.close').catch(() => { });
proc.kill();
