// 用户管理：打开编辑弹窗，检查是否有密码/重置入口
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.PORT || 9445);
const API = 'http://127.0.0.1:12323/api';
const BASE = 'http://127.0.0.1:12323/';
const OUT = path.resolve(process.cwd());
const PROFILE = path.join(OUT, '.edge-remote-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const lr = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'please_change_me_before_first_login' }) });
const lj = await lr.json();
const proc = spawn(EDGE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new Cdp(await waitCdp());
await cdp.ready;
await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp.send('Page.navigate', { url: BASE + 'login' });
await sleep(1800);
await cdp.eval(`localStorage.setItem('rust_oa_auth', ${JSON.stringify(JSON.stringify({ state: { token: lj.data.access_token, refreshToken: lj.data.refresh_token, user: lj.data.user }, version: 0 }))}); true`);
await cdp.send('Page.navigate', { url: BASE + 'system/users' });
await sleep(3200);

const res = await cdp.eval(`(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const rowBtns = [...document.querySelectorAll('.ant-table-tbody tr.ant-table-row button')];
  const edit = rowBtns[0];
  if (!edit) return { err: '未找到编辑按钮', btns: [...document.querySelectorAll('button')].map(b => (b.innerText||'').trim()).filter(Boolean).slice(0,10) };
  edit.click();
  await sleep(1800);
  const modal = document.querySelector('.ant-modal, .ant-drawer');
  const labels = [...(modal?.querySelectorAll('label') || [])].map(l => l.innerText.trim());
  const inputs = [...(modal?.querySelectorAll('input') || [])].map(i => i.placeholder || i.id);
  const btns = [...(modal?.querySelectorAll('button') || [])].map(b => (b.innerText||'').trim()).filter(Boolean);
  return { labels, inputs, btns, hasPwd: labels.some(l => /密码/.test(l)) || inputs.some(p => /密码/.test(p)) };
})()`);
console.log(JSON.stringify(res, null, 1));
await cdp.shot('users-edit-admin.png');
await cdp.send('Browser.close').catch(() => { });
proc.kill();
